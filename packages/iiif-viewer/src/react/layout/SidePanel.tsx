'use client';

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { useTranslations } from '../env';

// Collapsible side panel (right or left on wide screens, bottom on narrow screens).
// Open state, width, and height are persisted in localStorage across pages.
const STORAGE_KEY = 'iiif3d.sidePanelOpen';
const WIDTH_KEY = 'iiif3d.sidePanelWidth';
const HEIGHT_KEY = 'iiif3d.sidePanelHeight';
const MIN_WIDTH = 240;
const MIN_HEIGHT = 120;
const MAX_RATIO = 0.7;
const MAX_HEIGHT_RATIO = 0.8;
const NARROW = '(max-width: 639px)';

export type SidePanelPosition = 'left' | 'right';

export function readInitialSidePanelOpen(initialOpen?: boolean, openOnStart = false): boolean {
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // Fall back to viewport width when storage is unavailable.
  }
  const fallback = saved !== null ? saved === '1' : !window.matchMedia(NARROW).matches;
  return openOnStart || (initialOpen ?? fallback);
}

export function writeSidePanelOpen(next: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
  } catch {
    // Toggling still works when storage is unavailable.
  }
}

// Tailwind scans class names statically, so each breakpoint lists full class strings.
const CLASSES = {
  sm: {
    height: 'h-[50%] sm:h-full',
    sizedHeight: 'h-[min(var(--side-h),80%)] sm:h-full',
    width: 'sm:w-[30%]',
    sizedWidth: 'sm:w-[var(--side-w)]',
    handle: 'hidden sm:block',
    closedLeft: 'h-10 sm:h-full sm:w-10 flex-row sm:flex-col border-t sm:border-t-0 sm:border-r',
    closedRight: 'h-10 sm:h-full sm:w-10 flex-row sm:flex-col border-t sm:border-t-0 sm:border-l',
    closedMobileOnly: 'h-10 flex-row border-t sm:hidden',
    desktop: 'hidden sm:block',
    mobile: 'sm:hidden',
  },
  lg: {
    height: 'h-[40%] lg:h-full',
    sizedHeight: 'h-[min(var(--side-h),80%)] lg:h-full',
    width: 'lg:w-96',
    sizedWidth: 'lg:w-[var(--side-w)]',
    handle: 'hidden lg:block',
    closedLeft: 'h-10 lg:h-full lg:w-10 flex-row lg:flex-col border-t lg:border-t-0 lg:border-r',
    closedRight: 'h-10 lg:h-full lg:w-10 flex-row lg:flex-col border-t lg:border-t-0 lg:border-l',
    closedMobileOnly: 'h-10 flex-row border-t lg:hidden',
    desktop: 'hidden lg:block',
    mobile: 'lg:hidden',
  },
} as const;

const Chevron = ({ dir }: { dir: 'left' | 'right' | 'up' | 'down' }) => {
  const d = { left: 'M15 19l-7-7 7-7', right: 'M9 5l7 7-7 7', up: 'M5 15l7-7 7 7', down: 'M19 9l-7 7-7-7' }[dir];
  return (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={d} />
    </svg>
  );
};

type Props = {
  children: React.ReactNode;
  /** Breakpoint where the panel moves beside the canvas instead of below it. */
  breakpoint?: 'sm' | 'lg';
  /** Which side of the canvas the panel sits on at wide viewports. Defaults to 'right' for backwards compatibility. */
  position?: SidePanelPosition;
  className?: string;
  /** Always start open even when localStorage recorded closed (e.g. deep link to a panel tab). */
  openOnStart?: boolean;
  /** Host-controlled initial open state; overrides localStorage without overwriting it. */
  initialOpen?: boolean;
  /** Controlled open state. When omitted, SidePanel manages its own state. */
  open?: boolean;
  /** Called when the user toggles the panel open or closed. */
  onOpenChange?: (open: boolean) => void;
  /** Hide desktop open/close affordances when an external icon rail controls toggling on wide screens. */
  hideDesktopToggle?: boolean;
  /** Extra classes applied to the outer SidePanel container (e.g. responsive flex ordering). */
  wrapperClassName?: string;
};

