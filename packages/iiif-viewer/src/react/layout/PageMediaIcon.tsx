'use client';

import type { ReactNode } from 'react';
import type { MediaKind } from '../../core';

const MEDIA_ICONS: Record<MediaKind | 'empty', ReactNode> = {
  Model: (
    <>
      <path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7z" />
      <path d="M3.5 7 12 11.5 20.5 7M12 11.5v10" />
    </>
  ),
  Image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="9" cy="9.5" r="1.75" />
      <path d="m3.5 18 5.5-5.5 4 4 2.5-2.5 5 5" />
    </>
  ),
  Video: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M10 9v6l5-3z" />
    </>
  ),
  Audio: (
    <>
      <path d="M9 18V5l11-2v13" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="17.5" cy="16" r="2.5" />
    </>
  ),
  empty: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" strokeDasharray="3 2.5" />
      <path d="m4 4 16 16" />
    </>
  ),
};

export const PAGE_MEDIA_LABEL_KEYS = {
  Model: 'mediaModel',
  Image: 'mediaImage',
  Video: 'mediaVideo',
  Audio: 'mediaAudio',
  empty: 'noImage',
} as const;

/** Fallback icon rendered inside thumbnail slots when no thumbnail image is available or loading fails. */
export default function PageMediaIcon({
  kind,
  label,
  size,
}: {
  kind: MediaKind | 'empty';
  label: string;
  size: number;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      role="img"
      aria-label={label}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-gray-400 dark:text-gray-500"
    >
      <title>{label}</title>
      {MEDIA_ICONS[kind]}
    </svg>
  );
}
