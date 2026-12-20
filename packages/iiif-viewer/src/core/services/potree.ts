// Helpers for recognizing Potree point clouds (the multi-file `cloud.js` format written by
// PotreeConverter 1.x) painted into a IIIF Scene, and for reading their files.
// Framework-free: must not import three.js. Not part of the public core barrel.

import { hasSplatExtension, mediaTypeOf, pathnameOf } from './modelUrl';
import { inheritRootQuery } from './tiles3d';

const isCloudPath = (lowerPathname: string) => lowerPathname.endsWith('/cloud.js') || lowerPathname === 'cloud.js';

/**
 * Returns true when a painted IIIF Model refers to a Potree point cloud: the URL path ends in
 * `/cloud.js` (ignoring query, hash and case). Potree has no registered media type, so `format` only
 * rules it out: any `model/...` format or `application/3dtiles+json` wins over the URL.
 */
export function isPotreeModel(body: unknown, url: string): boolean {
  const mediaType = mediaTypeOf(body);
  if (mediaType !== null && (mediaType.startsWith('model/') || mediaType === 'application/3dtiles+json')) return false;
  return typeof url === 'string' && isCloudPath(pathnameOf(url).toLowerCase());
}

/** Like `isSplatUrlAmong`: the exact option first, then the URL, then `fallbackBody`. */
export function isPotreeUrlAmong(
  url: string,
  options: readonly { url: string; body: unknown }[],
  fallbackBody?: unknown,
): boolean {
  const match = options.find((o) => o.url === url);
  if (match) return isPotreeModel(match.body, url);
  const path = pathnameOf(url ?? '').toLowerCase();
  if (/\.(glb|gltf|json)$/.test(path) || hasSplatExtension(path)) return false;
  return isPotreeModel(fallbackBody, url);
}

/** Absolute URL of a file of the point cloud, with the query of `cloud.js` (a signature) kept. */
export function potreeFileUrl(file: string, rootUrl: string): string {
  return inheritRootQuery(new URL(file, rootUrl).toString(), rootUrl);
}

// Bytes per point of every attribute that potree-core reads.
export const POTREE_ATTRIBUTE_BYTES: Readonly<Record<string, number>> = {
  POSITION_CARTESIAN: 12,
  RGBA_PACKED: 4,
  COLOR_PACKED: 4,
  RGB_PACKED: 3,
  NORMAL_FLOATS: 12,
  FILLER_1B: 1,
  INTENSITY: 2,
  CLASSIFICATION: 1,
  NORMAL_SPHEREMAPPED: 2,
  NORMAL_OCT16: 2,
  NORMAL: 12,
};

/**
 * Returns the bytes per point of a `cloud.js`; throws when its points cannot be read. The loader skips
 * attributes it does not know, which shifts every following byte and draws noise, and it cannot read
 * LAS/LAZ nodes.
 */
export function checkPotreeCloud(cloud: unknown): number {
  const c = cloud as { octreeDir?: unknown; boundingBox?: unknown; pointAttributes?: unknown } | null;
  if (!c || typeof c !== 'object' || typeof c.octreeDir !== 'string' || !c.boundingBox) {
    throw new Error('Not a Potree cloud.js');
  }
  if (!Array.isArray(c.pointAttributes)) {
    throw new Error(`Potree point clouds stored as ${String(c.pointAttributes)} are not supported`);
  }
  const unknown = c.pointAttributes.filter((a) => typeof a !== 'string' || !Object.hasOwn(POTREE_ATTRIBUTE_BYTES, a));
  if (unknown.length > 0) throw new Error(`Unknown Potree point attributes: ${JSON.stringify(unknown)}`);
  return c.pointAttributes.reduce((sum: number, a: string) => sum + POTREE_ATTRIBUTE_BYTES[a], 0);
}

/**
 * Throws when a node file cannot be what its name says: hosts answer a missing file with a page and
 * status 200, and the loader would read that, or a cut file, as points and never finish.
 */
export function checkPotreeNodeFile(path: string, contentType: string | null, bytes: number, pointBytes: number): void {
  const record = path.endsWith('.hrc') ? 5 : path.endsWith('.bin') ? pointBytes : 1;
  if (/^text\/html\b/i.test(contentType ?? '') || bytes % record !== 0 || (bytes === 0 && path.endsWith('.hrc'))) {
    throw new Error(`Damaged point cloud file: ${path}`);
  }
}

/**
 * Level of the finest shown node around a point of node `name`. Node names are octree paths (`r`, `r0`,
 * `r04`, ...). The point is relative to the lower corner of the node, a cube of `size`.
 */
export function shownLevelAt(
  name: string,
  size: number,
  point: readonly [number, number, number],
  shown: ReadonlySet<string>,
): number {
  let [x, y, z] = point;
  let path = name;
  for (let half = size / 2; ; half /= 2) {
    const [i, j, k] = [x >= half ? 1 : 0, y >= half ? 1 : 0, z >= half ? 1 : 0];
    const child = `${path}${4 * i + 2 * j + k}`;
    if (!shown.has(child)) return path.length - 1;
    path = child;
    x -= i * half;
    y -= j * half;
    z -= k * half;
  }
}

const HEIGHT_COLOURS = [
  [68, 1, 84],
  [59, 82, 139],
  [33, 145, 140],
  [94, 201, 98],
  [253, 231, 37],
];

/** Colour (0-255) for a height between 0 (lowest) and 1 (highest), for clouds without colours. */
export function heightColour(t: number): [number, number, number] {
  const at = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0)) * (HEIGHT_COLOURS.length - 1);
  const i = Math.min(Math.floor(at), HEIGHT_COLOURS.length - 2);
  const mix = (c: number) => Math.round(HEIGHT_COLOURS[i][c] + (HEIGHT_COLOURS[i + 1][c] - HEIGHT_COLOURS[i][c]) * (at - i));
  return [mix(0), mix(1), mix(2)];
}
