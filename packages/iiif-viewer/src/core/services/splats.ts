// Helpers for recognizing 3D Gaussian Splatting models painted into a IIIF Scene,
// distinguishing 3DGS PLY headers from plain mesh/point-cloud PLYs, and computing
// outlier-resistant bounds from splat centres.
// Framework-free: must not import three.js.

import { hasSplatExtension, mediaTypeOf, pathnameOf } from './modelUrl';
import type { Bounds3 } from './tiles3d';

const SPLAT_MEDIA_TYPES = new Set([
  'model/ply',
  'application/ply',
  'model/vnd.gaussian-splat',
  'model/spz',
]);

const SPLAT_PLY_PROPERTY_RE = /^property\s+(?!list\s)\S+\s+(?:f_dc_0|packed_position)$/i;

const ROBUST_LOW_QUANTILE = 0.01;
const ROBUST_HIGH_QUANTILE = 0.99;
const ROBUST_PAD_RATIO = 0.025;

/**
 * Returns true when a painted IIIF Model refers to a 3D Gaussian splat asset.
 *
 * Checks the body's `format` media type (ignoring case and parameters) first:
 * `model/ply`, `application/ply`, `model/vnd.gaussian-splat`, and `model/spz`
 * return true, while any other `model/...` format (e.g. `model/gltf-binary`)
 * or `application/3dtiles+json` wins over the URL and returns false.
 * Otherwise falls back to checking whether the URL path ends in `.ply`, `.spz`,
 * `.splat`, `.ksplat`, or `.sog` (ignoring query, hash, and case).
 */
export function isSplatModel(body: unknown, url: string): boolean {
  const mediaType = mediaTypeOf(body);
  if (mediaType !== null) {
    if (SPLAT_MEDIA_TYPES.has(mediaType)) return true;
    if (mediaType.startsWith('model/') || mediaType === 'application/3dtiles+json') return false;
  }
  if (typeof url !== 'string' || !url) return false;
  return hasSplatExtension(pathnameOf(url).toLowerCase());
}

/**
 * Decides whether `url` refers to a 3D Gaussian splat asset among known model options.
 *
 * Matches the exact URL in `options` first so the format follows the URL actually
 * being drawn (e.g. a Compare view showing another option). Otherwise decides from
 * the URL path (`.glb`/`.gltf`/`.json` -> false, splat extensions -> true, ignoring
 * query, hash, and case) to handle IIIF Auth substitutes and signed URLs, falling
 * back to `fallbackBody`.
 */
export function isSplatUrlAmong(
  url: string,
  options: readonly { url: string; body: unknown }[],
  fallbackBody?: unknown,
): boolean {
  const match = options.find((o) => o.url === url);
  if (match) return isSplatModel(match.body, url);
  if (typeof url === 'string' && url) {
    const path = pathnameOf(url).toLowerCase();
    if (path.endsWith('.glb') || path.endsWith('.gltf') || path.endsWith('.json')) return false;
    if (hasSplatExtension(path)) return true;
  }
  return isSplatModel(fallbackBody, url);
}

/**
 * Returns true when `header` is a PLY header declaring 3D Gaussian Splatting
 * properties (`f_dc_0` for standard 3DGS or `packed_position` for compressed 3DGS),
 * and false for plain mesh or point-cloud PLY headers.
 */
export function isSplatPlyHeader(header: string): boolean {
  if (typeof header !== 'string' || !header) return false;
  const lines = header.replace(/^\uFEFF/, '').split(/\r?\n/);
  const firstNonEmpty = lines.findIndex((line) => line.trim().length > 0);
  if (firstNonEmpty < 0 || lines[firstNonEmpty].trim().toLowerCase() !== 'ply') return false;

  for (let i = firstNonEmpty + 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    if (trimmed.toLowerCase() === 'end_header') break;
    if (SPLAT_PLY_PROPERTY_RE.test(trimmed)) return true;
  }
  return false;
}

function quantileSorted(sorted: Float64Array, q: number): number {
  const n = sorted.length;
  if (n === 1) return sorted[0];
  const pos = q * (n - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Computes an outlier-resistant axis-aligned bounding box from flat `xyz` triples.
 *
 * Uses the 1st to 99th percentile on each axis, padded by 2.5% of that axis's
 * percentile extent on each side so stray background splats do not shrink the
 * subject while clean scans keep a small margin. Skips triples with any non-finite
 * coordinate and returns `null` when no finite points remain.
 */
export function robustBounds(positions: ArrayLike<number>): Bounds3 | null {
  const maxPoints = Math.floor((positions?.length ?? 0) / 3);
  if (maxPoints <= 0) return null;

  const xs = new Float64Array(maxPoints);
  const ys = new Float64Array(maxPoints);
  const zs = new Float64Array(maxPoints);
  let count = 0;

  for (let i = 0, end = maxPoints * 3; i < end; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    xs[count] = x;
    ys[count] = y;
    zs[count] = z;
    count++;
  }

  if (count === 0) return null;

  const axes = [xs.subarray(0, count), ys.subarray(0, count), zs.subarray(0, count)];
  const min: [number, number, number] = [0, 0, 0];
  const max: [number, number, number] = [0, 0, 0];

  for (let a = 0; a < 3; a++) {
    const arr = axes[a];
    arr.sort();
    const lo = quantileSorted(arr, ROBUST_LOW_QUANTILE);
    const hi = quantileSorted(arr, ROBUST_HIGH_QUANTILE);
    const pad = (hi - lo) * ROBUST_PAD_RATIO;
    min[a] = lo - pad;
    max[a] = hi + pad;
  }

  return { min, max };
}
