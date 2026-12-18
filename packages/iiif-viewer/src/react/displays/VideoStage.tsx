'use client';

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { parseVtt, type VttCue } from '../../core';
import { useTranslations } from '../env';
import type { CaptionTrack } from './MediaView';

/**
 * Box dimensions matching the video's aspect ratio inside a `container-type: size` stage,
 * so spatial overlays positioned as Canvas percentages align with the picture rather than letterboxing.
 */
export const videoStageBoxStyle = (width?: number, height?: number): CSSProperties =>
  width && height && width > 0 && height > 0
    ? { width: `min(100cqw, calc(100cqh * ${width / height}))`, aspectRatio: `${width} / ${height}` }
    : { width: '100%', height: '100%' };

/** Active WebVTT cue text at `time` seconds, joined by newlines. */
export const activeCaptionText = (cues: readonly VttCue[] | undefined, time: number): string => {
  if (!cues || cues.length === 0) return '';
  return cues
    .filter((c) => c.start <= time && time < c.end)
    .map((c) => c.text)
    .join('\n');
};

export interface ExternalCaptionsProps {
  tracks: CaptionTrack[];
  /** Current playback position in seconds. */
  time: number;
  /** Called when an external caption track becomes active (true) or turned off (false). */
  onTrackActiveChange?: (active: boolean) => void;
}

interface VideoStageProps {
  width?: number;
  height?: number;
  /** Spatial annotation overlay placed in a box matching the video's aspect ratio. */
  overlay: ReactNode | null;
  /**
   * Optional WebVTT caption selector and overlay for embedded players (YouTube, Vimeo, etc.)
   * that cannot accept manifest `<track>` elements directly.
   */
  externalCaptions?: ExternalCaptionsProps;
  children: ReactNode;
}

/**
 * Shared stage for video players (HTML5 `<video>`, YouTube, Vimeo).
 * Provides the aspect-ratio box for spatial annotation overlays and, for embedded players,
 * the caption track selector bar and WebVTT cue overlay.
 */
export default function VideoStage({ width, height, overlay, externalCaptions, children }: VideoStageProps) {
  const t = useTranslations('Viewer');
  const tracks = externalCaptions?.tracks;
  const time = externalCaptions?.time ?? 0;
  const onTrackActiveChange = externalCaptions?.onTrackActiveChange;

  const [chosen, setChosen] = useState(0);
  const [cues, setCues] = useState<Record<string, VttCue[]>>({});
  const track = tracks && chosen >= 0 ? tracks[chosen] : undefined;

  useEffect(() => {
    onTrackActiveChange?.(!!track);
  }, [track, onTrackActiveChange]);

  useEffect(() => {
    if (!track || cues[track.url]) return;
    let alive = true;
    fetch(track.url)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((text) => alive && setCues((c) => ({ ...c, [track.url]: parseVtt(text) })))
      .catch(() => alive && setCues((c) => ({ ...c, [track.url]: [] })));
    return () => {
      alive = false;
    };
  }, [track, cues]);

  const line = useMemo(
    () => activeCaptionText(track ? cues[track.url] : undefined, time),
    [track, cues, time],
  );

  return (
    <div className="w-full h-full flex flex-col bg-black">
      {tracks && tracks.length > 0 && (
        <div className="shrink-0 flex justify-end px-2 py-1 text-xs text-white">
          <label className="flex items-center gap-1">
            <span>{t('youTubeCaptions')}</span>
            <select
              className="rounded bg-black text-white border border-white/30 px-1"
              value={chosen}
              onChange={(e) => setChosen(Number(e.target.value))}
            >
              {tracks.map((tr, i) => (
                <option key={tr.url} value={i}>
                  {tr.label}
                </option>
              ))}
              <option value={-1}>{t('youTubeCaptionsOff')}</option>
            </select>
          </label>
        </div>
      )}
      <div
        className="relative flex-1 min-h-0 flex items-center justify-center"
        style={{ containerType: 'size' }}
      >
        <div className="relative" style={videoStageBoxStyle(width, height)}>
          {children}
          {overlay}
        </div>
        {line && (
          <div className="pointer-events-none absolute inset-x-0 bottom-24 flex justify-center px-4">
            <div
              className="max-w-[90%] whitespace-pre-line rounded bg-black/75 px-3 py-1 text-center text-white"
              style={{ fontSize: 'clamp(13px, 2.4cqw, 22px)' }}
            >
              {line}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Shared error fallback card for embedded video players (YouTube, Vimeo, etc.). */
export function VideoErrorCard({
  title,
  reason,
  href,
  linkLabel,
}: {
  title: string;
  reason: string;
  href: string;
  linkLabel: string;
}) {
  return (
    <div className="w-full h-full flex items-center justify-center p-6 bg-[var(--ds-surface-2)]" role="alert">
      <div className="max-w-md text-center text-sm text-[var(--ds-fg)] space-y-3">
        <p className="font-semibold">{title}</p>
        <p className="text-[var(--ds-fg-muted)]">{reason}</p>
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-block px-3 py-1.5 rounded-lg border border-[var(--ds-border)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-2)]"
        >
          {linkLabel}
        </a>
      </div>
    </div>
  );
}
