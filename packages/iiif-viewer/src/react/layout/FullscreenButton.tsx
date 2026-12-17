'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { useTranslations } from '../env';

const subscribeNoop = () => () => {};
export const isFullscreenSupported = () =>
  typeof document !== 'undefined' &&
  Boolean(document.fullscreenEnabled) &&
  typeof Element !== 'undefined' &&
  typeof Element.prototype.requestFullscreen === 'function';
const getServerSupported = () => false;

/**
 * Toggles browser Fullscreen API on the enclosing `.iiif-viewer` container of `anchor`
 * (falling back to `anchor` itself or `document.documentElement`).
 */
export function toggleElementFullscreen(anchor: Element | null): void {
  if (!isFullscreenSupported() || !anchor) return;
  const target = anchor.closest('.iiif-viewer') ?? anchor.parentElement ?? document.documentElement;
  const fsEl = document.fullscreenElement;
  if (fsEl && (fsEl === target || fsEl.contains(target))) {
    void document.exitFullscreen?.().catch(() => {});
  } else if (typeof target.requestFullscreen === 'function') {
    void target.requestFullscreen().catch(() => {});
  }
}

function FullscreenIcon({ active }: { active: boolean }) {
  return (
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
      {active ? (
        <>
          <path d="M8 3v3a2 2 0 0 1-2 2H3" />
          <path d="M21 8h-3a2 2 0 0 1-2-2V3" />
          <path d="M3 16h3a2 2 0 0 1 2 2v3" />
          <path d="M16 21v-3a2 2 0 0 1 2-2h3" />
        </>
      ) : (
        <>
          <path d="M8 3H5a2 2 0 0 0-2 2v3" />
          <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
          <path d="M3 16v3a2 2 0 0 0 2 2h3" />
          <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
        </>
      )}
    </svg>
  );
}

/**
 * Toggles browser Fullscreen API on the enclosing `.iiif-viewer` container (falling back to the nearest ancestor).
 * Hidden automatically when Fullscreen API is unavailable or disabled (e.g. restricted iframes or SSR).
 */
export default function FullscreenButton({
  className = '',
  targetRef,
}: {
  className?: string;
  targetRef?: RefObject<HTMLElement | null>;
}) {
  const t = useTranslations('ImageTools');
  const buttonRef = useRef<HTMLButtonElement>(null);
  const supported = useSyncExternalStore(subscribeNoop, isFullscreenSupported, getServerSupported);
  const [active, setActive] = useState(false);

  const resolveTarget = useCallback((): Element | null => {
    const btn = buttonRef.current;
    if (!btn) return null;
    return btn.closest('.iiif-viewer') ?? targetRef?.current ?? btn.parentElement ?? document.documentElement;
  }, [targetRef]);

  useEffect(() => {
    if (!supported) return;
    const sync = () => {
      const target = resolveTarget();
      const fsEl = document.fullscreenElement;
      setActive(Boolean(fsEl && target && (fsEl === target || fsEl.contains(target))));
    };
    sync();
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, [supported, resolveTarget]);

  const toggle = useCallback(() => {
    toggleElementFullscreen(targetRef?.current ?? buttonRef.current);
  }, [targetRef]);

  if (!supported) return null;

  const label = active ? t('exitFullscreen') : t('enterFullscreen');

  return (
    <button
      ref={buttonRef}
      type="button"
      data-testid="viewer-fullscreen-button"
      onClick={toggle}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={`inline-flex items-center justify-center w-7 h-7 rounded border border-[var(--ds-border)] bg-[var(--ds-surface)] text-[var(--ds-fg)] hover:bg-[var(--ds-surface-2)] transition-colors ${className}`.trim()}
    >
      <FullscreenIcon active={active} />
    </button>
  );
}
