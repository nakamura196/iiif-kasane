// viewerShortcuts: pure helpers for viewer keyboard shortcuts and editable-target filtering.
// No dependency on React or the DOM.

import type { ViewingDirection } from './structure';

export type ViewerShortcutAction =
  | 'prevPage'
  | 'nextPage'
  | 'rotateRight'
  | 'rotateLeft'
  | 'toggleFullscreen'
  | 'toggleGallery'
  | 'toggleThumbnailStrip'
  | 'toggleShortcutsHelp'
  | 'closeShortcutsHelp';

export interface ShortcutKeyInput {
  /** KeyboardEvent.key value. */
  key: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

export interface ShortcutTargetInfo {
  /** Element tag name (case-insensitive). */
  tagName?: string | null;
  /** True when the target is contentEditable. */
  isContentEditable?: boolean;
  /** ARIA role attribute value, if any. */
  role?: string | null;
}

export interface ShortcutContext {
  /** True when the manifest has two or more pages and is not a Collection. */
  hasMultiplePages: boolean;
  /** Effective viewing direction of the manifest. */
  direction: ViewingDirection;
  /** True when the shown container is a 2D image Canvas. */
  is2dImage: boolean;
  /** True when the shortcuts help dialog is currently open. */
  helpOpen: boolean;
  /** True when the main gallery view is currently open. */
  galleryOpen: boolean;
}

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'AUDIO', 'VIDEO']);
const EDITABLE_ROLES = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton']);

/**
 * Returns true when keyboard shortcuts should be ignored because the event target is an
 * editable control or media element.
 */
export function isEditableShortcutTarget(target: ShortcutTargetInfo | null | undefined): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  if (target.tagName && EDITABLE_TAGS.has(target.tagName.toUpperCase())) return true;
  if (target.role && EDITABLE_ROLES.has(target.role.toLowerCase())) return true;
  return false;
}

/**
 * Resolves a horizontal arrow key into a page step (-1 for previous, +1 for next)
 * according to the manifest's viewing direction.
 */
export function resolveHorizontalPageStep(
  key: 'ArrowLeft' | 'ArrowRight',
  direction: ViewingDirection,
): -1 | 1 {
  const rtl = direction === 'right-to-left';
  if (key === 'ArrowRight') return rtl ? -1 : 1;
  return rtl ? 1 : -1;
}

/**
 * Maps a keyboard event and current viewer context to a shortcut action, or `null`
 * if the key should not trigger a viewer shortcut.
 */
export function resolveViewerShortcut(
  input: ShortcutKeyInput,
  context: ShortcutContext,
): ViewerShortcutAction | null {
  if (input.ctrlKey || input.metaKey || input.altKey) return null;

  const { key, shiftKey = false } = input;

  if (key === 'Escape') {
    if (context.helpOpen) return 'closeShortcutsHelp';
    if (context.galleryOpen) return 'toggleGallery';
    return null;
  }

  if (key === '?' || (key === '/' && shiftKey)) {
    return 'toggleShortcutsHelp';
  }

  // While the help dialog is open, suppress other shortcuts so the reader can dismiss it cleanly.
  if (context.helpOpen) return null;

  const lower = key.toLowerCase();

  if (lower === 'f' && !shiftKey) {
    return 'toggleFullscreen';
  }

  if (lower === 'g' && !shiftKey) {
    return context.hasMultiplePages ? 'toggleGallery' : null;
  }

  if (lower === 't' && !shiftKey) {
    return context.hasMultiplePages ? 'toggleThumbnailStrip' : null;
  }

  if (lower === 'r') {
    if (!context.is2dImage || context.galleryOpen) return null;
    return shiftKey || key === 'R' ? 'rotateLeft' : 'rotateRight';
  }

  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    if (!context.hasMultiplePages || context.galleryOpen || shiftKey) return null;
    return resolveHorizontalPageStep(key, context.direction) === 1 ? 'nextPage' : 'prevPage';
  }

  return null;
}

export interface ShortcutLegendItem {
  id:
    | 'prevNextPage'
    | 'rotateRight'
    | 'rotateLeft'
    | 'toggleFullscreen'
    | 'toggleGallery'
    | 'toggleThumbnailStrip'
    | 'toggleShortcutsHelp'
    | 'closeDialog';
  keys: readonly string[];
  scope: 'all' | 'multiPage' | 'image2d';
}

/** Ordered list of shortcuts shown in the help dialog. */
export const VIEWER_SHORTCUT_LEGEND: readonly ShortcutLegendItem[] = [
  { id: 'prevNextPage', keys: ['←', '→'], scope: 'multiPage' },
  { id: 'rotateRight', keys: ['R'], scope: 'image2d' },
  { id: 'rotateLeft', keys: ['Shift', 'R'], scope: 'image2d' },
  { id: 'toggleFullscreen', keys: ['F'], scope: 'all' },
  { id: 'toggleGallery', keys: ['G'], scope: 'multiPage' },
  { id: 'toggleThumbnailStrip', keys: ['T'], scope: 'multiPage' },
  { id: 'toggleShortcutsHelp', keys: ['?'], scope: 'all' },
  { id: 'closeDialog', keys: ['Esc'], scope: 'all' },
];
