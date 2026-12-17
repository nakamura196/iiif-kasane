'use client';

import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import {
  canvasParamTarget,
  contentStateOf,
  curationMemberAt,
  compareIndexesOf,
  containersOf,
  isEditableShortcutTarget,
  labelIn,
  matchTargets,
  remoteGroupsOf,
  resolveCompareItems,
  parseContentState,
  parseDroppedText,
  startOf,
  stepArrows,
  type CanvasTarget,
  type ContentStateTargets,
  type ContainerInfo,
} from '../core';
import { manifestAtom, shownManifestAtom } from './atoms';
import {
  backFailedAtom,
  compareAtom,
  compareMultiAtom,
  focusAtom,
  galleryOpenAtom,
  shortcutsHelpOpenAtom,
} from './internalState';
import {
  navRequestAtom,
  nextSeq,
  openWithTargets,
  usePageOrder,
  useManifestSwitch,
} from './displays/structureState';
import { useContentLocale, useTranslations } from './env';
import { readManifestSource } from './useManifest';

interface Props {
  containers: ContainerInfo[];
  selected: number;
  onSelect: (index: number) => void;
  /** false: hide the previous / next buttons (the host page has its own). The arrow keys still work. */
  pager?: boolean;
  /** Optional toolbar actions rendered on the right side of the top bar, outside the media canvas. */
  actions?: ReactNode;
}

const isEditable = (el: EventTarget | null): boolean => {
  if (!(el instanceof HTMLElement)) return false;
  return isEditableShortcutTarget({
    tagName: el.tagName,
    isContentEditable: el.isContentEditable,
    role: el.getAttribute('role'),
  });
};

