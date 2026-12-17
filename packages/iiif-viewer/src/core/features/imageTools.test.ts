import { describe, expect, it } from 'vitest';
import type { ContainerInfo } from '../services/containers';
import type { ViewingInfo } from './structure';
import {
  buildImageFilter,
  buildImageTransformCss,
  clampAdjustmentPercent,
  DEFAULT_IMAGE_ADJUSTMENTS,
  DEFAULT_IMAGE_TRANSFORM,
  DEFAULT_VIEWING_OVERRIDE,
  has2dImageContainer,
  isDefaultImageAdjustments,
  isDefaultImageTransform,
  isDefaultViewingOverride,
  normalizeRotation,
  resolveViewing,
  stepRotation,
} from './imageTools';

describe('imageTools adjustments', () => {
  it('clamps adjustment percentages into [0, 200] and handles non-finite inputs', () => {
    expect(clampAdjustmentPercent(-10)).toBe(0);
    expect(clampAdjustmentPercent(0)).toBe(0);
    expect(clampAdjustmentPercent(125.6)).toBe(126);
    expect(clampAdjustmentPercent(200)).toBe(200);
    expect(clampAdjustmentPercent(500)).toBe(200);
    expect(clampAdjustmentPercent(Number.NaN)).toBe(100);
    expect(clampAdjustmentPercent(Number.POSITIVE_INFINITY)).toBe(100);
    expect(clampAdjustmentPercent(Number.NEGATIVE_INFINITY)).toBe(100);
  });

  it('returns undefined filter and true default check for default adjustments', () => {
    expect(isDefaultImageAdjustments({ ...DEFAULT_IMAGE_ADJUSTMENTS })).toBe(true);
    expect(buildImageFilter({ ...DEFAULT_IMAGE_ADJUSTMENTS })).toBeUndefined();
  });

  it('builds a CSS filter string only for changed adjustments in stable order', () => {
    expect(buildImageFilter({ ...DEFAULT_IMAGE_ADJUSTMENTS, brightness: 130 })).toBe('brightness(130%)');
    expect(buildImageFilter({ ...DEFAULT_IMAGE_ADJUSTMENTS, contrast: 80, saturation: 150 })).toBe(
      'contrast(80%) saturate(150%)',
    );
    expect(
      buildImageFilter({
        brightness: 120,
        contrast: 90,
        saturation: 50,
        grayscale: true,
        invert: true,
      }),
    ).toBe('brightness(120%) contrast(90%) saturate(50%) grayscale(100%) invert(100%)');
  });

  it('clamps out-of-range values inside buildImageFilter and isDefaultImageAdjustments', () => {
    expect(buildImageFilter({ ...DEFAULT_IMAGE_ADJUSTMENTS, brightness: 999, contrast: -50 })).toBe(
      'brightness(200%) contrast(0%)',
    );
    expect(isDefaultImageAdjustments({ ...DEFAULT_IMAGE_ADJUSTMENTS, grayscale: true })).toBe(false);
    expect(isDefaultImageAdjustments({ ...DEFAULT_IMAGE_ADJUSTMENTS, invert: true })).toBe(false);
    expect(isDefaultImageAdjustments({ ...DEFAULT_IMAGE_ADJUSTMENTS, brightness: Number.NaN })).toBe(true);
  });
});

