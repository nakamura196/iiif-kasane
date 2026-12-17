'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { labelIn, pageMediaOf, pageThumbnailUrl, type ContainerInfo, type ManifestV4 } from '../../core';
import { usePageOrder } from '../displays/structureState';
import { useContentLocale, useTranslations } from '../env';
import PageMediaIcon, { PAGE_MEDIA_LABEL_KEYS } from './PageMediaIcon';

interface ThumbnailStripProps {
  manifest: ManifestV4 | null;
  containers: ContainerInfo[];
  selectedIndex: number;
  onSelect: (index: number) => void;
}

/**
 * Horizontal thumbnail bar docked beneath the main canvas area.
 * Keeps the active page scrolled into view and jumps directly on click.
 */
export default function ThumbnailStrip({
  manifest,
  containers,
  selectedIndex,
  onSelect,
}: ThumbnailStripProps) {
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

  // Keep the active thumbnail scrolled into the visible portion of the strip.
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView?.({
      block: 'nearest',
      inline: 'center',
      behavior: 'smooth',
    });
  }, [selectedIndex, order.length]);

  const rtl = viewing.direction === 'right-to-left';

  return (
    <div
      role="region"
      aria-label={t('thumbnailStripAria')}
      data-testid="viewer-thumbnail-strip"
      className="shrink-0 border-t border-[var(--ds-border)] bg-[var(--ds-surface)] px-2 py-1.5"
    >
      <ol
        ref={listRef}
        dir={rtl ? 'rtl' : undefined}
        className="flex items-stretch gap-1.5 overflow-x-auto pb-0.5"
        aria-label={t('thumbnailStripAria')}
      >
        {order.map((index) => {
          const c = containers[index];
          if (!c) return null;
          const fallbackLabel = tStructure('pageLabel', { index: index + 1 });
          const label = labelIn(c.label, locale) || fallbackLabel;
          const thumb = pageThumbnailUrl(c, rawItems.get(c.id), 160);
          const active = index === selectedIndex;
          return (
            <li key={c.id} className="shrink-0">
              <button
                type="button"
                onClick={() => onSelect(index)}
                aria-current={active ? 'true' : undefined}
                title={label}
                className={`flex flex-col items-center gap-0.5 w-16 p-1 rounded transition-colors ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 ring-2 ring-blue-500'
                    : 'text-[var(--ds-fg)] hover:bg-[var(--ds-surface-2)]'
                }`}
              >
                <span className="w-14 h-12 relative grid place-items-center rounded bg-gray-100 dark:bg-gray-800 overflow-hidden">
                  {thumb && !broken[c.id] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={thumb}
                      alt=""
                      loading="lazy"
                      draggable={false}
                      className="absolute inset-0 w-full h-full object-contain p-0.5"
                      onError={() => setBroken((b) => ({ ...b, [c.id]: true }))}
                    />
                  ) : (
                    (() => {
                      const media = pageMediaOf(c);
                      return (
                        <PageMediaIcon
                          kind={media}
                          label={tStructure(PAGE_MEDIA_LABEL_KEYS[media])}
                          size={22}
                        />
                      );
                    })()
                  )}
                </span>
                <span className="w-full text-center text-[11px] leading-tight tabular-nums truncate">
                  {index + 1}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