// The page navigation of a manifest: previous / next and the arrow keys. The list of the pages
// is a tab of the right panel (panels/PagesPanel.tsx).
// It also receives the requests of the table of contents (right panel), opens the Canvas that
// the content state or `start` points to, and takes a dropped iiif-content link.
// Nothing is shown for a single container.
export default function ContainerList({ containers, selected, onSelect, pager = true, actions }: Props) {
  const t = useTranslations('Structure');
  const manifest = useAtomValue(manifestAtom);
  const shown = useAtomValue(shownManifestAtom);
  const [request, setRequest] = useAtom(navRequestAtom);
  const setFocus = useSetAtom(focusAtom);
  const setCompare = useSetAtom(compareAtom);
  const setCompareMulti = useSetAtom(compareMultiAtom);
  const multiRun = useRef(0);
  const locale = useContentLocale();
  const { open, back, canGoBack } = useManifestSwitch();
  const backFailed = useAtomValue(backFailedAtom);
  const galleryOpen = useAtomValue(galleryOpenAtom);
  const helpOpen = useAtomValue(shortcutsHelpOpenAtom);
  const { viewing, groups } = usePageOrder(manifest, containers);
  const sentinel = useRef<HTMLSpanElement>(null);
  // targets that wait for the manifest being opened (a content state, a drop)
  const pending = useRef<ContentStateTargets['targets'] | null>(null);
  const applied = useRef<string | null>(null);
  const opened = useRef<string | null>(null);

  const type = (manifest as { type?: string } | null)?.type;
  const isCollection = type === 'Collection';
  const rtl = viewing.direction === 'right-to-left';
  const btt = viewing.direction === 'bottom-to-top';
  const arrows = stepArrows(viewing.direction);

  const go = useCallback(
    (index: number, target?: CanvasTarget, highlight?: boolean, instant?: boolean) => {
      if (index < 0 || index >= containers.length) return;
      if (index !== selected) onSelect(index);
      setFocus(target && (target.xywh || target.t) ? { seq: nextSeq(), target, highlight, instant } : null);
      setCompare([]);
      multiRun.current++;
      setCompareMulti(null);
    },
    [containers.length, selected, onSelect, setFocus, setCompare, setCompareMulti],
  );

  // --- page movement (in display order; a spread moves two pages at once) ---
  const groupAt = groups.findIndex((g) => g.includes(selected));
  const step = (delta: number) => {
    const g = groups[groupAt + delta];
    if (g) go(g[0]);
  };
  const hasPrev = groupAt > 0;
  const hasNext = groupAt >= 0 && groupAt < groups.length - 1;

  // 0540: when a target points to a Canvas of another manifest, read that manifest and show them side by side
  const startMulti = useCallback(
    (targets: ContentStateTargets['targets'], anchor: number) => {
      if (!manifest) return;
      const remote = remoteGroupsOf(targets, containers);
      if (remote.length === 0) return;
      const run = ++multiRun.current;
      const nameOf = (m: { label?: unknown }, url: string) => labelIn(m.label as never, locale) || url.split('/').pop() || url;
      void (async () => {
        const sources = [
          {
            label: nameOf(manifest, manifest.id),
            containers,
            raw: shown && shown.manifest === manifest ? shown.raw : undefined,
          },
        ] as Array<{
          manifestUrl?: string;
          label: string;
          containers: ContainerInfo[];
          raw?: unknown;
        }>;
        const failed: string[] = [];
        await Promise.all(
          remote.map(async (g) => {
            // one source that cannot be read goes to `failed`; the others are still shown
            try {
              const s = await readManifestSource(g.manifestUrl);
              if (!s) throw new Error('The manifest could not be read');
              sources.push({
                manifestUrl: g.manifestUrl,
                label: nameOf(s.manifest, g.manifestUrl),
                containers: containersOf(s.manifest),
                raw: s.raw,
              });
            } catch {
              failed.push(g.manifestUrl);
            }
          }),
        );
        if (run !== multiRun.current) return;
        const items = resolveCompareItems(targets, sources);
        setCompareMulti({ anchor, items, failed, raws: sources.map((s) => s.raw) });
      })();
    },
    [manifest, shown, containers, locale, setCompareMulti],
  );

  // --- requests from the table of contents ---
  useEffect(() => {
    if (!request) return;
    const index = containers.findIndex((c) => c.id === request.target.canvasId);
    if (index >= 0) go(index, request.target, request.highlight);
    setRequest(null);
  }, [request, containers, go, setRequest]);

  // --- a content state (the URL, a loaded Annotation) or `start` decides the first Canvas ---
  useEffect(() => {
    if (!manifest || containers.length === 0) return;
    const key = `${manifest.id}`;
    if (applied.current === key) return;
    applied.current = key;
    // shown again by going back: the reader returns to the page they were on, not to the first one
    const origin = shown && shown.manifest === manifest ? shown.origin : 'content';
    if (origin === 'back') return;
    let matched: Array<CanvasTarget & { index: number }> = [];
    let allTargets: ContentStateTargets['targets'] = [];
    if (pending.current) {
      allTargets = pending.current;
      matched = matchTargets(pending.current, containers);
      pending.current = null;
    }
    // the page's URL arguments point into the first manifest shown for the iiif-content, not into entries opened later
    const fromUrl = typeof window !== 'undefined' && origin === 'content';
    if (matched.length === 0 && fromUrl) {
      const param = new URLSearchParams(window.location.search).get('iiif-content');
      const state = parseContentState(param);
      if (state) {
        allTargets = state.targets;
        matched = matchTargets(state.targets, containers);
      }
    }
    // ?pos= of a curation: which item to show first (from 1, as in IIIF Curation Viewer)
    if (matched.length === 0 && fromUrl) {
      const target = curationMemberAt(manifest, Number(new URLSearchParams(window.location.search).get('pos')));
      if (target) matched = matchTargets([target], containers);
    }
    // ?canvas= : the frame number (from 1) or a Canvas URI
    if (matched.length === 0 && fromUrl) {
      const target = canvasParamTarget(new URLSearchParams(window.location.search).get('canvas'), containers);
      if (target) matched = [target];
    }
    if (matched.length > 0) {
      // opened from a link (content state, canvas=, pos=) or the manifest's start: show the place at once, without the glide
      go(matched[0].index, matched[0], undefined, true);
      // 0540: several Canvases are pointed to: show them side by side
      setCompare(compareIndexesOf(matched));
      startMulti(allTargets, matched[0].index);
      return;
    }
    const start = startOf(manifest, containers);
    // a region (#xywh=) or a time in `start` is highlighted
    if (start) go(start.index, start, undefined, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manifest, containers]);

  // --- an Annotation (content state) that was given instead of a manifest ---
  useEffect(() => {
    if (!manifest || type !== 'Annotation') return;
    const state = contentStateOf(manifest);
    const url = state?.manifestUrl;
    if (!state || !url || opened.current === manifest.id) return;
    opened.current = manifest.id;
    // the manifest the content state points to is still the iiif-content: its URL arguments and target apply
    void openWithTargets(open, pending, url, state.targets, 'content');
  }, [manifest, type, open]);

  // --- keyboard: arrow keys follow the viewing direction ---
  const keyRef = useRef({ step, rtl, btt, groups, go, galleryOpen, helpOpen });
  useEffect(() => {
    keyRef.current = { step, rtl, btt, groups, go, galleryOpen, helpOpen };
  });
  useEffect(() => {
    const host = sentinel.current?.parentElement?.parentElement;
    if (!host) return;
    if (!host.hasAttribute('tabindex')) host.setAttribute('tabindex', '0');
    host.classList.add('outline-none');
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isEditable(e.target)) return;
      const { step: move, rtl: isRtl, btt: isBtt, groups: gs, go: goTo, galleryOpen: inGallery, helpOpen: inHelp } =
        keyRef.current;
      if (inGallery || inHelp) return;
      let handled = true;
      switch (e.key) {
        case 'ArrowRight':
          move(isRtl ? -1 : 1);
          break;
        case 'ArrowLeft':
          move(isRtl ? 1 : -1);
          break;
        case 'ArrowDown':
          move(isBtt ? -1 : 1);
          break;
        case 'ArrowUp':
          move(isBtt ? 1 : -1);
          break;
        case 'PageDown':
          move(1);
          break;
        case 'PageUp':
          move(-1);
          break;
        case 'Home':
          if (gs[0]) goTo(gs[0][0]);
          break;
        case 'End':
          if (gs.length) goTo(gs[gs.length - 1][0]);
          break;
        default:
          handled = false;
      }
      if (handled) e.preventDefault();
    };
    host.addEventListener('keydown', onKey);
    return () => host.removeEventListener('keydown', onKey);
  }, []);

  // --- drag and drop of an iiif-content link ---
  const onDropRef = useRef<(text: string) => void>(() => {});
  useEffect(() => {
    onDropRef.current = (text: string) => {
      const state = parseDroppedText(text);
      if (!state) return;
      if (state.manifestUrl) {
        void openWithTargets(open, pending, state.manifestUrl, state.targets, 'move');
        return;
      }
      const matched = matchTargets(state.targets, containers);
      if (matched.length > 0) {
        go(matched[0].index, matched[0]);
        setCompare(compareIndexesOf(matched));
        startMulti(state.targets, matched[0].index);
      }
    };
  });
  useEffect(() => {
    const host = sentinel.current?.parentElement?.parentElement;
    const el = host?.parentElement ?? host;
    if (!el) return;
    const hasText = (e: DragEvent) =>
      !!e.dataTransfer && ['text/uri-list', 'text/plain'].some((ty) => e.dataTransfer?.types.includes(ty));
    const onOver = (e: DragEvent) => {
      if (hasText(e)) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      if (!hasText(e)) return;
      e.preventDefault();
      const text = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain') || '';
      onDropRef.current(text);
    };
    el.addEventListener('dragover', onOver);
    el.addEventListener('drop', onDrop);
    return () => {
      el.removeEventListener('dragover', onOver);
      el.removeEventListener('drop', onDrop);
    };
  }, []);

  const showPager = pager && !isCollection && containers.length >= 2;
  const showBack = canGoBack;
  const hasActions = actions !== undefined && actions !== null && actions !== false;

  if (!showPager && !showBack && !backFailed && !hasActions) {
    return (
      <div hidden>
        <span ref={sentinel} />
      </div>
    );
  }

  const group = groups[groupAt] ?? [selected];
  const progress =
    group.length > 1
      ? t('spread', { from: group[0] + 1, to: group[group.length - 1] + 1, total: containers.length })
      : t('page', { current: selected + 1, total: containers.length });

  const btn =
    'shrink-0 px-2 py-1 text-sm rounded border border-[var(--ds-border)] text-[var(--ds-fg)] hover:bg-[var(--ds-surface-2)] disabled:opacity-40 disabled:hover:bg-transparent';
  // on the screen the left button is "previous" except for right-to-left and bottom-to-top books;
  // books read up or down get up/down arrows (the up one on the left)
  const leftIsNext = arrows.nextFirst;
  const [leftIcon, rightIcon] = arrows.vertical ? (leftIsNext ? [arrows.next, arrows.prev] : [arrows.prev, arrows.next]) : ['‹', '›'];

  return (
    <div className="shrink-0 bg-[var(--ds-surface)] border-b border-[var(--ds-border)]" data-testid="viewer-topbar">
      <span ref={sentinel} hidden />
      {(showBack || showPager || hasActions) && (
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-2 py-1">
          <div className="flex items-center justify-start min-w-0">
            {showBack && (
              <button type="button" className={btn} onClick={back}>
                {`‹ ${t('back')}`}
              </button>
            )}
          </div>
          {showPager ? (
            <div className="flex items-center justify-center gap-2" role="group" aria-label={t('pager')}>
              <button
                type="button"
                className={btn}
                disabled={leftIsNext ? !hasNext : !hasPrev}
                onClick={() => step(leftIsNext ? 1 : -1)}
                aria-label={leftIsNext ? t('next') : t('prev')}
                title={leftIsNext ? t('next') : t('prev')}
              >
                {leftIcon}
              </button>
              <span className="text-sm tabular-nums text-[var(--ds-fg)]" aria-live="polite">
                {progress}
              </span>
              <button
                type="button"
                className={btn}
                disabled={leftIsNext ? !hasPrev : !hasNext}
                onClick={() => step(leftIsNext ? -1 : 1)}
                aria-label={leftIsNext ? t('prev') : t('next')}
                title={leftIsNext ? t('prev') : t('next')}
              >
                {rightIcon}
              </button>
            </div>
          ) : (
            <div />
          )}
          <div className="flex items-center justify-end gap-1 min-w-0" data-testid="viewer-toolbar">
            {actions}
          </div>
        </div>
      )}
      {backFailed && (
        <p className="px-2 py-1 text-sm text-[var(--ds-fg)]" role="alert">
          {t('backError')}
        </p>
      )}
    </div>
  );
}
