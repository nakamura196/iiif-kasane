'use client';

import { useAtom, useAtomValue } from 'jotai';
import { memo, useCallback, useDeferredValue, useLayoutEffect, useMemo, useRef } from 'react';
import {
  annotationsOfSelection,
  groupByRegion,
  isSearchHit,
  labelIn,
  marksOfAnnotation,
  matchesCanvasAnnotation,
  narrowByKindAndUnit,
  pickBodies,
  presentCanvasTags,
  pointPercent,
  regionBoxPercent,
  sanitizeAnnotationHtml,
  searchTerms,
  selectedHitOf,
  selectionKeyOf,
  type CanvasAnnotation,
  type RegionGroup,
  type StyleDeclarations,
} from '../../core';
import { manifestAtom, showAnnotationsAtom } from '../atoms';
import { useContentLocale } from '../env';
import {
  canvasAnnotationGranularityAtom,
  canvasAnnotationKindsAtom,
  canvasAnnotationQueryAtom,
  canvasAnnotationTagsAtom,
  selectedCanvasAnnotationAtom,
} from './canvasAnnotationState';
import { storyFrameAtom, storyOpenAtom } from './storyState';
import {
  DOM_MARK_LIMIT,
  annotationNumbers,
  boxOfRegion,
  numberSideOf,
  type NumberSide,
  overlaps,
  pixelsPerUnit,
  visibleBoxOf,
  type Box,
} from './annotationMarks';
import type { Overlay, OverlayProps } from './types';
import { useCanvasAnnotations } from './useCanvasAnnotations';

const plain = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

// Area of the region (used for sorting so smaller ones go in front)
const areaOf = (a: CanvasAnnotation): number => {
  const r = a.region;
  if (r.type === 'rect') return r.w * r.h;
  if (r.type === 'polygon') return r.bbox.w * r.bbox.h;
  return 0;
};

const STROKE = '#2563eb';

// The gap between a box and its number, in screen pixels.
const NUMBER_GAP = 2;
// How close (percent of the Canvas) a box may come to the top or left edge and still get its number outside.
const EDGE_ROOM = 3;

// The number of a mark (the same number as its card in the list). It keeps its size on screen at any zoom.
// A point's number sits on the point. A box's number sits outside the box, so that it does not cover what the box
// marks: above a tall box, centred, and to the left of a wide or square one, centred (numberSideOf).
function NumberBadge({
  n,
  selected,
  box,
  side,
  onSelect,
}: {
  n: number;
  selected: boolean;
  /** The box in percent of the Canvas; a point has no width or height. */
  box: { left: number; top: number; width?: number; height?: number };
  /** The side of a box (from its size in Canvas units, as percents of the two axes do not compare); none for a point. */
  side?: NumberSide;
  /** Selects the mark, as a click on its box does (the number stands for the box). */
  onSelect: (e: { stopPropagation: () => void }) => void;
}) {
  const w = box.width ?? 0;
  const h = box.height ?? 0;
  // With no room outside (a box at the edge of the Canvas), the number goes just inside the box instead, so that
  // the viewport does not cut it off.
  const inside = (side === 'top' && box.top < EDGE_ROOM) || (side === 'left' && box.left < EDGE_ROOM);
  // The anchor is a point of the box's edge; the badge is moved off it by its own size (translate, inside the scale,
  // so the gap stays NUMBER_GAP pixels on screen) and scaled around the anchor (transform-origin 0 0).
  const anchor =
    side === 'top'
      ? {
          left: box.left + w / 2,
          top: box.top,
          shift: inside ? `translate(-50%, ${NUMBER_GAP}px)` : `translate(-50%, calc(-100% - ${NUMBER_GAP}px))`,
        }
      : side === 'left'
        ? {
            left: box.left,
            top: box.top + h / 2,
            shift: inside ? `translate(${NUMBER_GAP}px, -50%)` : `translate(calc(-100% - ${NUMBER_GAP}px), -50%)`,
          }
        : { left: box.left, top: box.top, shift: 'translate(-50%, -50%)' };
  return (
    <span
      aria-hidden
      data-number-side={side ?? 'point'}
      data-number-inside={inside || undefined}
      onClick={onSelect}
      onPointerDown={(e) => e.stopPropagation()}
      // drawn above the marks, so that a smaller neighbouring box (drawn later) does not cover it
      className={`absolute z-10 pointer-events-auto cursor-pointer rounded-full px-1 min-w-[1.25rem] text-center text-white font-medium leading-5 tabular-nums shadow ${
        selected ? 'bg-orange-500' : 'bg-blue-600'
      }`}
      style={{
        left: `${anchor.left}%`,
        top: `${anchor.top}%`,
        fontSize: '11px',
        transformOrigin: '0 0',
        transform: `scale(calc(1 / var(--image-scale, 1))) ${anchor.shift}`,
      }}
    >
      {n}
    </span>
  );
}

