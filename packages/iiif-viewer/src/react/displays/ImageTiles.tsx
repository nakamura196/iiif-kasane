'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  probeServiceOf,
  substituteLayer,
  type AuthProbeRef,
  canvasRectToLayer,
  imageInfoUrl,
  imageRequestUrl,
  intersect,
  parseImageInfo,
  placementOf,
  resolveRegion,
  singleImageUrl,
  level0BaseTiles,
  tileSchemeOf,
  tilesForView,
  smallerBaseWidths,
  type ImageInfo,
  type ImageLayer,
  type ImageServiceRef,
  type ImageRegion,
} from '../../core';
import { useAuth } from '../auth/authStore';
import { useContentLocale, useTranslations } from '../env';
import { Spinner } from '../layout/Loading';
import { rotatePoint, type StageInfo } from './ImageView';

// Deep zoom with the Image API. From info.json it decides which size of image to take and which part of it,
// and lays out only the tiles in the visible area as <img> (no dependency; only CSS positioning).

interface LoadedInfo {
  info: ImageInfo | null;
  json: unknown;
}

// Keyed by URL and login epoch: after a login the info.json is fetched again.
const infoCache = new Map<string, Promise<LoadedInfo>>();

// info.json goes without cookies: servers with Auth 2.0 answer it with CORS `*` (refused with cookies),
// and some answer 401 with the full info.json in the body (Wellcome Collection), so that body is used too.
// The tiles are <img> and carry the cookies the access service set.
const loadInfo = (service: ImageServiceRef, withAuth: boolean, epoch: number): Promise<LoadedInfo> => {
  const url = imageInfoUrl(service);
  const key = `${url}#${withAuth ? epoch : 0}${withAuth ? 'c' : ''}`;
  let p = infoCache.get(key);
  if (!p) {
    p = fetch(url)
      .then((r) => (r.ok || (withAuth && r.status === 401) ? r.json() : null))
      .then((json) => ({ info: parseImageInfo(json), json }))
      .catch(() => ({ info: null, json: null }));
    infoCache.set(key, p);
  }
  return p;
};

export type InfoState = { status: 'none' | 'loading' | 'error' } | { status: 'ready'; info: ImageInfo; json: unknown };

