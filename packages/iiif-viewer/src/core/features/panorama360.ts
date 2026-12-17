// panorama360: pure helpers for detecting equirectangular 360° panorama Canvases
// and clamping camera orientation/FOV. No dependency on React or WebGL.

const PANORAMA_BEHAVIORS = new Set(['equirectangular', 'panorama-360', '360']);

export const DEFAULT_PANORAMA_FOV = 72;
export const MIN_PANORAMA_FOV = 30;
export const MAX_PANORAMA_FOV = 100;
export const MIN_PANORAMA_PITCH = -85;
export const MAX_PANORAMA_PITCH = 85;

export interface PanoramaViewState {
  /** Horizontal look angle in degrees (-180..180, 0 = center of equirectangular image). */
  yaw: number;
  /** Vertical look angle in degrees (-85..85, 0 = horizon). */
  pitch: number;
  /** Vertical field of view in degrees (30..100). */
  fov: number;
}

export const DEFAULT_PANORAMA_VIEW: PanoramaViewState = {
  yaw: 0,
  pitch: 0,
  fov: DEFAULT_PANORAMA_FOV,
};

function behaviorTokensOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  return [];
}

/**
 * Returns true when a IIIF `behavior` value explicitly marks equirectangular 360° content
 * (`equirectangular`, `panorama-360`, or `360`).
 */
export function isEquirectangularBehavior(behavior: unknown): boolean {
  return behaviorTokensOf(behavior).some((token) => PANORAMA_BEHAVIORS.has(token.trim().toLowerCase()));
}

/**
 * Returns true when the given raw Canvas (or its enclosing Manifest) declares equirectangular 360° behavior.
 * Does not guess from aspect ratio alone, so wide 2D scrolls or maps stay in flat 2D mode unless tagged.
 */
export function isEquirectangularCanvas(rawCanvas: unknown, rawManifest?: unknown): boolean {
  const canvasBehavior = (rawCanvas as { behavior?: unknown } | null | undefined)?.behavior;
  if (isEquirectangularBehavior(canvasBehavior)) return true;
  const manifestBehavior = (rawManifest as { behavior?: unknown } | null | undefined)?.behavior;
  return isEquirectangularBehavior(manifestBehavior);
}

/** Clamps vertical field of view in degrees to `[MIN_PANORAMA_FOV, MAX_PANORAMA_FOV]`. */
export function clampPanoramaFov(fov: number): number {
  if (!Number.isFinite(fov)) return DEFAULT_PANORAMA_FOV;
  return Math.min(MAX_PANORAMA_FOV, Math.max(MIN_PANORAMA_FOV, fov));
}

/** Clamps vertical pitch in degrees to `[MIN_PANORAMA_PITCH, MAX_PANORAMA_PITCH]`. */
export function clampPanoramaPitch(pitch: number): number {
  if (!Number.isFinite(pitch)) return 0;
  return Math.min(MAX_PANORAMA_PITCH, Math.max(MIN_PANORAMA_PITCH, pitch));
}

/** Wraps horizontal yaw in degrees into `(-180, 180]`. */
export function wrapPanoramaYaw(yaw: number): number {
  if (!Number.isFinite(yaw)) return 0;
  let w = ((yaw + 180) % 360 + 360) % 360 - 180;
  if (w <= -180) w += 360;
  return w === 0 ? 0 : w;
}

/**
 * Resolves whether 360° panorama mode is active for a Canvas, given manifest auto-detection
 * and an optional per-Canvas manual override (`true` = force 360°, `false` = force flat 2D).
 */
export function resolvePanoramaMode(autoDetected: boolean, override: boolean | undefined): boolean {
  return override !== undefined ? override : autoDetected;
}
