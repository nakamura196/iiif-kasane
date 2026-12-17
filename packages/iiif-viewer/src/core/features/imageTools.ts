// imageTools: pure helpers for 2D image adjustments, viewing rotation/flip, and viewing mode/direction overrides.
// No dependency on React or the DOM.

import type { ContainerInfo } from '../services/containers';
import { canvasImagesOf } from './image';
import type { ViewingDirection, ViewingInfo, ViewingMode } from './structure';

// ---------------------------------------------------------------------------
// Image adjustments (brightness, contrast, saturation, grayscale, invert)
// ---------------------------------------------------------------------------

export interface ImageAdjustments {
  /** Brightness percentage (0-200, default 100). */
  brightness: number;
  /** Contrast percentage (0-200, default 100). */
  contrast: number;
  /** Saturation percentage (0-200, default 100). */
  saturation: number;
  /** Render the image in grayscale. */
  grayscale: boolean;
  /** Invert image colours. */
  invert: boolean;
}

export const DEFAULT_IMAGE_ADJUSTMENTS: Readonly<ImageAdjustments> = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  grayscale: false,
  invert: false,
};

export const ADJUSTMENT_MIN = 0;
export const ADJUSTMENT_MAX = 200;

/** Clamps a percentage adjustment into [0, 200], falling back to 100 for non-finite values. */
export function clampAdjustmentPercent(value: number): number {
  if (!Number.isFinite(value)) return 100;
  return Math.min(ADJUSTMENT_MAX, Math.max(ADJUSTMENT_MIN, Math.round(value)));
}

/** True when every adjustment equals its default value. */
export function isDefaultImageAdjustments(adj: ImageAdjustments): boolean {
  return (
    clampAdjustmentPercent(adj.brightness) === DEFAULT_IMAGE_ADJUSTMENTS.brightness &&
    clampAdjustmentPercent(adj.contrast) === DEFAULT_IMAGE_ADJUSTMENTS.contrast &&
    clampAdjustmentPercent(adj.saturation) === DEFAULT_IMAGE_ADJUSTMENTS.saturation &&
    !adj.grayscale &&
    !adj.invert
  );
}

/**
 * Builds a CSS `filter` string for the given image adjustments.
 * Returns `undefined` when all adjustments are at their defaults so no filter layer is created.
 */
export function buildImageFilter(adj: ImageAdjustments): string | undefined {
  const parts: string[] = [];
  const brightness = clampAdjustmentPercent(adj.brightness);
  const contrast = clampAdjustmentPercent(adj.contrast);
  const saturation = clampAdjustmentPercent(adj.saturation);
  if (brightness !== 100) parts.push(`brightness(${brightness}%)`);
  if (contrast !== 100) parts.push(`contrast(${contrast}%)`);
  if (saturation !== 100) parts.push(`saturate(${saturation}%)`);
  if (adj.grayscale) parts.push('grayscale(100%)');
  if (adj.invert) parts.push('invert(100%)');
  return parts.length > 0 ? parts.join(' ') : undefined;
}

// ---------------------------------------------------------------------------
// Viewing rotation and horizontal flip
// ---------------------------------------------------------------------------

export interface ImageTransform {
  /** Clockwise rotation in degrees, normalised into [0, 360). */
  rotation: number;
  /** Flip horizontally (mirror left-right). */
  mirror: boolean;
}

export const DEFAULT_IMAGE_TRANSFORM: Readonly<ImageTransform> = {
  rotation: 0,
  mirror: false,
};

/** Normalises any finite angle in degrees into [0, 360). Non-finite values return 0. */
export function normalizeRotation(degrees: number): number {
  if (!Number.isFinite(degrees)) return 0;
  const mod = ((degrees % 360) + 360) % 360;
  // Avoid -0 and floating noise that rounds to 360.
  return mod === 0 || Math.abs(mod - 360) < 1e-9 ? 0 : mod;
}

/** Adds `delta` degrees to `current` and normalises into [0, 360). */
export function stepRotation(current: number, delta: number): number {
  return normalizeRotation((Number.isFinite(current) ? current : 0) + (Number.isFinite(delta) ? delta : 0));
}

/** True when rotation is 0 and horizontal flip is off. */
export function isDefaultImageTransform(transform: ImageTransform): boolean {
  return normalizeRotation(transform.rotation) === 0 && !transform.mirror;
}

/**
 * Builds a CSS `transform` string for non-stage images (such as pages in a spread or continuous strip).
 * Returns `undefined` when no transform is applied.
 */
export function buildImageTransformCss(transform: ImageTransform): string | undefined {
  const rot = normalizeRotation(transform.rotation);
  const parts: string[] = [];
  if (rot !== 0) parts.push(`rotate(${rot}deg)`);
  if (transform.mirror) parts.push('scaleX(-1)');
  return parts.length > 0 ? parts.join(' ') : undefined;
}

// ---------------------------------------------------------------------------
// Manual viewing mode and viewing direction override
// ---------------------------------------------------------------------------

export type ViewingModeOverride = Extract<ViewingMode, 'individuals' | 'paged' | 'continuous'>;
export type ViewingDirectionOverride = Extract<ViewingDirection, 'left-to-right' | 'right-to-left'>;

export interface ViewingOverride {
  /** Manual page layout override, or null to follow the manifest's behavior. */
  mode: ViewingModeOverride | null;
  /** Manual reading direction override, or null to follow the manifest's viewingDirection. */
  direction: ViewingDirectionOverride | null;
}

export const DEFAULT_VIEWING_OVERRIDE: Readonly<ViewingOverride> = {
  mode: null,
  direction: null,
};

/** True when neither mode nor direction is overridden. */
export function isDefaultViewingOverride(override: ViewingOverride): boolean {
  return override.mode === null && override.direction === null;
}

/** Merges user overrides on top of the manifest's `ViewingInfo`. */
export function resolveViewing(base: ViewingInfo, override: ViewingOverride): ViewingInfo {
  if (override.mode === null && override.direction === null) return base;
  return {
    ...base,
    mode: override.mode ?? base.mode,
    direction: override.direction ?? base.direction,
  };
}

// ---------------------------------------------------------------------------
// Availability helper (2D image Canvases only, never 3D-only Scenes)
// ---------------------------------------------------------------------------

/**
 * Returns true when the container represents a 2D image Canvas (not a 3D model Scene or audio/video-only Canvas).
 * Also inspects `rawCanvas` when provided so Canvases with SpecificResource transforms converted to a model-less
 * Scene still report as 2D images.
 */
export function has2dImageContainer(container: ContainerInfo | undefined, rawCanvas?: unknown): boolean {
  if (!container) return false;
  const hasModel = container.painting.some((p) => p.options.some((o) => o.kind === 'Model'));
  if (hasModel) return false;
  if (container.painting.some((p) => p.options.some((o) => o.kind === 'Image'))) return true;
  if (rawCanvas && typeof rawCanvas === 'object' && (rawCanvas as { type?: unknown }).type !== 'Scene') {
    const imgs = canvasImagesOf(rawCanvas);
    return imgs.paintings.some((p) => p.options.some((o) => o.kind === 'Image'));
  }
  return false;
}
