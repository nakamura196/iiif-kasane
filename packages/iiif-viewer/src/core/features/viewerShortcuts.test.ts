import { describe, expect, it } from 'vitest';
import {
  isEditableShortcutTarget,
  resolveHorizontalPageStep,
  resolveViewerShortcut,
  VIEWER_SHORTCUT_LEGEND,
  type ShortcutContext,
} from './viewerShortcuts';

const baseCtx: ShortcutContext = {
  hasMultiplePages: true,
  direction: 'left-to-right',
  is2dImage: true,
  helpOpen: false,
  galleryOpen: false,
};

describe('isEditableShortcutTarget', () => {
  it('returns false for null, undefined, and non-editable elements', () => {
    expect(isEditableShortcutTarget(null)).toBe(false);
    expect(isEditableShortcutTarget(undefined)).toBe(false);
    expect(isEditableShortcutTarget({ tagName: 'DIV' })).toBe(false);
    expect(isEditableShortcutTarget({ tagName: 'BUTTON' })).toBe(false);
  });

  it('returns true for form inputs, media elements, contentEditable, and input ARIA roles', () => {
    expect(isEditableShortcutTarget({ tagName: 'INPUT' })).toBe(true);
    expect(isEditableShortcutTarget({ tagName: 'textarea' })).toBe(true);
    expect(isEditableShortcutTarget({ tagName: 'SELECT' })).toBe(true);
    expect(isEditableShortcutTarget({ tagName: 'VIDEO' })).toBe(true);
    expect(isEditableShortcutTarget({ tagName: 'AUDIO' })).toBe(true);
    expect(isEditableShortcutTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
    expect(isEditableShortcutTarget({ tagName: 'DIV', role: 'textbox' })).toBe(true);
    expect(isEditableShortcutTarget({ tagName: 'DIV', role: 'searchbox' })).toBe(true);
    expect(isEditableShortcutTarget({ tagName: 'DIV', role: 'combobox' })).toBe(true);
    expect(isEditableShortcutTarget({ tagName: 'DIV', role: 'spinbutton' })).toBe(true);
  });
});

describe('resolveHorizontalPageStep', () => {
  it('moves forward on ArrowRight and backward on ArrowLeft for left-to-right', () => {
    expect(resolveHorizontalPageStep('ArrowRight', 'left-to-right')).toBe(1);
    expect(resolveHorizontalPageStep('ArrowLeft', 'left-to-right')).toBe(-1);
  });

  it('reverses direction for right-to-left manuscripts', () => {
    expect(resolveHorizontalPageStep('ArrowLeft', 'right-to-left')).toBe(1);
    expect(resolveHorizontalPageStep('ArrowRight', 'right-to-left')).toBe(-1);
  });

  it('keeps standard left/right mapping for vertical reading directions', () => {
    expect(resolveHorizontalPageStep('ArrowRight', 'top-to-bottom')).toBe(1);
    expect(resolveHorizontalPageStep('ArrowLeft', 'bottom-to-top')).toBe(-1);
  });
});

describe('resolveViewerShortcut', () => {
  it('ignores shortcuts when Ctrl, Meta, or Alt modifiers are pressed', () => {
    expect(resolveViewerShortcut({ key: 'r', ctrlKey: true }, baseCtx)).toBeNull();
    expect(resolveViewerShortcut({ key: 'f', metaKey: true }, baseCtx)).toBeNull();
    expect(resolveViewerShortcut({ key: 'g', altKey: true }, baseCtx)).toBeNull();
    expect(resolveViewerShortcut({ key: '?', ctrlKey: true }, baseCtx)).toBeNull();
  });

  it('maps arrow keys respecting viewing direction when multiple pages are available', () => {
    expect(resolveViewerShortcut({ key: 'ArrowRight' }, baseCtx)).toBe('nextPage');
    expect(resolveViewerShortcut({ key: 'ArrowLeft' }, baseCtx)).toBe('prevPage');
    expect(resolveViewerShortcut({ key: 'ArrowLeft' }, { ...baseCtx, direction: 'right-to-left' })).toBe('nextPage');
    expect(resolveViewerShortcut({ key: 'ArrowRight' }, { ...baseCtx, direction: 'right-to-left' })).toBe('prevPage');
    expect(resolveViewerShortcut({ key: 'ArrowRight' }, { ...baseCtx, hasMultiplePages: false })).toBeNull();
    expect(resolveViewerShortcut({ key: 'ArrowRight', shiftKey: true }, baseCtx)).toBeNull();
  });

  it('maps r and Shift+R to 90-degree clockwise and counter-clockwise rotation on 2D images only', () => {
    expect(resolveViewerShortcut({ key: 'r' }, baseCtx)).toBe('rotateRight');
    expect(resolveViewerShortcut({ key: 'R', shiftKey: true }, baseCtx)).toBe('rotateLeft');
    expect(resolveViewerShortcut({ key: 'r', shiftKey: true }, baseCtx)).toBe('rotateLeft');
    expect(resolveViewerShortcut({ key: 'r' }, { ...baseCtx, is2dImage: false })).toBeNull();
    expect(resolveViewerShortcut({ key: 'r' }, { ...baseCtx, galleryOpen: true })).toBeNull();
  });

  it('maps f, g, and t appropriately', () => {
    expect(resolveViewerShortcut({ key: 'f' }, baseCtx)).toBe('toggleFullscreen');
    expect(resolveViewerShortcut({ key: 'f' }, { ...baseCtx, hasMultiplePages: false, is2dImage: false })).toBe(
      'toggleFullscreen',
    );
    expect(resolveViewerShortcut({ key: 'g' }, baseCtx)).toBe('toggleGallery');
    expect(resolveViewerShortcut({ key: 'g' }, { ...baseCtx, hasMultiplePages: false })).toBeNull();
    expect(resolveViewerShortcut({ key: 't' }, baseCtx)).toBe('toggleThumbnailStrip');
    expect(resolveViewerShortcut({ key: 't' }, { ...baseCtx, hasMultiplePages: false })).toBeNull();
  });

  it('toggles help dialog on ? and closes help or gallery on Escape', () => {
    expect(resolveViewerShortcut({ key: '?', shiftKey: true }, baseCtx)).toBe('toggleShortcutsHelp');
    expect(resolveViewerShortcut({ key: '?' }, baseCtx)).toBe('toggleShortcutsHelp');
    expect(resolveViewerShortcut({ key: '/', shiftKey: true }, baseCtx)).toBe('toggleShortcutsHelp');

    expect(resolveViewerShortcut({ key: 'Escape' }, baseCtx)).toBeNull();
    expect(resolveViewerShortcut({ key: 'Escape' }, { ...baseCtx, helpOpen: true })).toBe('closeShortcutsHelp');
    expect(resolveViewerShortcut({ key: 'Escape' }, { ...baseCtx, galleryOpen: true })).toBe('toggleGallery');
    // When both are open, Escape closes the help dialog first.
    expect(resolveViewerShortcut({ key: 'Escape' }, { ...baseCtx, helpOpen: true, galleryOpen: true })).toBe(
      'closeShortcutsHelp',
    );
  });

  it('suppresses navigation and view shortcuts while help dialog is open', () => {
    const helpCtx: ShortcutContext = { ...baseCtx, helpOpen: true };
    expect(resolveViewerShortcut({ key: 'f' }, helpCtx)).toBeNull();
    expect(resolveViewerShortcut({ key: 'g' }, helpCtx)).toBeNull();
    expect(resolveViewerShortcut({ key: 't' }, helpCtx)).toBeNull();
    expect(resolveViewerShortcut({ key: 'r' }, helpCtx)).toBeNull();
    expect(resolveViewerShortcut({ key: 'ArrowRight' }, helpCtx)).toBeNull();
    expect(resolveViewerShortcut({ key: '?' }, helpCtx)).toBe('toggleShortcutsHelp');
  });

  it('suppresses arrow page navigation while gallery view is open', () => {
    const galleryCtx: ShortcutContext = { ...baseCtx, galleryOpen: true };
    expect(resolveViewerShortcut({ key: 'ArrowRight' }, galleryCtx)).toBeNull();
    expect(resolveViewerShortcut({ key: 'ArrowLeft' }, galleryCtx)).toBeNull();
    expect(resolveViewerShortcut({ key: 'g' }, galleryCtx)).toBe('toggleGallery');
  });
});

describe('VIEWER_SHORTCUT_LEGEND', () => {
  it('lists all documented shortcut entries with non-empty key labels', () => {
    expect(VIEWER_SHORTCUT_LEGEND.length).toBeGreaterThanOrEqual(7);
    for (const item of VIEWER_SHORTCUT_LEGEND) {
      expect(item.keys.length).toBeGreaterThan(0);
    }
  });
});
