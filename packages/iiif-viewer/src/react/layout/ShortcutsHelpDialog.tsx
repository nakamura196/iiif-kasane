'use client';

import { useEffect, useId, useRef } from 'react';
import { VIEWER_SHORTCUT_LEGEND, type ShortcutLegendItem } from '../../core';
import { useTranslations } from '../env';

interface ShortcutsHelpDialogProps {
  open: boolean;
  onClose: () => void;
}

const LEGEND_MESSAGE_KEYS: Record<ShortcutLegendItem['id'], string> = {
  prevNextPage: 'shortcutPrevNextPage',
  rotateRight: 'shortcutRotateRight',
  rotateLeft: 'shortcutRotateLeft',
  toggleFullscreen: 'shortcutToggleFullscreen',
  toggleGallery: 'shortcutToggleGallery',
  toggleThumbnailStrip: 'shortcutToggleThumbnailStrip',
  toggleShortcutsHelp: 'shortcutToggleShortcutsHelp',
  closeDialog: 'shortcutCloseDialog',
};

/**
 * Modal overlay listing available viewer keyboard shortcuts.
 * Rendered inside the viewer container so it remains visible even in browser fullscreen mode.
 */
export default function ShortcutsHelpDialog({ open, onClose }: ShortcutsHelpDialogProps) {
  const t = useTranslations('BrowsingTools');
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) {
      closeRef.current?.focus();
    }
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="absolute inset-0 z-30 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      onClick={onClose}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="viewer-shortcuts-dialog"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-full overflow-y-auto rounded-lg border border-[var(--ds-border)] bg-[var(--ds-surface)] text-[var(--ds-fg)] shadow-xl"
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[var(--ds-border)]">
          <h2 id={titleId} className="text-sm font-semibold">
            {t('shortcutsTitle')}
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t('shortcutsClose')}
            className="inline-flex items-center justify-center w-7 h-7 rounded text-[var(--ds-fg)] opacity-75 hover:opacity-100 hover:bg-[var(--ds-surface-2)] transition-colors"
          >
            <svg
              className="w-4 h-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>
        <dl className="divide-y divide-[var(--ds-border)] px-4 py-1 text-sm">
          {VIEWER_SHORTCUT_LEGEND.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-xs sm:text-sm text-[var(--ds-fg)]">
                {t(LEGEND_MESSAGE_KEYS[item.id])}
              </dt>
              <dd className="shrink-0 flex items-center gap-1">
                {item.keys.map((k, idx) => (
                  <span key={`${item.id}-${k}`} className="inline-flex items-center gap-1">
                    {idx > 0 && item.keys.length === 2 && item.id === 'rotateLeft' && (
                      <span className="text-xs opacity-60">+</span>
                    )}
                    <kbd className="inline-flex items-center justify-center min-w-[1.5rem] px-1.5 py-0.5 text-xs font-mono rounded border border-[var(--ds-border)] bg-[var(--ds-surface-2)] text-[var(--ds-fg)] shadow-xs">
                      {k}
                    </kbd>
                  </span>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
