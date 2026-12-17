import { describe, expect, it } from 'vitest';
import { createStore } from 'jotai';
import {
  buildImageFilter,
  containersOf,
  DEFAULT_IMAGE_ADJUSTMENTS,
  DEFAULT_IMAGE_TRANSFORM,
  DEFAULT_VIEWING_OVERRIDE,
  resolveViewing,
  viewingOf,
  type ManifestV4,
} from '../../core';
import { homeView, stageStyleOf, transformView } from '../displays/ImageView';
import {
  imageAdjustmentsAtom,
  imageTransformAtom,
  resetViewState,
  viewingOverrideAtom,
} from '../internalState';
import { visibleBoxOf } from '../overlays/annotationMarks';
import { imageToolsPanel } from './ImageToolsPanel';

const CANVAS = 'https://example.org/canvas/1';

const manifestWithBody = (
  body: Record<string, unknown>,
  containerType: 'Canvas' | 'Scene' = 'Canvas',
  extraManifest: Record<string, unknown> = {},
) =>
  ({
    '@context': 'http://iiif.io/api/presentation/3/context.json',
    id: 'https://example.org/manifest',
    type: 'Manifest',
    label: { en: ['Item'] },
    ...extraManifest,
    items: [
      {
        id: CANVAS,
        type: containerType,
        width: 1000,
        height: 800,
        items: [
          {
            id: `${CANVAS}/page`,
            type: 'AnnotationPage',
            items: [
              {
                id: `${CANVAS}/a/1`,
                type: 'Annotation',
                motivation: 'painting',
                body,
                target: CANVAS,
              },
            ],
          },
        ],
      },
    ],
  }) as unknown as ManifestV4;

describe('imageToolsPanel availability', () => {
  it('is offered for a 2D image Canvas', () => {
    const manifest = manifestWithBody({
      id: 'https://example.org/img.jpg',
      type: 'Image',
      format: 'image/jpeg',
      width: 1000,
      height: 800,
    });
    const [container] = containersOf(manifest);
    expect(imageToolsPanel.available({ container, manifest })).toBe(true);
  });

  it('is hidden for a 3D model Scene', () => {
    const manifest = manifestWithBody(
      { id: 'https://example.org/model.glb', type: 'Model', format: 'model/gltf-binary' },
      'Scene',
    );
    const [container] = containersOf(manifest);
    expect(imageToolsPanel.available({ container, manifest })).toBe(false);
  });

  it('is hidden for video-only and audio-only Canvases', () => {
    const videoManifest = manifestWithBody({
      id: 'https://example.org/clip.mp4',
      type: 'Video',
      format: 'video/mp4',
    });
    const audioManifest = manifestWithBody({
      id: 'https://example.org/clip.mp3',
      type: 'Audio',
      format: 'audio/mpeg',
    });
    expect(imageToolsPanel.available({ container: containersOf(videoManifest)[0], manifest: videoManifest })).toBe(false);
    expect(imageToolsPanel.available({ container: containersOf(audioManifest)[0], manifest: audioManifest })).toBe(false);
  });

  it('is hidden for a Collection or when no container is selected', () => {
    const collection = {
      id: 'https://example.org/collection',
      type: 'Collection',
      items: [],
    } as unknown as ManifestV4;
    expect(imageToolsPanel.available({ container: undefined, manifest: collection })).toBe(false);
  });
});

describe('per-Viewer jotai store isolation for reading tools', () => {
  it('isolates image adjustments, rotation/flip, and viewing overrides between Viewer stores', () => {
    const storeA = createStore();
    const storeB = createStore();

    storeA.set(imageAdjustmentsAtom, {
      brightness: 140,
      contrast: 120,
      saturation: 80,
      grayscale: true,
      invert: true,
    });
    storeA.set(imageTransformAtom, { rotation: 90, mirror: true });
    storeA.set(viewingOverrideAtom, { mode: 'paged', direction: 'right-to-left' });

    expect(buildImageFilter(storeA.get(imageAdjustmentsAtom))).toBe(
      'brightness(140%) contrast(120%) saturate(80%) grayscale(100%) invert(100%)',
    );
    expect(storeB.get(imageAdjustmentsAtom)).toEqual(DEFAULT_IMAGE_ADJUSTMENTS);
    expect(storeB.get(imageTransformAtom)).toEqual(DEFAULT_IMAGE_TRANSFORM);
    expect(storeB.get(viewingOverrideAtom)).toEqual(DEFAULT_VIEWING_OVERRIDE);

    const manifest = { id: 'm', type: 'Manifest', behavior: ['individuals'], viewingDirection: 'left-to-right' };
    expect(resolveViewing(viewingOf(manifest), storeA.get(viewingOverrideAtom))).toMatchObject({
      mode: 'paged',
      direction: 'right-to-left',
    });
    expect(resolveViewing(viewingOf(manifest), storeB.get(viewingOverrideAtom))).toMatchObject({
      mode: 'individuals',
      direction: 'left-to-right',
    });

    resetViewState(storeA);
    expect(storeA.get(imageAdjustmentsAtom)).toEqual(DEFAULT_IMAGE_ADJUSTMENTS);
    expect(storeA.get(imageTransformAtom)).toEqual(DEFAULT_IMAGE_TRANSFORM);
    expect(storeA.get(viewingOverrideAtom)).toEqual(DEFAULT_VIEWING_OVERRIDE);
  });
});

describe('ImageView stage transforms and annotation culling with rotation and mirror', () => {
  const stageBox = { stageW: 400, stageH: 200, boxW: 400, boxH: 400 };

  it('composes CSS transform with rotation and horizontal flip', () => {
    expect(stageStyleOf({ scale: 1, tx: 0, ty: 0, ...stageBox }).transform).toBe('translate(0px, 0px) scale(1)');
    expect(stageStyleOf({ scale: 2, tx: 10, ty: -5, rotation: 90, mirror: true, ...stageBox }).transform).toBe(
      'translate(10px, -5px) rotate(90deg) scale(-2, 2)',
    );
  });

  it('fits rotated stages inside the box at home view and preserves zoom while transforming', () => {
    const fitted = homeView(stageBox, 90, true);
    expect(fitted.rotation).toBe(90);
    expect(fitted.mirror).toBe(true);
    expect(fitted.scale).toBe(1);

    const zoomed = { scale: 2, tx: 40, ty: 0 };
    const flipped = transformView(zoomed, stageBox, 0, true);
    expect(flipped).toEqual({ scale: 2, tx: -40, ty: 0, mirror: true });

    const rotated = transformView(zoomed, stageBox, 90, false);
    expect(rotated.scale).toBe(2);
    expect(rotated.tx).toBeCloseTo(0, 6);
    expect(rotated.ty).toBeCloseTo(40, 6);
    expect(rotated.rotation).toBe(90);
  });

  it('computes mirrored visible Canvas bounds accurately for annotation culling', () => {
    // At scale 2, shifting stage right (+100px) reveals the left side normally, and the right side when mirrored.
    const normalBox = visibleBoxOf(
      { scale: 2, tx: 100, ty: 0, stageW: 400, stageH: 200, boxW: 400, boxH: 200 },
      1000,
      500,
    );
    const mirroredBox = visibleBoxOf(
      { scale: 2, tx: 100, ty: 0, mirror: true, stageW: 400, stageH: 200, boxW: 400, boxH: 200 },
      1000,
      500,
    );
    expect(normalBox.x).toBeCloseTo(125, 3);
    expect(mirroredBox.x).toBeCloseTo(375, 3);
    expect(mirroredBox.w).toBeCloseTo(normalBox.w, 3);
  });
});