describe('imageTools rotation and flip', () => {
  it('normalises rotation degrees into [0, 360)', () => {
    expect(normalizeRotation(0)).toBe(0);
    expect(normalizeRotation(-0)).toBe(0);
    expect(normalizeRotation(90)).toBe(90);
    expect(normalizeRotation(360)).toBe(0);
    expect(normalizeRotation(450)).toBe(90);
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(-360)).toBe(0);
    expect(normalizeRotation(-450)).toBe(270);
    expect(normalizeRotation(Number.NaN)).toBe(0);
    expect(normalizeRotation(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('steps rotation cleanly left (-90) and right (+90)', () => {
    expect(stepRotation(0, -90)).toBe(270);
    expect(stepRotation(270, 90)).toBe(0);
    expect(stepRotation(45, 90)).toBe(135);
    expect(stepRotation(30, -90)).toBe(300);
  });

  it('detects default transforms including 360deg equivalents', () => {
    expect(isDefaultImageTransform({ ...DEFAULT_IMAGE_TRANSFORM })).toBe(true);
    expect(isDefaultImageTransform({ rotation: 360, mirror: false })).toBe(true);
    expect(isDefaultImageTransform({ rotation: 90, mirror: false })).toBe(false);
    expect(isDefaultImageTransform({ rotation: 0, mirror: true })).toBe(false);
  });

  it('builds CSS transform strings for non-stage images', () => {
    expect(buildImageTransformCss({ ...DEFAULT_IMAGE_TRANSFORM })).toBeUndefined();
    expect(buildImageTransformCss({ rotation: 90, mirror: false })).toBe('rotate(90deg)');
    expect(buildImageTransformCss({ rotation: 0, mirror: true })).toBe('scaleX(-1)');
    expect(buildImageTransformCss({ rotation: -90, mirror: true })).toBe('rotate(270deg) scaleX(-1)');
  });
});

describe('imageTools viewing mode and direction override', () => {
  const manifestViewing: ViewingInfo = {
    mode: 'paged',
    direction: 'right-to-left',
    behavior: ['paged'],
  };

  it('returns the manifest default unchanged when override is empty', () => {
    expect(isDefaultViewingOverride({ ...DEFAULT_VIEWING_OVERRIDE })).toBe(true);
    expect(resolveViewing(manifestViewing, DEFAULT_VIEWING_OVERRIDE)).toBe(manifestViewing);
  });

  it('overrides mode and/or direction independently while keeping manifest defaults for null fields', () => {
    expect(resolveViewing(manifestViewing, { mode: 'individuals', direction: null })).toEqual({
      mode: 'individuals',
      direction: 'right-to-left',
      behavior: ['paged'],
    });
    expect(resolveViewing(manifestViewing, { mode: null, direction: 'left-to-right' })).toEqual({
      mode: 'paged',
      direction: 'left-to-right',
      behavior: ['paged'],
    });
    expect(resolveViewing(manifestViewing, { mode: 'continuous', direction: 'left-to-right' })).toEqual({
      mode: 'continuous',
      direction: 'left-to-right',
      behavior: ['paged'],
    });
    expect(isDefaultViewingOverride({ mode: 'paged', direction: null })).toBe(false);
    expect(isDefaultViewingOverride({ mode: null, direction: 'right-to-left' })).toBe(false);
  });
});

describe('has2dImageContainer', () => {
  const containerWith = (kind: ContainerInfo['kind'], mediaKinds: Array<'Image' | 'Model' | 'Video' | 'Audio'>): ContainerInfo => ({
    id: 'https://example.org/c/1',
    kind,
    label: { en: ['c'] },
    painting: mediaKinds.map((m, i) => ({
      id: `p-${i}`,
      label: undefined,
      options: [{ url: `https://example.org/m-${i}`, kind: m }],
    })),
    supplementing: [],
  });

  it('returns true for 2D image Canvases and false for 3D models or audio/video-only Canvases', () => {
    expect(has2dImageContainer(undefined)).toBe(false);
    expect(has2dImageContainer(containerWith('Canvas', ['Image']))).toBe(true);
    expect(has2dImageContainer(containerWith('Scene', ['Model']))).toBe(false);
    expect(has2dImageContainer(containerWith('Scene', ['Model', 'Image']))).toBe(false);
    expect(has2dImageContainer(containerWith('Canvas', ['Video']))).toBe(false);
    expect(has2dImageContainer(containerWith('Canvas', ['Audio']))).toBe(false);
  });

  it('falls back to rawCanvas for model-less Scenes converted from SpecificResource image Canvases', () => {
    const emptyScene = containerWith('Scene', []);
    expect(has2dImageContainer(emptyScene)).toBe(false);
    const rawCanvas = {
      id: 'https://example.org/c/1',
      type: 'Canvas',
      width: 1000,
      height: 800,
      items: [
        {
          id: 'https://example.org/c/1/page',
          type: 'AnnotationPage',
          items: [
            {
              id: 'https://example.org/c/1/a1',
              type: 'Annotation',
              motivation: 'painting',
              body: {
                type: 'SpecificResource',
                source: { id: 'https://example.org/img.jpg', type: 'Image', width: 1000, height: 800 },
                transform: [{ type: 'RotateTransform', angle: 90 }],
              },
              target: 'https://example.org/c/1',
            },
          ],
        },
      ],
    };
    expect(has2dImageContainer(emptyScene, rawCanvas)).toBe(true);
    expect(has2dImageContainer(emptyScene, { id: 'https://example.org/s/1', type: 'Scene' })).toBe(false);
  });
});
