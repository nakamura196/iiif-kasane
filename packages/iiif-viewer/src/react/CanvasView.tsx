'use client';

import { useRef, type ReactNode } from 'react';
import { useAtom } from 'jotai';
import ContainerList from './ContainerList';
import { DISPLAYS } from './displays/registry';
import { useTranslations } from './env';
import { galleryOpenAtom, shortcutsHelpOpenAtom, thumbnailStripOpenAtom } from './internalState';
import FullscreenButton from './layout/FullscreenButton';
import GalleryView from './layout/GalleryView';
import { LoadingOverlay } from './layout/Loading';
import ShortcutsHelpDialog from './layout/ShortcutsHelpDialog';
import ThumbnailStrip from './layout/ThumbnailStrip';
import { useViewerShortcuts } from './layout/useViewerShortcuts';
import { useViewer } from './ViewerProvider';
import type { ViewerActionsState } from './Viewer';

export interface CanvasViewProps {
  /** false: hide the previous / next buttons above the image. The arrow keys still turn the pages. */
  pager?: boolean;
  /** Extra controls placed next to the model choice (bottom left of the 3D view). */
  renderActions?: (state: ViewerActionsState) => ReactNode;
  /** Classes added to the outer element (a flex column). Give it a size, e.g. "h-96" or "flex-1". */
  className?: string;
}

const TOOLBAR_BTN_BASE =
  'inline-flex items-center justify-center w-8 h-8 rounded border shadow-sm backdrop-blur-sm transition-colors';
const TOOLBAR_BTN_IDLE =
  'border-[var(--ds-border)] bg-[var(--ds-surface)]/85 text-[var(--ds-fg)] hover:bg-[var(--ds-surface-2)]';
const TOOLBAR_BTN_ACTIVE =
  'border-blue-500 bg-blue-50/95 dark:bg-blue-950/95 text-blue-700 dark:text-blue-300';

/**
 * The shown Canvas / Scene of the surrounding `ViewerProvider`: the page buttons and the image,
 * 3D, video or audio display that fits it. Without the side panel.
 */
export function CanvasView({ pager, renderActions, className = '' }: CanvasViewProps) {
  const t = useTranslations('Viewer');
  const tBrowsing = useTranslations('BrowsingTools');
  const { iiifContent, shownUrl, manifest, failed, containers, selectedIndex, container, select } = useViewer();
  const rootRef = useRef<HTMLDivElement>(null);
  const [galleryOpen, setGalleryOpen] = useAtom(galleryOpenAtom);
  const [thumbnailStripOpen, setThumbnailStripOpen] = useAtom(thumbnailStripOpenAtom);
  const [shortcutsHelpOpen, setShortcutsHelpOpen] = useAtom(shortcutsHelpOpenAtom);

  useViewerShortcuts({
    rootRef,
    manifest,
    containers,
    container,
    selectedIndex,
    select,
  });

  const isCollection = (manifest as { type?: string } | null)?.type === 'Collection';
  const hasMultiplePages = !isCollection && containers.length >= 2;
  const display = container ? DISPLAYS.find((d) => d.match(container)) : undefined;

  let view: ReactNode;
  if (failed) {
    view = <div className="p-4 text-sm text-[var(--ds-fg)]" role="alert">{t('manifestError')}</div>;
  } else if (!manifest) {
    view = (
      <div className="relative w-full h-full min-h-40">
        <LoadingOverlay label={t('loadingManifest')} />
      </div>
    );
  } else if (!container) {
    view = <div className="p-4 text-sm text-[var(--ds-fg)]">{t('empty')}</div>;
  } else if (!display) {
    view = <div className="p-4 text-sm text-[var(--ds-fg)]">{t('unsupportedContent')}</div>;
  } else {
    view = (
      <display.Component
        container={container}
        manifest={manifest}
        iiifContent={iiifContent}
        shownUrl={shownUrl}
        containers={containers}
        selectedIndex={selectedIndex}
        select={select}
        renderActions={renderActions}
      />
    );
  }

  const galleryLabel = galleryOpen ? tBrowsing('closeGallery') : tBrowsing('openGallery');
  const stripLabel = thumbnailStripOpen ? tBrowsing('hideThumbnailStrip') : tBrowsing('showThumbnailStrip');
  const shortcutsLabel = tBrowsing('shortcutsButton');

  return (
    <div ref={rootRef} className={`min-h-0 min-w-0 flex flex-col bg-gray-100 dark:bg-gray-900 ${className}`.trim()}>
      <ContainerList containers={containers} selected={selectedIndex} onSelect={select} pager={pager} />
      <div className="relative flex-1 min-h-0 min-w-0 flex flex-col">
        {display && container ? view : <div className="relative flex-1 min-h-0 min-w-0">{view}</div>}
        {hasMultiplePages && galleryOpen && (
          <GalleryView
            manifest={manifest}
            containers={containers}
            selectedIndex={selectedIndex}
            onSelect={select}
            onClose={() => setGalleryOpen(false)}
          />
        )}
        <div
          className="absolute top-2 right-2 z-20 flex items-center gap-1"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {hasMultiplePages && (
            <button
              type="button"
              data-testid="viewer-gallery-button"
              onClick={() => setGalleryOpen((prev) => !prev)}
              aria-label={galleryLabel}
              aria-pressed={galleryOpen}
              title={galleryLabel}
              className={`${TOOLBAR_BTN_BASE} ${galleryOpen ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_IDLE}`}
            >
              <svg
                className="w-4 h-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.75}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="3" y="3" width="7" height="7" rx="1" />
                <rect x="14" y="3" width="7" height="7" rx="1" />
                <rect x="3" y="14" width="7" height="7" rx="1" />
                <rect x="14" y="14" width="7" height="7" rx="1" />
              </svg>
            </button>
          )}
          {hasMultiplePages && (
            <button
              type="button"
              data-testid="viewer-thumbnail-strip-button"
              onClick={() => setThumbnailStripOpen((prev) => !prev)}
              aria-label={stripLabel}
              aria-pressed={thumbnailStripOpen}
              title={stripLabel}
              className={`${TOOLBAR_BTN_BASE} ${thumbnailStripOpen ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_IDLE}`}
            >
              <svg
                className="w-4 h-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.75}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="3" y="4" width="18" height="10" rx="1.5" />
                <rect x="3" y="17" width="4" height="3" rx="0.5" />
                <rect x="10" y="17" width="4" height="3" rx="0.5" />
                <rect x="17" y="17" width="4" height="3" rx="0.5" />
              </svg>
            </button>
          )}
          <button
            type="button"
            data-testid="viewer-shortcuts-button"
            onClick={() => setShortcutsHelpOpen((prev) => !prev)}
            aria-label={shortcutsLabel}
            aria-pressed={shortcutsHelpOpen}
            title={shortcutsLabel}
            className={`${TOOLBAR_BTN_BASE} ${shortcutsHelpOpen ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_IDLE}`}
          >
            <span className="text-sm font-semibold leading-none" aria-hidden="true">?</span>
          </button>
          <FullscreenButton />
        </div>
        <ShortcutsHelpDialog open={shortcutsHelpOpen} onClose={() => setShortcutsHelpOpen(false)} />
      </div>
      {hasMultiplePages && thumbnailStripOpen && (
        <ThumbnailStrip
          manifest={manifest}
          containers={containers}
          selectedIndex={selectedIndex}
          onSelect={(index) => {
            select(index);
            if (galleryOpen) setGalleryOpen(false);
          }}
        />
      )}
    </div>
  );
}

export default CanvasView;
