// State shared inside the viewer that is not part of the public API (atoms.ts is exported as a whole).

import { atom, type createStore } from 'jotai';
import {
  DEFAULT_IMAGE_ADJUSTMENTS,
  DEFAULT_IMAGE_TRANSFORM,
  DEFAULT_VIEWING_OVERRIDE,
  type CompareItem,
  type ImageAdjustments,
  type ImageTransform,
  type ViewingOverride,
} from '../core';
import type { NavRequest } from './displays/structureState';

/**
 * The page picked by the reader, and the shown manifest (ShownManifest.seq) it belongs to. Another manifest
 * shown starts at its first page, unless going back restores the page saved on the trail.
 */
export const pickedPageAtom = atom<{ shown: number; index: number }>({ shown: 0, index: 0 });

/**
 * Index of the shown container: the picked one while the same manifest is shown, else the first.
 * Kept within the containers.
 */
export function pickedIndex(picked: { shown: number; index: number }, shownSeq: number, count: number): number {
  return Math.min(picked.shown === shownSeq ? picked.index : 0, Math.max(count - 1, 0));
}

/**
 * The language of the resource's own text chosen by the reader (or given by the host as `contentLanguage`).
 * null: not chosen, so the text follows the UI locale as before.
 */
export const contentLanguageAtom = atom<string | null>(null);

/** The host's `onContentLanguageChange`, called when the reader chooses a language (null: none given). */
// (wrapped in an object: jotai would call a function given to set() as an updater)
export const contentLanguageChangeAtom = atom<{ call: (lang: string | undefined) => void } | null>(null);

/** Counts every manifest shown; it only grows (clearing what is shown does not take it back). */
export const shownSeqAtom = atom(0);

/**
 * The number (ShownManifest.seq) of a manifest shown that `onShownChange` does not report: a dropped link (the host
 * has no address to write for it), or the place the host asked for with the browser's Back (it set that itself).
 * Written in the same tick as the manifest shown. Internal: not part of ShownManifest, which hosts can read.
 */
export const quietSeqAtom = atom(0);

/** Going back found nothing it could show (every step of the trail failed to parse): the reader is told. */
export const backFailedAtom = atom(false);

/** The region / time highlighted now (the result of a move). Cleared when the page changes. */
export const focusAtom = atom<NavRequest | null>(null);

/** 0540: when a content state points to several Canvases, the containers shown side by side (the first is selected). */
export const compareAtom = atom<number[]>([]);

/**
 * 0540: when a content state points to Canvases of different manifests, what is shown side by side.
 * anchor is the Canvas index in the open manifest (moving away ends it). failed lists manifests that could not be read.
 */
export interface CompareMulti {
  anchor: number;
  items: CompareItem[];
  failed: string[];
  /** Served JSON of each source (indexed by CompareItem.sourceIndex), when available. */
  raws?: Array<unknown | undefined>;
}
export const compareMultiAtom = atom<CompareMulti | null>(null);

/** The alternative page order chosen (the id of a sequence Range). null: the original order. */
export const sequenceIdAtom = atom<string | null>(null);

/** User-adjusted 2D image filters (brightness, contrast, saturation, grayscale, invert). */
export const imageAdjustmentsAtom = atom<ImageAdjustments>({ ...DEFAULT_IMAGE_ADJUSTMENTS });

/** User-controlled 2D viewing rotation (degrees) and horizontal flip. */
export const imageTransformAtom = atom<ImageTransform>({ ...DEFAULT_IMAGE_TRANSFORM });

/** Manual overrides for multi-page layout mode (single / paged / continuous) and reading direction (LTR / RTL). */
export const viewingOverrideAtom = atom<ViewingOverride>({ ...DEFAULT_VIEWING_OVERRIDE });

/** Whether the main canvas area is showing the full-area thumbnail gallery grid. */
export const galleryOpenAtom = atom(false);

/** Whether the bottom horizontal thumbnail strip is visible (off by default). */
export const thumbnailStripOpenAtom = atom(false);

/** Whether the keyboard shortcuts reference dialog is open. */
export const shortcutsHelpOpenAtom = atom(false);

/** Per-canvas manual override for equirectangular 360° panorama mode (true = 360°, false = flat 2D). */
export const panoramaOverrideAtom = atom<Record<string, boolean>>({});

/** Leave the sequence, focus, compare and reading-tool state of the manifest shown. */
export function resetViewState(store: ReturnType<typeof createStore>): void {
  store.set(sequenceIdAtom, null);
  store.set(focusAtom, null);
  store.set(compareAtom, []);
  store.set(compareMultiAtom, null);
  store.set(imageAdjustmentsAtom, { ...DEFAULT_IMAGE_ADJUSTMENTS });
  store.set(imageTransformAtom, { ...DEFAULT_IMAGE_TRANSFORM });
  store.set(viewingOverrideAtom, { ...DEFAULT_VIEWING_OVERRIDE });
  store.set(galleryOpenAtom, false);
  store.set(shortcutsHelpOpenAtom, false);
  store.set(panoramaOverrideAtom, {});
}

/**
 * Whether a SceneDisplay is mounted, and the Scene it read last. While one is mounted it owns the notes and
 * models of its Scene; otherwise a new locale reads that last Scene again (useManifest).
 */
export const sceneDisplayAtom = atom<{ mounted: boolean; sceneId: string | null }>({ mounted: false, sceneId: null });
