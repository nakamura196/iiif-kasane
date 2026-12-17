'use client';

import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import {
  has2dImageContainer,
  isEditableShortcutTarget,
  isEquirectangularCanvas,
  resolvePanoramaMode,
  resolveViewerShortcut,
  stepRotation,
  type ContainerInfo,
  type ManifestV4,
} from '../../core';
import { shownManifestAtom } from '../atoms';
import { usePageOrder } from '../displays/structureState';
import {
  galleryOpenAtom,
  imageTransformAtom,
  panoramaOverrideAtom,
  shortcutsHelpOpenAtom,
  thumbnailStripOpenAtom,
} from '../internalState';
import { toggleElementFullscreen } from './FullscreenButton';

interface UseViewerShortcutsParams {
  rootRef: RefObject<HTMLElement | null>;
  manifest: ManifestV4 | null;
  containers: ContainerInfo[];
  container: ContainerInfo | undefined;
  selectedIndex: number;
  select: (index: number) => void;
}

function targetInfoOf(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return null;
  return {
    tagName: target.tagName,
    isContentEditable: target.isContentEditable,
    role: target.getAttribute('role'),
  };
}

function isTargetInThisViewer(target: EventTarget | null, viewerRoot: Element | null): boolean {
  if (!viewerRoot) return false;
  if (target instanceof Node && viewerRoot.contains(target)) return true;
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  if (active && viewerRoot.contains(active)) return true;
  // When focus is still on the document body/root, allow shortcuts only if this is the sole viewer on the page.
  const isNeutral =
    !active || active === document.body || active === document.documentElement;
  if (isNeutral && typeof document !== 'undefined') {
    return document.querySelectorAll('.iiif-viewer').length <= 1;
  }
  return false;
}

/**
 * Registers keyboard shortcuts for the viewer (page navigation, 2D rotation, fullscreen,
 * gallery toggle, thumbnail strip toggle, and shortcut help dialog).
 */
export function useViewerShortcuts({
  rootRef,
  manifest,
  containers,
  container,
  selectedIndex,
  select,
}: UseViewerShortcutsParams): void {
  const [galleryOpen, setGalleryOpen] = useAtom(galleryOpenAtom);
  const setThumbnailStripOpen = useSetAtom(thumbnailStripOpenAtom);
  const [helpOpen, setHelpOpen] = useAtom(shortcutsHelpOpenAtom);
  const setImageTransform = useSetAtom(imageTransformAtom);
  const panoramaOverrides = useAtomValue(panoramaOverrideAtom);
  const shown = useAtomValue(shownManifestAtom);

  const isCollection = (manifest as { type?: string } | null)?.type === 'Collection';
  const hasMultiplePages = !isCollection && containers.length >= 2;
  const { viewing, groups } = usePageOrder(manifest, containers);

  const rawCanvas = useMemo(() => {
    if (!container) return undefined;
    const rawItems = (shown?.raw as { items?: unknown[] } | undefined)?.items ?? manifest?.items;
    return rawItems?.find((item) => (item as { id?: string }).id === container.id);
  }, [container, manifest, shown]);

  const panoramaActive = useMemo(() => {
    if (!container) return false;
    const auto = isEquirectangularCanvas(rawCanvas, shown?.raw ?? manifest);
    return resolvePanoramaMode(auto, panoramaOverrides[container.id]);
  }, [container, rawCanvas, shown, manifest, panoramaOverrides]);

  const is2dImage = useMemo(
    () => !panoramaActive && has2dImageContainer(container, rawCanvas),
    [panoramaActive, container, rawCanvas],
  );

  const stateRef = useRef({
    hasMultiplePages,
    direction: viewing.direction,
    groups,
    selectedIndex,
    select,
    is2dImage,
    galleryOpen,
    helpOpen,
  });

  useEffect(() => {
    stateRef.current = {
      hasMultiplePages,
      direction: viewing.direction,
      groups,
      selectedIndex,
      select,
      is2dImage,
      galleryOpen,
      helpOpen,
    };
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (isEditableShortcutTarget(targetInfoOf(e.target))) return;

      const anchor = rootRef.current;
      const viewerRoot = anchor?.closest('.iiif-viewer') ?? anchor;
      if (!isTargetInThisViewer(e.target, viewerRoot)) return;

      const s = stateRef.current;
      const action = resolveViewerShortcut(
        {
          key: e.key,
          shiftKey: e.shiftKey,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          altKey: e.altKey,
        },
        {
          hasMultiplePages: s.hasMultiplePages,
          direction: s.direction,
          is2dImage: s.is2dImage,
          helpOpen: s.helpOpen,
          galleryOpen: s.galleryOpen,
        },
      );
      if (!action) return;

      e.preventDefault();
      switch (action) {
        case 'nextPage':
        case 'prevPage': {
          const groupAt = s.groups.findIndex((g) => g.includes(s.selectedIndex));
          const nextGroup = s.groups[groupAt + (action === 'nextPage' ? 1 : -1)];
          if (nextGroup && nextGroup.length > 0) s.select(nextGroup[0]);
          break;
        }
        case 'rotateRight':
          setImageTransform((prev) => ({ ...prev, rotation: stepRotation(prev.rotation, 90) }));
          break;
        case 'rotateLeft':
          setImageTransform((prev) => ({ ...prev, rotation: stepRotation(prev.rotation, -90) }));
          break;
        case 'toggleFullscreen':
          toggleElementFullscreen(anchor);
          break;
        case 'toggleGallery':
          setGalleryOpen((prev) => !prev);
          break;
        case 'toggleThumbnailStrip':
          setThumbnailStripOpen((prev) => !prev);
          break;
        case 'toggleShortcutsHelp':
          setHelpOpen((prev) => !prev);
          break;
        case 'closeShortcutsHelp':
          setHelpOpen(false);
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rootRef, setGalleryOpen, setHelpOpen, setImageTransform, setThumbnailStripOpen]);
}