export function useImageInfo(service: ImageServiceRef | undefined, withAuth: boolean, epoch: number): InfoState {
  const key = service ? `${imageInfoUrl(service)}#${withAuth ? epoch : 0}${withAuth ? 'c' : ''}` : null;
  const [res, setRes] = useState<{ key: string; info: ImageInfo | null; json: unknown } | null>(null);
  useEffect(() => {
    if (!service || !key) return;
    let cancelled = false;
    loadInfo(service, withAuth, epoch).then((r) => {
      if (!cancelled) setRes({ key, ...r });
    });
    return () => {
      cancelled = true;
    };
    // `service` is identified by its info.json URL
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!key) return { status: 'none' };
  // keep drawing the previous info while a reload is under way
  if (res?.key !== key) return res?.info ? { status: 'ready', info: res.info, json: res.json } : { status: 'loading' };
  return res.info ? { status: 'ready', info: res.info, json: res.json } : { status: 'error' };
}

// A cache-busting query for the images fetched again after a login (they may have come back degraded before).
const bust = (url: string, epoch: number) => (epoch > 0 ? `${url}${url.includes('?') ? '&' : '?'}_auth=${epoch}` : url);

// The most tiles asked for a view when the coarsest ones are missing: up to 64 base tiles (`level0BaseTiles`),
// and 4 tiles of the next factor for each, as the factors usually double.
const MAX_FINER_TILES = 256;

const pct = (v: number) => `${v * 100}%`;

/** The box seen from the stage: its centre turned (and flipped) back, and the bounds of the turned box (from the stage's centre). */
const seenBox = (stage: StageInfo, v: { scale: number; tx: number; ty: number }) => {
  const [rx, ry] = rotatePoint(-v.tx / v.scale, -v.ty / v.scale, -(stage.rotation ?? 0));
  const cx = stage.mirror ? -rx : rx;
  const cy = ry;
  const r = ((stage.rotation ?? 0) * Math.PI) / 180;
  const c = Math.abs(Math.cos(r));
  const sn = Math.abs(Math.sin(r));
  const hw = (stage.boxW * c + stage.boxH * sn) / 2 / v.scale;
  const hh = (stage.boxW * sn + stage.boxH * c) / 2 / v.scale;
  return { x0: cx - hw, x1: cx + hw, y0: cy - hh, y1: cy + hh };
};

/**
 * A ring in the middle of the part of `area` (in Canvas units) that is in view, while nothing of the image is
 * drawn yet. Only a ring: the stage may be turned or flipped, and words would turn with it.
 */
function LoadingMark({
  area,
  canvasWidth,
  canvasHeight,
  stage,
  opacity,
}: {
  area: ImageRegion;
  canvasWidth: number;
  canvasHeight: number;
  stage: StageInfo;
  opacity: number;
}) {
  const t = useTranslations('Viewer');
  if (!(stage.stageW > 0 && stage.stageH > 0 && stage.boxW > 0 && stage.boxH > 0)) return null;
  const perPixel = canvasWidth / stage.stageW;
  const { x0, x1, y0, y1 } = seenBox(stage, stage);
  const seen = intersect(area, {
    x: (x0 + stage.stageW / 2) * perPixel,
    y: (y0 + stage.stageH / 2) * perPixel,
    w: (x1 - x0) * perPixel,
    h: (y1 - y0) * perPixel,
  });
  if (!seen) return null;
  const onScreen = (Math.min(seen.w, seen.h) / perPixel) * stage.scale;
  return (
    <div
      data-image-loading=""
      className="absolute flex pointer-events-none"
      style={{
        left: pct((seen.x + seen.w / 2) / canvasWidth),
        top: pct((seen.y + seen.h / 2) / canvasHeight),
        transform: 'translate(-50%, -50%) scale(calc(1 / var(--image-scale, 1)))',
        ...(opacity < 1 ? { opacity } : {}),
      }}
    >
      <Spinner small={onScreen < 120} />
      <span className="sr-only">{t('imageLoading')}</span>
    </div>
  );
}

/**
 * One painted image, placed on the Canvas (its target, or the whole Canvas), turned by its rotation.
 * With an Image API service the sharpest tiles for the view are drawn over a small base image.
 */
export default function ImageLayerView({
  layer: given,
  canvasWidth,
  canvasHeight,
  stage,
  opacity = 1,
  onFailed,
  onLoaded,
  onTilesPending,
  showLoading = true,
}: {
  layer: ImageLayer;
  canvasWidth: number;
  canvasHeight: number;
  stage: StageInfo;
  /** 0 to 1 (the Layers tab). */
  opacity?: number;
  onFailed?: () => void;
  /** The image (the base image or one of its tiles) was read: clears an earlier failure, e.g. before signing in. */
  onLoaded?: () => void;
  /** How many tiles for the current view have not come yet (0 once all are in). */
  onTilesPending?: (count: number) => void;
  /** Show a ring until something of the image is drawn (false when the parent shows its own sign). */
  showLoading?: boolean;
}) {
  const locale = useContentLocale();
  // the probe the manifest declares; an info.json may declare one too (read once its first fetch is back)
  const [infoProbe, setInfoProbe] = useState<AuthProbeRef | undefined>();
  const probe = given.auth ?? infoProbe;
  const auth = useAuth(probe, locale);
  const epoch = auth?.state.epoch ?? 0;
  // the probe's `location` (status 30x) replaces the image; its `substitute` (status 401, e.g. a
  // degraded copy) stands in for it until the user is let in
  const allowed = auth?.state.phase === 'ok';
  const location = allowed ? auth?.state.location : auth?.state.substitute;
  const layer = useMemo(() => (location ? substituteLayer(given, location) : given), [given, location]);
  const state = useImageInfo(layer.service, !!probe, epoch);
  const infoJson = state.status === 'ready' ? state.json : undefined;
  useEffect(() => {
    // (not from a substitute's info.json: it is another resource, usually without a probe)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!given.auth && infoJson && !location) setInfoProbe(probeServiceOf(infoJson, locale));
  }, [given.auth, infoJson, locale, location]);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  // the base image whose `full` request failed and is asked again as pixels (see below)
  const [retriedBase, setRetriedBase] = useState<string | null>(null);
  // how many narrower widths have been tried for this base image (see `smallerBaseWidths`)
  const [narrowed, setNarrowed] = useState<{ of: string; step: number } | null>(null);
  // The tiles wait until the base image has come (or failed). Servers on HTTP/1.1 take 6 requests at a
  // time, so a hundred tiles asked together hold the base image back and the picture shows late.
  // Kept as the login epoch it happened in: after a login the images are asked for again.
  const [settledEpoch, setSettledEpoch] = useState<number | null>(null);
  const baseSettled = settledEpoch !== null;
  // A failed <img> shows the browser's broken-image icon, and hiding it on `error` is too late: the browser
  // can paint a frame between the failure and the event, or between the event and the next render. So the
  // base image stays hidden until it has loaded. (A slow one is therefore not drawn part by part.)
  // Not tied to the URL: when the base image is asked for at another width, the browser keeps drawing the
  // one it has until the new one comes, so it stays shown.
  const [baseShown, setBaseShown] = useState(false);
  // base tiles of a level 0 service (see `level0BaseTiles`) that failed, by key
  const [failedBaseTiles, setFailedBaseTiles] = useState<ReadonlySet<string>>(() => new Set());
  // the same, at once (several tiles can fail before the next render)
  const failedBaseRef = useRef(new Set<string>());
  // tiles that have come (or failed), by key
  const [settledTiles, setSettledTiles] = useState<ReadonlySet<string>>(() => new Set());
  const settleTile = (key: string) => setSettledTiles((s) => (s.has(key) ? s : new Set(s).add(key)));
  const hidden = !!auth && !allowed && !location;

  const target: ImageRegion = layer.target ?? { x: 0, y: 0, w: canvasWidth, h: canvasHeight };
  const loadingMark = showLoading ? (
    <LoadingMark area={target} canvasWidth={canvasWidth} canvasHeight={canvasHeight} stage={stage} opacity={opacity} />
  ) : null;

  if (state.status === 'loading') return loadingMark;

  const info = state.status === 'ready' ? state.info : null;
  const srcW = info?.width ?? layer.width;
  const srcH = info?.height ?? layer.height;

  // the shown part of the source image, and where it sits on the Canvas
  const quarter = layer.rotation % 180 !== 0;
  const region: ImageRegion =
    srcW && srcH
      ? resolveRegion(layer.regionSpec, srcW, srcH)
      : { x: 0, y: 0, w: quarter ? target.h : target.w, h: quarter ? target.w : target.h };
  const place = placementOf(region, target, layer.rotation, layer.mirror);
  const placedW = place.rw * place.k;
  const placedH = place.rh * place.k;

  const turn = `${layer.rotation ? `rotate(${layer.rotation}deg)` : ''}${layer.mirror ? ' scaleX(-1)' : ''}`.trim();
  const frame = {
    position: 'absolute' as const,
    left: pct((place.cx - placedW / 2) / canvasWidth),
    top: pct((place.cy - placedH / 2) / canvasHeight),
    width: pct(placedW / canvasWidth),
    height: pct(placedH / canvasHeight),
    overflow: 'hidden' as const,
    ...(opacity < 1 ? { opacity } : {}),
    ...(turn ? { transform: turn, transformOrigin: 'center center' } : {}),
    // not allowed yet (or still asking): some servers send the image anyway (Wellcome's content
    // advisory), so blur it until the user agrees, as the server's own viewer hides it
    ...(hidden ? { filter: 'blur(24px)' } : {}),
  };

  // no usable service: the image as the manifest gives it
  if (!info || !layer.service) {
    const own = bust(layer.url, epoch);
    if (failedUrl === own) return null;
    return (
      <div style={frame} data-auth-blurred={hidden || undefined}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={bust(layer.url, epoch)}
          alt=""
          draggable={false}
          className="absolute inset-0 w-full h-full"
          onLoad={onLoaded}
          onError={() => {
            setFailedUrl(own);
            onFailed?.();
          }}
        />
      </div>
    );
  }

  const service = layer.service;
  const dpr = typeof window === 'undefined' ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  const screenPerCanvas = (stage.stageW / canvasWidth) * stage.scale;
  const screenPerSource = screenPerCanvas * place.k * dpr;
  const fullRegion = region.x === 0 && region.y === 0 && region.w === info.width && region.h === info.height;

  // the base image: the whole shown region, small
  const baseWidth = Math.min(region.w, Math.max(256, Math.ceil(region.w * place.k * (stage.stageW / canvasWidth) * dpr)), 1024);
  // A static tile store (level 0, tiles but no sizes) has no small image of the whole: its coarsest tiles
  // stand in for the base image.
  const baseTiles = level0BaseTiles(service, info, region);
  const fullBase = fullRegion ? singleImageUrl(service, info, baseWidth) : null;
  // Some servers (e.g. the National Archives of Japan) answer 403 to the keyword `full` but serve the
  // same area given as pixels. When the `full` base image fails, ask once more with the explicit region.
  const retrying = fullBase !== null && retriedBase === fullBase;
  const firstBase = fullBase ?? imageRequestUrl(service, region, baseWidth);
  const narrower = smallerBaseWidths(info, region.w, baseWidth);
  const step = narrowed?.of === firstBase ? narrowed.step : 0;
  const base = step > 0
    ? imageRequestUrl(service, region, narrower[step - 1])
    : fullBase === null
      ? firstBase
      : retrying
        ? imageRequestUrl(service, { x: 0, y: 0, w: info.width, h: info.height }, baseWidth)
        : fullBase;

  // tiles for what is visible now
  let tiles: ReturnType<typeof tilesForView> = [];
  const declared = tileSchemeOf(info);
  const baseTileKeys = baseTiles?.map((tile) => `${tile.key}:${epoch}`) ?? [];
  // The store lacks its coarsest tiles (all of them failed): take the view from the finer factors instead.
  // Otherwise a small view, for which the coarsest factor is sharp enough, would ask for nothing more and
  // stay empty. With a single factor there is nothing finer, and the error stays.
  const coarsestMissing = baseTileKeys.length > 0 && baseTileKeys.every((k) => failedBaseTiles.has(k));
  const finer = coarsestMissing && declared ? declared.scaleFactors.filter((f) => f < Math.max(...declared.scaleFactors)) : [];
  const baseReady = baseTiles ? baseTileKeys.every((k) => settledTiles.has(k)) : baseSettled;
  if (declared && baseReady && stage.boxW > 0 && stage.stageW > 0) {
    const toCanvas = canvasWidth / stage.stageW;
    let { x0, x1, y0, y1 } = seenBox(stage, stage);
    // While gliding sideways at about the same zoom (a slide along a scroll), also load what the glide
    // passes over, so that the picture does not turn blurry on the way. Not for long jumps (too many tiles).
    const from = stage.from;
    if (from && Math.abs(Math.log2(from.scale / stage.scale)) < 1) {
      const a = seenBox(stage, from);
      const w = Math.max(x1, a.x1) - Math.min(x0, a.x0);
      const h = Math.max(y1, a.y1) - Math.min(y0, a.y0);
      if (w * h <= (x1 - x0) * (y1 - y0) * 4) {
        x0 = Math.min(x0, a.x0);
        x1 = Math.max(x1, a.x1);
        y0 = Math.min(y0, a.y0);
        y1 = Math.max(y1, a.y1);
      }
    }
    x0 += stage.stageW / 2;
    x1 += stage.stageW / 2;
    y0 += stage.stageH / 2;
    y1 += stage.stageH / 2;
    const visibleCanvas: ImageRegion = { x: x0 * toCanvas, y: y0 * toCanvas, w: (x1 - x0) * toCanvas, h: (y1 - y0) * toCanvas };
    const local = canvasRectToLayer(place, visibleCanvas);
    const visible = intersect({ x: local.x + region.x, y: local.y + region.y, w: local.w, h: local.h }, region);
    if (visible) {
      // nearest the middle of the view first: the browser asks for them in this order
      const mx = visible.x + visible.w / 2;
      const my = visible.y + visible.h / 2;
      const away = (t: { x: number; y: number; w: number; h: number }) => Math.hypot(t.x + t.w / 2 - mx, t.y + t.h / 2 - my);
      // the base tiles already draw the coarsest level: no second <img> of the same file
      const drawn = new Set(baseTiles?.map((tile) => tile.url));
      let found: typeof tiles | null = null;
      if (finer.length > 0) {
        // One more than the limit tells a list that was cut. A cut list would leave part of the picture blank
        // and still clear the error, so then the declared factors are used, as if there were nothing finer.
        found = tilesForView(service, info, { ...declared, scaleFactors: finer }, screenPerSource, visible, MAX_FINER_TILES + 1);
        if (found.length > MAX_FINER_TILES) found = null;
      }
      tiles = (found ?? tilesForView(service, info, declared, screenPerSource, visible))
        .filter((tile) => !drawn.has(tile.url))
        .sort((a, b) => away(a) - away(b));
    }
  }

  const pending = tiles.filter((tile) => !settledTiles.has(`${tile.key}:${epoch}`)).length;
  const baseSrc = bust(base, epoch);
  // nothing of the image is drawn yet, and the base image (or one of the base tiles) can still come
  const waiting = baseTiles
    ? !baseReady && baseTileKeys.every((k) => !settledTiles.has(k) || failedBaseTiles.has(k))
    : !baseShown && settledEpoch !== epoch;
  const placeOf = (tile: { x: number; y: number; w: number; h: number }) => ({
    left: pct((tile.x - region.x) / region.w),
    top: pct((tile.y - region.y) / region.h),
    width: pct(tile.w / region.w),
    height: pct(tile.h / region.h),
  });

  return (
    <>
    <div style={frame} data-auth-blurred={hidden || undefined}>
      {baseTiles ? (
        baseTiles.map((tile, i) => {
          const key = baseTileKeys[i];
          return (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={key}
              src={bust(tile.url, epoch)}
              alt=""
              draggable={false}
              fetchPriority="high"
              className="absolute"
              data-base-tile=""
              // hidden until it has loaded, as the base image (see `baseShown`)
              style={{ ...placeOf(tile), ...(settledTiles.has(key) && !failedBaseTiles.has(key) ? {} : { visibility: 'hidden' as const }) }}
              onLoad={() => {
                settleTile(key);
                onLoaded?.();
              }}
              onError={() => {
                settleTile(key);
                const failed = failedBaseRef.current;
                if (failed.has(key)) return;
                failed.add(key);
                setFailedBaseTiles(new Set(failed));
                // the last of the base tiles failed: the image cannot be read (told once, as for the base image)
                if (baseTileKeys.every((k) => failed.has(k))) onFailed?.();
              }}
            />
          );
        })
      ) : (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={baseSrc}
        alt=""
        draggable={false}
        fetchPriority="high"
        className="absolute inset-0 w-full h-full"
        style={baseShown ? undefined : { visibility: 'hidden' }}
        onLoad={() => {
          setBaseShown(true);
          setSettledEpoch(epoch);
          onLoaded?.();
        }}
        onError={() => {
          setBaseShown(false);
          if (fullBase !== null && !retrying) {
            setRetriedBase(fullBase);
            return;
          }
          if (step < narrower.length) {
            setNarrowed({ of: firstBase, step: step + 1 });
            return;
          }
          setSettledEpoch(epoch);
          if (failedUrl !== base) onFailed?.();
        }}
      />
      )}
      {tiles.map((tile) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={`${tile.key}:${epoch}`}
          src={bust(tile.url, epoch)}
          alt=""
          draggable={false}
          className="absolute"
          style={placeOf(tile)}
          // a tile drawn means the image is there, even if the small base image failed
          onLoad={() => {
            settleTile(`${tile.key}:${epoch}`);
            onLoaded?.();
          }}
          onError={(e) => {
            e.currentTarget.style.display = 'none';
            settleTile(`${tile.key}:${epoch}`);
          }}
        />
      ))}
      {onTilesPending && <TellCount count={pending} onChange={onTilesPending} />}
    </div>
    {/* not while a login is asked for: the login prompt is shown then */}
    {waiting && !hidden && loadingMark}
    </>
  );
}

/** Tells the parent a count after each change, and 0 when it goes away. */
function TellCount({ count, onChange }: { count: number; onChange: (count: number) => void }) {
  useEffect(() => {
    onChange(count);
  }, [count, onChange]);
  useEffect(() => () => onChange(0), [onChange]);
  return null;
}

/** The images of a Canvas, drawn in painting order. `onBaseFailed`: the first (bottom) image could not be read. */
export function ImageLayers({
  layers,
  canvasWidth,
  canvasHeight,
  stage,
  onBaseFailed,
}: {
  layers: ImageLayer[];
  canvasWidth: number;
  canvasHeight: number;
  stage: StageInfo;
  onBaseFailed?: () => void;
}) {
  return layers.map((l, i) => (
    <ImageLayerView
      key={`${i}:${l.url}`}
      layer={l}
      canvasWidth={canvasWidth}
      canvasHeight={canvasHeight}
      stage={stage}
      onFailed={i === 0 ? onBaseFailed : undefined}
    />
  ));
}