export default function SidePanel({
  children,
  breakpoint = 'sm',
  position = 'right',
  className = '',
  openOnStart = false,
  initialOpen,
  open: controlledOpen,
  onOpenChange,
  hideDesktopToggle = false,
  wrapperClassName = '',
}: Props) {
  const t = useTranslations('SidePanel');
  const c = CLASSES[breakpoint];
  const [innerOpen, setInnerOpen] = useState(true);
  const open = controlledOpen ?? innerOpen;
  const [width, setWidth] = useState<number | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (controlledOpen === undefined) {
      setInnerOpen(readInitialSidePanelOpen(initialOpen, openOnStart));
    }
    try {
      const w = Number(window.localStorage.getItem(WIDTH_KEY));
      if (w >= MIN_WIDTH) setWidth(w);
    } catch {
      // Keep default width when storage is unavailable.
    }
    try {
      const h = Number(window.localStorage.getItem(HEIGHT_KEY));
      if (h >= MIN_HEIGHT) setHeight(h);
    } catch {
      // Keep default height when storage is unavailable.
    }
    // Run once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Drag the inner edge (right edge when on the left, left edge when on the right) to resize width,
  // or the top edge on narrow screens to resize height.
  const startResize = (axis: 'x' | 'y', e: PointerEvent<HTMLDivElement>) => {
    const el = box.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const rect = parent.getBoundingClientRect();
    const [min, max, set, key] =
      axis === 'x'
        ? [MIN_WIDTH, parent.clientWidth * MAX_RATIO, setWidth, WIDTH_KEY]
        : [MIN_HEIGHT, parent.clientHeight * MAX_HEIGHT_RATIO, setHeight, HEIGHT_KEY];
    const own = el.getBoundingClientRect();
    let last = axis === 'x' ? own.width : own.height;
    const move = (ev: globalThis.PointerEvent) => {
      const size =
        axis === 'x'
          ? position === 'left'
            ? ev.clientX - own.left
            : own.right - ev.clientX
          : rect.bottom - ev.clientY;
      last = Math.round(Math.min(max, Math.max(min, size)));
      set(last);
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      try {
        window.localStorage.setItem(key, String(last));
      } catch {
        // Ignore storage errors; the resized dimension remains active.
      }
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };

  // Double-click the resize handle to restore the default size.
  const resetSize = (axis: 'x' | 'y') => {
    (axis === 'x' ? setWidth : setHeight)(null);
    try {
      window.localStorage.removeItem(axis === 'x' ? WIDTH_KEY : HEIGHT_KEY);
    } catch {
      // Ignore storage errors.
    }
  };

  const toggle = () => {
    const next = !open;
    if (controlledOpen === undefined) setInnerOpen(next);
    onOpenChange?.(next);
    writeSidePanelOpen(next);
  };

  const buttonClass =
    'flex items-center justify-center rounded text-[var(--ds-fg)] hover:bg-[var(--ds-surface-2)] transition-colors';

  if (!open) {
    const closedClass = hideDesktopToggle ? c.closedMobileOnly : position === 'left' ? c.closedLeft : c.closedRight;
    return (
      <div
        className={`${closedClass} ${wrapperClassName} flex-none flex items-start px-1 py-1 bg-[var(--ds-surface)] border-[var(--ds-border)]`.trim()}
      >
        <button onClick={toggle} className={`${buttonClass} w-full py-1 gap-2`} title={t('open')} aria-expanded={false}>
          {!hideDesktopToggle && (
            <span className={c.desktop}>
              <Chevron dir={position === 'left' ? 'right' : 'left'} />
            </span>
          )}
          <span className={c.mobile}>
            <Chevron dir="up" />
          </span>
          <span className={`${c.mobile} text-sm`}>{t('open')}</span>
        </button>
      </div>
    );
  }

  return (
    // Keep the resize handles and close button on the outer wrapper so they stay fixed while content scrolls.
    <div
      ref={box}
      className={`${height ? c.sizedHeight : c.height} ${width ? c.sizedWidth : c.width} ${wrapperClassName} flex-none relative`.trim()}
      style={{ '--side-w': width ? `${width}px` : undefined, '--side-h': height ? `${height}px` : undefined } as CSSProperties}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        title={t('resize')}
        onPointerDown={(e) => startResize('x', e)}
        onDoubleClick={() => resetSize('x')}
        className={`${c.handle} absolute ${position === 'left' ? 'right-0 -mr-0.5' : 'left-0 -ml-0.5'} top-0 z-30 h-full w-1.5 cursor-col-resize touch-none hover:bg-blue-500/40 active:bg-blue-500/60`}
      />
      <div
        role="separator"
        aria-orientation="horizontal"
        title={t('resizeHeight')}
        onPointerDown={(e) => startResize('y', e)}
        onDoubleClick={() => resetSize('y')}
        className={`${c.mobile} absolute left-0 right-10 top-0 z-30 h-3 flex justify-center pt-1 cursor-row-resize touch-none hover:bg-blue-500/20 active:bg-blue-500/40`}
      >
        <span className="h-1 w-10 rounded-full bg-[var(--ds-border)]" aria-hidden="true" />
      </div>
      <button
        onClick={toggle}
        className={`${buttonClass} ${hideDesktopToggle ? c.mobile : ''} absolute top-1.5 right-1.5 z-20 w-7 h-7 bg-[var(--ds-surface)] border border-[var(--ds-border)]`}
        title={t('close')}
        aria-expanded={true}
      >
        <span className={c.desktop}>
          <Chevron dir={position === 'left' ? 'left' : 'right'} />
        </span>
        <span className={c.mobile}>
          <Chevron dir="down" />
        </span>
      </button>
      <div className={`h-full w-full ${className}`}>{children}</div>
    </div>
  );
}