// Overlay the regions of Canvas annotations on the image. Positions are fractions of Canvas coordinates (inside a layer the same size as the image).
// Annotations on the whole Canvas get no frame (they appear only in the right panel).
export function AnnotationOverlayView({ container, canvasWidth, canvasHeight, stage }: OverlayProps) {
  const locale = useContentLocale();
  const manifest = useAtomValue(manifestAtom);
  const { annotations, styleOf } = useCanvasAnnotations(manifest, container);
  // the same numbers as the cards of the list (none when there are very many)
  const numbers = useMemo(() => annotationNumbers(annotations), [annotations]);
  const [selected, setSelected] = useAtom(selectedCanvasAnnotationAtom);
  // what the selection stands for: the hit of the selected mark (all its marks are selected together), worked out once per render
  const selectedHit = useMemo(() => selectedHitOf(selected, annotations), [selected, annotations]);
  // While a story is read, only the current scene may be framed (thin line, no fill), and only when asked.
  const storyOpen = useAtomValue(storyOpenAtom);
  const storyFrame = useAtomValue(storyFrameAtom);
  const granularity = useAtomValue(canvasAnnotationGranularityAtom);
  const chosenKinds = useAtomValue(canvasAnnotationKindsAtom);
  // The marks switch (shared with the 3D view and the page thumbnails). Search hits keep their own switch.
  const showMarks = useAtomValue(showAnnotationsAtom);
  // If the right panel's search box has text or tags are selected, show markers only for matching annotations (the selected annotation stays)
  const query = useDeferredValue(useAtomValue(canvasAnnotationQueryAtom));
  const terms = useMemo(() => searchTerms(query), [query]);
  // The kinds and unit chosen in the right panel, narrowed the same way as the list (choices the Canvas lacks are ignored)
  // (the marks of a text search are always kept by it)
  const narrowed = useMemo(
    () => narrowByKindAndUnit(annotations, chosenKinds, granularity).annotations,
    [annotations, chosenKinds, granularity],
  );
  // Tags selected in the right panel. Tags absent from the narrowed annotations are ignored, as in the right panel
  const chosenTags = useAtomValue(canvasAnnotationTagsAtom);
  const tags = useMemo(() => presentCanvasTags(narrowed, chosenTags, locale), [narrowed, chosenTags, locale]);
  const filtering = terms.length > 0 || tags.length > 0;

  // Annotations that share a region (Shared Region extension) are drawn as one box, in the order of the list.
  // A story shows only its current scene, so the chosen annotation matters to the list only then.
  const storySelected = storyOpen ? (storyFrame && selectedHit ? selectedHit : '\u0000') : null;
  const drawn = useMemo(() => {
    const shown = narrowed
      .flatMap(marksOfAnnotation) // one mark per target on this Canvas
      .filter((a) => a.region.type !== 'canvas' && !a.layer) // layer annotations are drawn by the layer itself
      .filter((a) => storySelected === null || selectionKeyOf(a) === storySelected)
      // the marks of a text search (highlighting) are not hidden by the marks switch (the search tab has its own)
      .filter((a) => showMarks || isSearchHit(a))
      .filter((a) => !filtering || matchesCanvasAnnotation(a, terms, tags, locale));
    return groupByRegion(shown).sort((a, b) => areaOf(b.annotations[0]) - areaOf(a.annotations[0]));
  }, [narrowed, storySelected, showMarks, filtering, terms, tags, locale]);
  // the chosen one stays drawn when a search or a tag would hide it
  const chosen = useMemo(() => {
    if (!selectedHit || !filtering) return [];
    // every mark of the selected hit stays, not only the one that was pressed (with the marks switched off, only search marks)
    const marks = annotationsOfSelection(annotations, selectedHit).flatMap(marksOfAnnotation).filter(
      (x) => x.region.type !== 'canvas' && !x.layer && (showMarks || isSearchHit(x)),
    );
    return groupByRegion(marks.filter((x) => !drawn.some((g) => g.annotations.some((m) => m.id === x.id))));
  }, [selectedHit, filtering, showMarks, drawn, annotations]);
  const toggle = useCallback((id: string, isSel: boolean) => setSelected(isSel ? null : id), [setSelected]);
  const all = useMemo(
    () => {
      // the marks of one annotation with several targets share its id, so the key counts them
      const times = new Map<string, number>();
      return [...drawn, ...chosen].map((g) => {
        const n = times.get(g.key) ?? 0;
        times.set(g.key, n + 1);
        return { group: g, box: boxOfRegion(g.annotations[0]), key: JSON.stringify([g.key, n]) };
      });
    },
    [drawn, chosen],
  );
  if (all.length === 0 || !(canvasWidth > 0) || !(canvasHeight > 0)) return null;

  // Draw only what is visible. Few: clickable markers; many: a single canvas.
  // Clickable markers are fully redrawn on every zoom (stroke width depends on the zoom level). It took 190ms per step with 20,000 items.
  const view = visibleBoxOf(stage, canvasWidth, canvasHeight, 0.2);
  const onScreen = all.filter((d) => d.box && overlaps(d.box, view));
  const asCanvas = !!stage && onScreen.length > DOM_MARK_LIMIT;
  const isSelected = (g: RegionGroup<CanvasAnnotation>) =>
    selectedHit !== null && g.annotations.some((m) => selectionKeyOf(m) === selectedHit);
  // On the canvas, the chosen mark is still drawn as a mark one can press (and on top of the others).
  const marks = asCanvas ? onScreen.filter((d) => isSelected(d.group)) : onScreen;

  // Each mark is drawn again only when it changes (being chosen or not), not when another one is chosen:
  // a Canvas may have tens of thousands of them.
  return (
    <div className="absolute inset-0 pointer-events-none" data-overlay="annotations">
      {asCanvas ? (
        <AnnotationCanvas
          drawn={onScreen.filter((d) => !isSelected(d.group))}
          view={visibleBoxOf(stage, canvasWidth, canvasHeight)}
          unit={pixelsPerUnit(stage, canvasWidth)}
          canvasWidth={canvasWidth}
          canvasHeight={canvasHeight}
          styleOf={styleOf}
          onPick={(a) => setSelected(selectionKeyOf(a))}
        />
      ) : null}
      {marks.map(({ group: g, key }) => (
        <Mark
          key={key}
          group={g}
          number={numbers?.get(g.annotations[0].id)}
          selected={isSelected(g)}
          storyOpen={storyOpen}
          canvasWidth={canvasWidth}
          canvasHeight={canvasHeight}
          locale={locale}
          styleOf={styleOf}
          onToggle={toggle}
        />
      ))}
    </div>
  );
}

