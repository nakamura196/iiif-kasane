import type { ReactNode } from 'react';

const ICON_PROPS = {
  className: 'w-5 h-5 shrink-0',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  viewBox: '0 0 24 24',
  'aria-hidden': true,
};

// Lightweight outline icons (24x24) for each built-in side panel tab so the vertical rail stays dependency-free.
const BUILTIN_ICONS: Record<string, ReactNode> = {
  metadata: (
    <svg {...ICON_PROPS}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <path d="M12 8h.01" />
    </svg>
  ),
  annotations: (
    <svg {...ICON_PROPS}>
      <path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 3V6Z" />
      <path d="M8 9h8" />
      <path d="M8 13h5" />
    </svg>
  ),
  canvasAnnotations: (
    <svg {...ICON_PROPS}>
      <path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 3V6Z" />
      <path d="M8 9h8" />
      <path d="M8 13h5" />
    </svg>
  ),
  transcript: (
    <svg {...ICON_PROPS}>
      <path d="M7 4h7l5 5v11a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" />
      <path d="M14 4v5h5" />
      <path d="M9 13h6" />
      <path d="M9 17h6" />
    </svg>
  ),
  annotationTranscript: (
    <svg {...ICON_PROPS}>
      <path d="M7 4h7l5 5v11a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" />
      <path d="M14 4v5h5" />
      <path d="M9 13h6" />
      <path d="M9 17h4" />
    </svg>
  ),
  structure: (
    <svg {...ICON_PROPS}>
      <path d="M8 6h12" />
      <path d="M8 12h12" />
      <path d="M8 18h12" />
      <path d="M4 6h.01" />
      <path d="M4 12h.01" />
      <path d="M4 18h.01" />
    </svg>
  ),
  pages: (
    <svg {...ICON_PROPS}>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1" />
    </svg>
  ),
  layers: (
    <svg {...ICON_PROPS}>
      <path d="M12 4 3 9l9 5 9-5-9-5Z" />
      <path d="m3 14 9 5 9-5" />
    </svg>
  ),
  imageTools: (
    <svg {...ICON_PROPS}>
      <path d="M4 7h16" />
      <circle cx="9" cy="7" r="2" />
      <path d="M4 12h16" />
      <circle cx="15" cy="12" r="2" />
      <path d="M4 17h16" />
      <circle cx="11" cy="17" r="2" />
    </svg>
  ),
  modelParts: (
    <svg {...ICON_PROPS}>
      <path d="M12 3 4.5 7.2v9.6L12 21l7.5-4.2V7.2L12 3Z" />
      <path d="M12 12 4.5 7.2" />
      <path d="M12 12l7.5-4.8" />
      <path d="M12 12v9" />
    </svg>
  ),
  map: (
    <svg {...ICON_PROPS}>
      <path d="M12 21s6-5.4 6-11a6 6 0 1 0-12 0c0 5.6 6 11 6 11Z" />
      <circle cx="12" cy="10" r="2.2" />
    </svg>
  ),
  contentSearch: (
    <svg {...ICON_PROPS}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </svg>
  ),
  story: (
    <svg {...ICON_PROPS}>
      <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4H12v16H6.5A2.5 2.5 0 0 0 4 22V6.5Z" />
      <path d="M20 6.5A2.5 2.5 0 0 0 17.5 4H12v16h5.5A2.5 2.5 0 0 1 20 22V6.5Z" />
    </svg>
  ),
  inference: (
    <svg {...ICON_PROPS}>
      <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7-4.7-1.8 4.7-1.8L12 3Z" />
      <path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2Z" />
    </svg>
  ),
  puzzle: (
    <svg {...ICON_PROPS}>
      <path d="M10 4a2 2 0 1 1 4 0h3a1 1 0 0 1 1 1v3a2 2 0 1 1 0 4v3a1 1 0 0 1-1 1h-3a2 2 0 1 0-4 0H7a1 1 0 0 1-1-1v-3a2 2 0 1 0 0-4V5a1 1 0 0 1 1-1h3Z" />
    </svg>
  ),
  download: (
    <svg {...ICON_PROPS}>
      <path d="M12 4v11" />
      <path d="m7.5 10.5 4.5 4.5 4.5-4.5" />
      <path d="M4 19h16" />
    </svg>
  ),
  share: (
    <svg {...ICON_PROPS}>
      <circle cx="18" cy="5.5" r="2.5" />
      <circle cx="6" cy="12" r="2.5" />
      <circle cx="18" cy="18.5" r="2.5" />
      <path d="m8.2 10.8 7.6-4.1" />
      <path d="m8.2 13.2 7.6 4.1" />
    </svg>
  ),
  rights: (
    <svg {...ICON_PROPS}>
      <path d="M12 3 5 6v6c0 4.5 3 7.6 7 9 4-1.4 7-4.5 7-9V6l-7-3Z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  ),
};

const FALLBACK_ICON: ReactNode = (
  <svg {...ICON_PROPS}>
    <rect x="4" y="4" width="16" height="16" rx="2" />
    <path d="M8 9h8" />
    <path d="M8 14h5" />
  </svg>
);

export function hasBuiltinPanelIcon(id: string): boolean {
  return id in BUILTIN_ICONS;
}

export function panelIcon(id: string, custom?: ReactNode): ReactNode {
  return custom ?? BUILTIN_ICONS[id] ?? FALLBACK_ICON;
}
