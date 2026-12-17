'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { labelIn, pageMediaOf, pageThumbnailUrl, type ContainerInfo, type ManifestV4 } from '../../core';
import { usePageOrder } from '../displays/structureState';
import { useContentLocale, useTranslations } from '../env';
import PageMediaIcon, { PAGE_MEDIA_LABEL_KEYS } from './PageMediaIcon';

interface GalleryViewProps {
  manifest: ManifestV4 | null;
  containers: ContainerInfo[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  onClose: () => void;
}

/**
 * Full-area thumbnail grid shown over the main canvas area so the reader can survey all pages
 * at once and jump straight to any page.
 */
export default function GalleryView({
  manifest,
  containers,
  selectedIndex,
  onSelect,
  onClose,
}: GalleryViewProps) {
  const t = useTranslations('BrowsingTools');
  const tStructure = useTranslations('Structure');
  const locale = useContentLocale();
  const { order, viewing } = usePageOrder(manifest, containers);
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  const listRef = useRef<HTMLOListElement>(null);

  const rawItems = useMemo(() => {
    const map = new Map<string, unknown>();
    for (const c of manifest?.items ?? []) map.set((c as { id: string }).id, c);
    return map;
  }, [manifest]);

  // Bring the currently selected page into view when opening the gallery.
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView?.({
      block: 'center',
      inline: 'nearest',
    });
  }, []);

  const rtl = viewing.direction === 'right-to-left';

  return (
    <div
      role="region"
      aria-label={t('galleryAria')}
      data-testid="viewer-gallery"
      className="absolute inset-0 z-10 flex flex-col bg-gray-100 dark:bg-gray-900 overflow-hidden"
    >
      <div className="shrink-0 flex items-center gap-2 px-3 py-2 pr-36 border-b border-[var(--ds-border)] bg-[var(--ds-surface)]">
        <span className="text-sm font-medium text-[var(--ds-fg)]">{t('galleryTitle')}</span>
        <span className="text-xs tabular-nums text-[var(--ds-fg)] opacity-65">
          {t('galleryCount', { count: order.length })}
        </span>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3">
        <ol
          ref={listRef}
          dir={rtl ? 'rtl' : undefined}
          className="grid gap-3"
          style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(8.5rem, 1fr))' }}
          aria-label={t('galleryAria')}
        >
          {order.map((index) => {
            const c = containers[index];
            if (!c) return null;
            const fallbackLabel = tStructure('pageLabel', { index: index + 1 });
            const label = labelIn(c.label, locale) || fallbackLabel;
            const thumb = pageThumbnailUrl(c, rawItems.get(c.id), 320);
            const active = index === selectedIndex;
            const showExtraLabel = label !== fallbackLabel && label !== String(index + 1);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => {
                    onSelect(index);
                    onClose();
                  }}
                  aria-current={active ? 'true' : undefined}
                  title={label}
                  className={`w-full flex flex-col gap-1.5 p-1.5 rounded-md text-left transition-colors ${
                    active
                      ? 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 ring-2 ring-blue-500'
                      : 'bg-[var(--ds-surface)] text-[var(--ds-fg)] ring-1 ring-[var(--ds-border)] hover:bg-[var(--ds-surface-2)]'
                  }`}
                >
                  <span className="w-full aspect-[4/3] relative grid place-items-center rounded bg-gray-100 dark:bg-gray-800 overflow-hidden">
                    {thumb && !broken[c.id] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={thumb}
                        alt=""
                        loading="lazy"
                        draggable={false}
                        className="absolute inset-0 w-full h-full object-contain p-1"
                        onError={() => setBroken((b) => ({ ...b, [c.id]: true }))}
                      />
                    ) : (
                      (() => {
                        const media = pageMediaOf(c);
                        return (
                          <PageMediaIcon
                            kind={media}
                            label={tStructure(PAGE_MEDIA_LABEL_KEYS[media])}
                            size={36}
                          />
                        );
                      })()
                    )}
                  </span>
                  <span className="min-w-0 flex items-baseline gap-1.5 px-0.5 text-xs" dir="auto">
                    <span className="shrink-0 font-medium tabular-nums opacity-75">{index + 1}</span>
                    {showExtraLabel && <span className="truncate">{label}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