const titleOf = (a: CanvasAnnotation, locale: string) =>
  labelIn(a.title, locale) ||
  pickBodies(a.bodies, locale)
    .filter((b) => b.kind === 'text')
    .map((b) => (/html/i.test(b.format ?? '') ? plain(b.value ?? '') : b.value))
    .join(' / ');

const Mark = memo(function Mark({
  group: g,
  number,
  selected: isSel,
  storyOpen,
  canvasWidth,
  canvasHeight,
  locale,
  styleOf,
  onToggle,
}: {
  group: RegionGroup<CanvasAnnotation>;
  /** The number of the region's first annotation in the list. */
  number?: number;
  selected: boolean;
  storyOpen: boolean;
  canvasWidth: number;
  canvasHeight: number;
  locale: string;
  styleOf: (a: CanvasAnnotation) => { target: StyleDeclarations };
  onToggle: (id: string, isSel: boolean) => void;
}) {
  const a = g.annotations[0];
  const count = g.annotations.length;
  const r = a.region;
  const toggle = (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    onToggle(selectionKeyOf(a), isSel);
  };
  // Style overrides (allowed properties only). While selected, the default highlight takes precedence.
  const st: StyleDeclarations = isSel ? {} : styleOf(a).target;
  const common = {
    title: g.annotations.map((m) => titleOf(m, locale)).filter(Boolean).join(' / ') || undefined,
    ...(count > 1 ? { 'data-annotation-count': count } : {}),
    'data-annotation-id': a.id,
  };
  if (r.type === 'point') {
    const p = pointPercent(r.x, r.y, canvasWidth, canvasHeight);
    return (
      <>
      <button
        type="button"
        {...common}
        onClick={toggle}
        onPointerDown={(e) => e.stopPropagation()}
        aria-label={common.title}
        className={`absolute pointer-events-auto rounded-full border-2 border-white shadow ${
          isSel ? 'bg-orange-500 w-5 h-5' : 'bg-blue-600 w-4 h-4'
        }`}
        style={{
          ...st,
          left: `${p.left}%`,
          top: `${p.top}%`,
          // keep the mark the same size on screen at any zoom
          transform: 'translate(-50%, -50%) scale(calc(1 / var(--image-scale, 1)))',
        }}
      />
      {number !== undefined ? <NumberBadge n={number} selected={isSel} box={p} onSelect={toggle} /> : null}
      </>
    );
  }
  if (r.type === 'polygon') {
    const b = regionBoxPercent(r, canvasWidth, canvasHeight)!;
    // draw in the Canvas's own coordinates inside a box that covers only the bounding box
    const box = r.bbox;
    const pad = 0;
    return (
      <>
      <svg
        className="absolute pointer-events-none overflow-visible"
        style={{ left: `${b.left}%`, top: `${b.top}%`, width: `${b.width}%`, height: `${b.height}%` }}
        viewBox={`${box.x - pad} ${box.y - pad} ${box.w || 1} ${box.h || 1}`}
        preserveAspectRatio="none"
      >
        {r.rings.map((ring, i) => (
          <polygon
            key={i}
            {...common}
            points={ring.map((pt) => pt.join(',')).join(' ')}
            className="pointer-events-auto cursor-pointer"
            fill={isSel ? (storyOpen ? 'none' : 'rgba(249,115,22,0.30)') : (st.backgroundColor ?? 'rgba(37,99,235,0.15)')}
            stroke={isSel ? '#f97316' : (st.borderColor ?? STROKE)}
            // non-scaling-stroke keeps the width from the viewBox's stretch, but not from the stage's CSS
            // zoom (the same as the rectangles' outline below), so the width is divided by the zoom too.
            style={{ strokeWidth: 'calc(2px / var(--image-scale, 1))' }}
            vectorEffect="non-scaling-stroke"
            onClick={toggle}
            onPointerDown={(e) => e.stopPropagation()}
          />
        ))}
      </svg>
      {number !== undefined ? <NumberBadge n={number} selected={isSel} box={b} side={numberSideOf(r.bbox.w, r.bbox.h)} onSelect={toggle} /> : null}
      </>
    );
  }
  if (r.type === 'rect') {
    const b = regionBoxPercent(r, canvasWidth, canvasHeight)!;
    const html = a.painted
      ? pickBodies(a.bodies, locale).find((x) => x.kind === 'text')?.value
      : undefined;
    return (
      <>
      <div
        {...common}
        role="button"
        tabIndex={0}
        onClick={toggle}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') toggle(e);
        }}
        className={`absolute pointer-events-auto cursor-pointer overflow-hidden ${
          isSel ? (storyOpen ? '' : 'bg-orange-500/10') : 'bg-blue-600/10'
        }`}
        style={{
          ...st,
          // The outline is an inset shadow divided by the zoom, so it stays 2px on screen.
          // A CSS border never gets thinner than one pixel before the stage is magnified (at 100x it
          // is 100px wide), and an svg non-scaling-stroke does not see the CSS transform either.
          // A border the manifest's stylesheet asks for (recipe 0045) is kept as it is.
          ...(!isSel && (st.border || st.borderStyle || st.borderWidth)
            ? {}
            : {
                borderStyle: 'none',
                boxShadow: `inset 0 0 0 calc(2px / var(--image-scale, 1)) ${isSel ? '#f97316' : (st.borderColor ?? STROKE)}`,
              }),
          left: `${b.left}%`,
          top: `${b.top}%`,
          width: `${b.width}%`,
          height: `${b.height}%`,
          ...(html ? { containerType: 'size' as const } : {}),
        }}
      >
        {number === undefined && count > 1 ? (
          <span
            className="absolute left-0 top-0 rounded-br bg-blue-600 px-1 text-white leading-tight"
            style={{ fontSize: '12px', transformOrigin: 'top left', scale: 'calc(1 / var(--image-scale, 1))' }}
          >
            {count}
          </span>
        ) : null}
        {html ? (
          <div
            className="text-white bg-black/50 w-full h-full break-words"
            style={{ fontSize: '12cqh', lineHeight: 1.2 }}
            dangerouslySetInnerHTML={{ __html: sanitizeAnnotationHtml(html) }}
          />
        ) : null}
      </div>
      {number !== undefined ? <NumberBadge n={number} selected={isSel} box={b} side={numberSideOf(r.w, r.h)} onSelect={toggle} /> : null}
      </>
    );
  }
  return null;
});

