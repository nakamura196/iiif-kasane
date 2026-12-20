// Helpers for recognizing 3D Tiles tilesets painted into a IIIF Scene
// and detecting tilesets whose bounding volumes were exported in Y-up.
// Framework-free: must not import three.js.

export interface Bounds3 {
  min: readonly [number, number, number];
  max: readonly [number, number, number];
}

function mediaTypeOf(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const raw = (body as { format?: unknown }).format;
  if (typeof raw !== 'string') return null;
  const mediaType = raw.split(';', 1)[0].trim().toLowerCase();
  return mediaType || null;
}

function pathnameOf(url: string): string {
  try {
    return new URL(url, 'https://example.invalid').pathname;
  } catch {
    return url.split(/[?#]/, 1)[0];
  }
}

/**
 * Returns true when a painted IIIF Model refers to a 3D Tiles tileset.
 *
 * Uses the body's `format` media type (ignoring case and parameters) first:
 * `application/3dtiles+json` is always true, and any `model/...` format
 * (such as `model/gltf-binary`) always wins over the URL and returns false.
 * Otherwise falls back to checking whether the URL path ends in `/tileset.json`
 * (ignoring query/hash, case-insensitive).
 */
export function isTilesetModel(body: unknown, url: string): boolean {
  const mediaType = mediaTypeOf(body);
  if (mediaType === 'application/3dtiles+json') return true;
  if (mediaType !== null && mediaType.startsWith('model/')) return false;
  if (typeof url !== 'string' || !url) return false;
  return pathnameOf(url).toLowerCase().endsWith('/tileset.json');
}

/**
 * Decides whether `url` refers to a 3D Tiles tileset among known model options.
 *
 * Matches the exact URL in `options` first so the format follows the URL actually
 * being drawn (e.g. a Compare view showing another option). Otherwise decides from
 * the URL path (`.glb`/`.gltf` -> false, `.json` -> true, ignoring query, hash, and
 * case) to handle IIIF Auth substitutes and signed URLs, falling back to `fallbackBody`.
 */
export function isTilesetUrlAmong(
  url: string,
  options: readonly { url: string; body: unknown }[],
  fallbackBody?: unknown,
): boolean {
  const match = options.find((o) => o.url === url);
  if (match) return isTilesetModel(match.body, url);
  if (typeof url === 'string' && url) {
    const path = pathnameOf(url).toLowerCase();
    if (path.endsWith('.glb') || path.endsWith('.gltf')) return false;
    if (path.endsWith('.json')) return true;
  }
  return isTilesetModel(fallbackBody, url);
}

/**
 * Copies query parameters from `rootUrl` onto `tileUrl` when both are absolute URLs
 * sharing the same origin and `tileUrl` does not already have a given parameter.
 *
 * Used so signed tileset tokens reach tile and sub-tileset requests without leaking
 * to other origins; relative, invalid, or query-less URLs are returned unchanged.
 * Parameters are copied as written, not decoded and encoded again: a signature may be
 * compared character by character (`~` would become `%7E`).
 */
export function inheritRootQuery(tileUrl: string, rootUrl: string): string {
  let root: URL;
  let target: URL;
  try {
    root = new URL(rootUrl);
    target = new URL(tileUrl);
  } catch {
    return tileUrl;
  }

  if (!root.search) return tileUrl;
  // Never forward query parameters across origins or onto opaque origins (e.g. file:, data:).
  if (root.origin === 'null' || target.origin !== root.origin) return tileUrl;

  const existingKeys = new Set(target.searchParams.keys());
  const missing = root.search
    .slice(1)
    .split('&')
    .filter((part) => part && ![...new URLSearchParams(part).keys()].some((key) => existingKeys.has(key)));
  if (missing.length === 0) return tileUrl;
  target.search = [target.search.slice(1), ...missing].filter(Boolean).join('&');
  return target.toString();
}

function isValidBounds(b: Bounds3 | null | undefined): b is Bounds3 {
  if (!b || !Array.isArray(b.min) || !Array.isArray(b.max)) return false;
  if (b.min.length < 3 || b.max.length < 3) return false;
  for (let i = 0; i < 3; i++) {
    if (!Number.isFinite(b.min[i]) || !Number.isFinite(b.max[i]) || b.min[i] > b.max[i]) {
      return false;
    }
  }
  return true;
}

function fitsIn(inner: Bounds3, outer: Bounds3, tolerance: number): boolean {
  return (
    inner.min[0] >= outer.min[0] - tolerance &&
    inner.max[0] <= outer.max[0] + tolerance &&
    inner.min[1] >= outer.min[1] - tolerance &&
    inner.max[1] <= outer.max[1] + tolerance &&
    inner.min[2] >= outer.min[2] - tolerance &&
    inner.max[2] <= outer.max[2] + tolerance
  );
}

/**
 * Infers whether a tileset's bounding volumes were written in Y-up or Z-up.
 *
 * Both `content` and `tile` are axis-aligned bounds in the tileset's own frame:
 * `content` is the tile's geometry bounds AFTER the renderer has rotated glTF
 * content from Y-up to Z-up (+90 degrees about X: (x, y, z) -> (x, -z, y)),
 * and `tile` is the tile's bounding volume. Returns `'z'` when only the rotated
 * content fits, `'y'` when only undoing that rotation ((x, y, z) -> (x, z, -y))
 * fits (within 5% of the tile box diagonal), or `null` when both fit, neither
 * fits, or the bounds are invalid or non-finite.
 */
export function tilesetUpAxis(content: Bounds3, tile: Bounds3): 'y' | 'z' | null {
  if (!isValidBounds(content) || !isValidBounds(tile)) return null;

  const diag = Math.hypot(
    tile.max[0] - tile.min[0],
    tile.max[1] - tile.min[1],
    tile.max[2] - tile.min[2],
  );
  if (!Number.isFinite(diag)) return null;

  const tolerance = diag * 0.05;
  const fitsZUp = fitsIn(content, tile, tolerance);

  // Undo +90 deg X rotation ((x, y, z) -> (x, -z, y)) via -90 deg X: (x, y, z) -> (x, z, -y).
  const unrotated: Bounds3 = {
    min: [content.min[0], content.min[2], -content.max[1]],
    max: [content.max[0], content.max[2], -content.min[1]],
  };
  const fitsYUp = fitsIn(unrotated, tile, tolerance);

  if (fitsZUp === fitsYUp) return null;
  return fitsYUp ? 'y' : 'z';
}

/**
 * Detects a tileset whose bounding volumes were written in Y-up coordinates
 * instead of the 3D Tiles spec's Z-up frame.
 *
 * Both `content` and `tile` are axis-aligned bounds in the tileset's own frame:
 * `content` is the tile's geometry bounds AFTER the renderer has rotated glTF
 * content from Y-up to Z-up (+90 degrees about X: (x, y, z) -> (x, -z, y)),
 * and `tile` is the tile's bounding volume. Returns true only when `content`
 * does not fit in `tile`, while undoing that rotation ((x, y, z) -> (x, z, -y))
 * makes it fit within 5% of the tile box diagonal.
 */
export function tilesetIsYUp(content: Bounds3, tile: Bounds3): boolean {
  return tilesetUpAxis(content, tile) === 'y';
}
