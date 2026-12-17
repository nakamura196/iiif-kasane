import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  containersOf,
  has2dImageContainer,
  isEditableShortcutTarget,
  pageMediaOf,
  resolveViewerShortcut,
  type ManifestV4,
} from '../core';
import { imageToolsPanel } from './panels/ImageToolsPanel';

const HERE = dirname(fileURLToPath(import.meta.url));

function makeCanvas(
  id: string,
  body: Record<string, unknown>,
  containerType: 'Canvas' | 'Scene' = 'Canvas',
) {
  return {
    id,
    type: containerType,
    ...(containerType === 'Canvas' ? { width: 1200, height: 800 } : {}),
    items: [
      {
        id: `${id}/page`,
        type: 'AnnotationPage',
        items: [
          {
            id: `${id}/anno`,
            type: 'Annotation',
            motivation: 'painting',
            body,
            target: id,
          },
        ],
      },
    ],
  };
}

function makeManifest(items: unknown[], type: 'Manifest' | 'Collection' = 'Manifest'): ManifestV4 {
  return {
    '@context': 'http://iiif.io/api/presentation/4/context.json',
    id: 'https://example.org/m',
    type,
    label: { en: ['Test'] },
    items,
  } as unknown as ManifestV4;
}

describe('Cross-media compatibility: 2D, 3D, Video, YouTube, Vimeo, Audio, Collection', () => {
  const image2d = makeCanvas('https://example.org/c/img', {
    id: 'https://example.org/img.jpg',
    type: 'Image',
    format: 'image/jpeg',
  });
  const model3d = makeCanvas(
    'https://example.org/s/3d',
    { id: 'https://example.org/model.glb', type: 'Model', format: 'model/gltf-binary' },
    'Scene',
  );
  const videoMp4 = makeCanvas('https://example.org/c/mp4', {
    id: 'https://example.org/clip.mp4',
    type: 'Video',
    format: 'video/mp4',
  });
  const videoYoutube = makeCanvas('https://example.org/c/yt', {
    id: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    type: 'Video',
    format: 'text/html',
  });
  const videoVimeo = makeCanvas('https://example.org/c/vimeo', {
    id: 'https://vimeo.com/123456789',
    type: 'Video',
    format: 'text/html',
  });
  const audioMp3 = makeCanvas('https://example.org/c/audio', {
    id: 'https://example.org/clip.mp3',
    type: 'Sound',
    format: 'audio/mpeg',
  });

  it('enables imageToolsPanel and 2D rotation shortcut only on 2D image canvases in a mixed manifest', () => {
    const manifest = makeManifest([image2d, model3d, videoMp4, videoYoutube, videoVimeo, audioMp3]);
    const containers = containersOf(manifest);
    expect(containers).toHaveLength(6);

    const expected = [
      { id: 'https://example.org/c/img', is2d: true, media: 'Image' },
      { id: 'https://example.org/s/3d', is2d: false, media: 'Model' },
      { id: 'https://example.org/c/mp4', is2d: false, media: 'Video' },
      { id: 'https://example.org/c/yt', is2d: false, media: 'Video' },
      { id: 'https://example.org/c/vimeo', is2d: false, media: 'Video' },
      { id: 'https://example.org/c/audio', is2d: false, media: 'Audio' },
    ];

    containers.forEach((container, i) => {
      const exp = expected[i];
      expect(container.id).toBe(exp.id);
      expect(pageMediaOf(container)).toBe(exp.media);
      expect(has2dImageContainer(container, manifest.items[i])).toBe(exp.is2d);
      expect(imageToolsPanel.available({ container, manifest })).toBe(exp.is2d);

      const rotR = resolveViewerShortcut(
        { key: 'r' },
        {
          hasMultiplePages: true,
          direction: 'left-to-right',
          is2dImage: exp.is2d,
          helpOpen: false,
          galleryOpen: false,
        },
      );
      expect(rotR).toBe(exp.is2d ? 'rotateRight' : null);
    });
  });

  it('suppresses single-page gallery/strip/arrow shortcuts on single 3D, Video, and Audio manifests', () => {
    for (const item of [model3d, videoMp4, videoYoutube, videoVimeo, audioMp3]) {
      const manifest = makeManifest([item]);
      const [container] = containersOf(manifest);
      const ctx = {
        hasMultiplePages: false,
        direction: 'left-to-right' as const,
        is2dImage: has2dImageContainer(container, item),
        helpOpen: false,
        galleryOpen: false,
      };
      expect(ctx.is2dImage).toBe(false);
      expect(resolveViewerShortcut({ key: 'g' }, ctx)).toBeNull();
      expect(resolveViewerShortcut({ key: 't' }, ctx)).toBeNull();
      expect(resolveViewerShortcut({ key: 'r' }, ctx)).toBeNull();
      expect(resolveViewerShortcut({ key: 'ArrowLeft' }, ctx)).toBeNull();
      expect(resolveViewerShortcut({ key: 'ArrowRight' }, ctx)).toBeNull();
      // Fullscreen and help dialog remain available across all media types.
      expect(resolveViewerShortcut({ key: 'f' }, ctx)).toBe('toggleFullscreen');
      expect(resolveViewerShortcut({ key: '?' }, ctx)).toBe('toggleShortcutsHelp');
    }
  });

  it('ignores viewer shortcuts when focus is inside <video>, <audio>, or editable controls', () => {
    for (const tagName of ['VIDEO', 'AUDIO', 'INPUT', 'TEXTAREA', 'SELECT']) {
      expect(isEditableShortcutTarget({ tagName })).toBe(true);
    }
    expect(isEditableShortcutTarget({ tagName: 'CANVAS' })).toBe(false);
    expect(isEditableShortcutTarget({ tagName: 'DIV' })).toBe(false);
  });

  it('places viewer-toolbar in the top bar outside viewer-stage so it never overlaps 3D/video controls', () => {
    const canvasViewSrc = readFileSync(join(HERE, 'CanvasView.tsx'), 'utf8');
    const containerListSrc = readFileSync(join(HERE, 'ContainerList.tsx'), 'utf8');

    // ContainerList owns the top bar and toolbar slot
    expect(containerListSrc).toContain('data-testid="viewer-topbar"');
    expect(containerListSrc).toContain('data-testid="viewer-toolbar"');

    // CanvasView passes toolbarActions to ContainerList, and does NOT float an absolute toolbar over viewer-stage
    expect(canvasViewSrc).toContain('actions={display && container ? toolbarActions : undefined}');
    expect(canvasViewSrc).toContain('data-testid="viewer-stage"');
    expect(canvasViewSrc).not.toContain('absolute top-2 right-2');
  });
});