type Drawn = { group: RegionGroup<CanvasAnnotation>; box: Box | null };

// How far (screen pixels) a press may move and still pick a mark; further is a drag of the image.
const CLICK_SLOP = 4;

// Rendering when there are many markers: draw only the visible range onto a single canvas at screen pixel resolution.
// It is redrawn on every zoom and pan, but takes only a few milliseconds even for 20,000 items (DOM markers are redrawn one by one).
// Select the marker under the click (the smallest one). Dragging still pans the image as before.
function AnnotationCanvas({
  drawn,
  view,
  unit,
  canvasWidth,
  canvasHeight,
  styleOf,
  onPick,
}: {
  drawn: Drawn[];
  /** The part of the Canvas the canvas covers (Canvas coordinates). */
  view: Box;
  /** Screen pixels per Canvas unit. */
  unit: number;
  canvasWidth: number;
  canvasHeight: number;
  styleOf: (a: CanvasAnnotation) => { target: StyleDeclarations };
  onPick: (a: CanvasAnnotation) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const dpr = typeof window === 'undefined' ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  const k = unit * dpr; // canvas pixels per Canvas unit
  const pw = Math.max(1, Math.ceil(view.w * k));
  const ph = Math.max(1, Math.ceil(view.h * k));

  useLayoutEffect(() => {
    const el = ref.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    if (el.width !== pw) el.width = pw;
    if (el.height !== ph) el.height = ph;
    ctx.clearRect(0, 0, pw, ph);
    // One path per look, so 20,000 boxes are a handful of fill and stroke calls.
    const batches = new Map<string, { fill: string; stroke: string; path: Path2D }>();
    const pathFor = (fill: string, stroke: string) => {
      const key = `${fill}|${stroke}`;
      let b = batches.get(key);
      if (!b) batches.set(key, (b = { fill, stroke, path: new Path2D() }));
      return b.path;
    };
    const px = (x: number) => (x - view.x) * k;
    const py = (y: number) => (y - view.y) * k;
    for (const { group } of drawn) {
      const a = group.annotations[0];
      const r = a.region;
      const st = styleOf(a).target;
      const stroke = st.borderColor ?? STROKE;
      if (r.type === 'rect') {
        pathFor(st.backgroundColor ?? 'rgba(37,99,235,0.10)', stroke).rect(px(r.x), py(r.y), r.w * k, r.h * k);
      } else if (r.type === 'polygon') {
        const path = pathFor(st.backgroundColor ?? 'rgba(37,99,235,0.15)', stroke);
        for (const ring of r.rings) {
          ring.forEach(([x, y], i) => (i === 0 ? path.moveTo(px(x), py(y)) : path.lineTo(px(x), py(y))));
          path.closePath();
        }
      } else if (r.type === 'point') {
        const path = pathFor(st.backgroundColor ?? '#2563eb', '#ffffff');
        const rad = 5 * dpr;
        path.moveTo(px(r.x) + rad, py(r.y));
        path.arc(px(r.x), py(r.y), rad, 0, Math.PI * 2);
      }
    }
    // The marks one can press have a 2px outline. Keep it where the boxes are large enough to show it,
    // so the look does not jump between the two ways; small boxes get 1px, or they would be all outline.
    const sizes = drawn
      .slice(0, 200)
      .map((d) => (d.box && d.box.w > 0 ? Math.min(d.box.w, d.box.h) * unit : 0))
      .sort((a, b) => a - b);
    ctx.lineWidth = (sizes[sizes.length >> 1] ?? 0) >= 16 ? 2 * dpr : dpr;
    for (const b of batches.values()) {
      ctx.fillStyle = b.fill;
      ctx.fill(b.path);
      ctx.strokeStyle = b.stroke;
      ctx.stroke(b.path);
    }
  }, [drawn, view.x, view.y, k, unit, pw, ph, styleOf, dpr]);

  // the smallest mark under a point of the canvas (CSS pixels from its top left)
  const pick = (cx: number, cy: number): CanvasAnnotation | null => {
    const x = view.x + cx / unit;
    const y = view.y + cy / unit;
    const reach = 6 / unit; // a point is drawn 5px wide, and a thin box is hard to hit exactly
    let best: CanvasAnnotation | null = null;
    let bestArea = Infinity;
    for (const { group, box } of drawn) {
      if (!box) continue;
      if (x < box.x - reach || x > box.x + box.w + reach || y < box.y - reach || y > box.y + box.h + reach) continue;
      const area = box.w * box.h;
      if (area < bestArea) {
        best = group.annotations[0];
        bestArea = area;
      }
    }
    return best;
  };

  return (
    <canvas
      ref={ref}
      data-annotation-canvas
      className="absolute pointer-events-auto"
      style={{
        left: `${(view.x / canvasWidth) * 100}%`,
        top: `${(view.y / canvasHeight) * 100}%`,
        width: `${(view.w / canvasWidth) * 100}%`,
        height: `${(view.h / canvasHeight) * 100}%`,
      }}
      // The press still reaches the image (to drag it), which then holds the pointer, so the release is
      // heard on the window. Only a press that did not move picks a mark.
      onPointerDown={(e) => {
        const el = e.currentTarget;
        const x0 = e.clientX;
        const y0 = e.clientY;
        window.addEventListener(
          'pointerup',
          (up) => {
            if (Math.hypot(up.clientX - x0, up.clientY - y0) > CLICK_SLOP) return;
            const rect = el.getBoundingClientRect();
            const a = pick(up.clientX - rect.left, up.clientY - rect.top);
            if (a) onPick(a);
          },
          { once: true },
        );
      }}
    />
  );
}


export const annotationOverlay: Overlay = {
  id: 'annotations',
  available: (container) => container.kind === 'Canvas',
  Component: AnnotationOverlayView,
};
