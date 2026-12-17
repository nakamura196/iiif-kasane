import { describe, expect, it } from 'vitest';
import {
  clampPanoramaFov,
  clampPanoramaPitch,
  DEFAULT_PANORAMA_FOV,
  isEquirectangularBehavior,
  isEquirectangularCanvas,
  MAX_PANORAMA_FOV,
  MAX_PANORAMA_PITCH,
  MIN_PANORAMA_FOV,
  MIN_PANORAMA_PITCH,
  resolvePanoramaMode,
  wrapPanoramaYaw,
} from './panorama360';

describe('isEquirectangularBehavior', () => {
  it('recognizes equirectangular, panorama-360, and 360 case-insensitively', () => {
    expect(isEquirectangularBehavior(['equirectangular'])).toBe(true);
    expect(isEquirectangularBehavior(['Equirectangular'])).toBe(true);
    expect(isEquirectangularBehavior(['panorama-360'])).toBe(true);
    expect(isEquirectangularBehavior(['360'])).toBe(true);
    expect(isEquirectangularBehavior('equirectangular')).toBe(true);
    expect(isEquirectangularBehavior(['paged', 'equirectangular'])).toBe(true);
  });

  it('ignores normal 2D behaviors and non-string values', () => {
    expect(isEquirectangularBehavior(['paged'])).toBe(false);
    expect(isEquirectangularBehavior(['individuals'])).toBe(false);
    expect(isEquirectangularBehavior([])).toBe(false);
    expect(isEquirectangularBehavior(undefined)).toBe(false);
    expect(isEquirectangularBehavior(null)).toBe(false);
    expect(isEquirectangularBehavior([123, null])).toBe(false);
  });
});

describe('isEquirectangularCanvas', () => {
  it('detects canvas-level and manifest-level behavior without guessing from aspect ratio', () => {
    expect(isEquirectangularCanvas({ behavior: ['equirectangular'], width: 4096, height: 2048 })).toBe(true);
    expect(isEquirectangularCanvas({ width: 4096, height: 2048 }, { behavior: ['360'] })).toBe(true);
    // Wide 2:1 painting or scroll without behavior tag must stay 2D
    expect(isEquirectangularCanvas({ width: 4096, height: 2048 }, { behavior: ['individuals'] })).toBe(false);
    expect(isEquirectangularCanvas(undefined, undefined)).toBe(false);
  });
});

describe('panorama camera helpers', () => {
  it('clamps FOV safely', () => {
    expect(clampPanoramaFov(72)).toBe(72);
    expect(clampPanoramaFov(5)).toBe(MIN_PANORAMA_FOV);
    expect(clampPanoramaFov(180)).toBe(MAX_PANORAMA_FOV);
    expect(clampPanoramaFov(Number.NaN)).toBe(DEFAULT_PANORAMA_FOV);
  });

  it('clamps pitch safely', () => {
    expect(clampPanoramaPitch(0)).toBe(0);
    expect(clampPanoramaPitch(95)).toBe(MAX_PANORAMA_PITCH);
    expect(clampPanoramaPitch(-95)).toBe(MIN_PANORAMA_PITCH);
    expect(clampPanoramaPitch(Number.NaN)).toBe(0);
  });

  it('wraps yaw into (-180, 180]', () => {
    expect(wrapPanoramaYaw(0)).toBe(0);
    expect(wrapPanoramaYaw(180)).toBe(180);
    expect(wrapPanoramaYaw(-180)).toBe(180);
    expect(wrapPanoramaYaw(270)).toBe(-90);
    expect(wrapPanoramaYaw(-270)).toBe(90);
    expect(wrapPanoramaYaw(540)).toBe(180);
    expect(wrapPanoramaYaw(Number.NaN)).toBe(0);
  });

  it('resolves auto-detection and manual override', () => {
    expect(resolvePanoramaMode(true, undefined)).toBe(true);
    expect(resolvePanoramaMode(false, undefined)).toBe(false);
    expect(resolvePanoramaMode(true, false)).toBe(false);
    expect(resolvePanoramaMode(false, true)).toBe(true);
  });
});
