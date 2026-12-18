'use client';

import { useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { parseVtt, vimeoEmbedUrl, vimeoPageUrl, type VttCue } from '../../core';
import { useTranslations } from '../env';
import type { CaptionTrack } from './MediaView';

// Plays a Vimeo video in Vimeo's embedded player without copying the video file.
// Exposes the same mediaRef proxy and onTimeUpdate callback as <video> and YouTubeView,
// so transcripts, timed annotations, and spatial overlays (VideoAnnotations) stay in sync.

export interface VimeoPlayerLike {
  ready(): Promise<void>;
  on(event: string, cb: (data?: { seconds?: number; name?: string }) => void): void;
  off?(event: string, cb?: (data?: { seconds?: number; name?: string }) => void): void;
  setCurrentTime(seconds: number): Promise<number>;
  play(): Promise<void>;
  pause(): Promise<void>;
  destroy(): Promise<void>;
}

export interface VimeoNamespace {
  Player: new (el: HTMLIFrameElement) => VimeoPlayerLike;
}

type VimeoWindow = Window & {
  Vimeo?: VimeoNamespace;
};

const vimeoWindow = (): VimeoWindow => window as VimeoWindow;

let apiPromise: Promise<VimeoNamespace> | null = null;

/** Load Vimeo's official Player SDK once and share the promise across instances. */
const loadApi = (): Promise<VimeoNamespace> => {
  const w = vimeoWindow();
  if (w.Vimeo?.Player) return Promise.resolve(w.Vimeo);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise<VimeoNamespace>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://player.vimeo.com/api/player.js';
    s.async = true;
    s.onload = () => {
      if (w.Vimeo?.Player) resolve(w.Vimeo);
      else {
        apiPromise = null;
        reject(new Error('Vimeo Player API'));
      }
    };
    s.onerror = () => {
      apiPromise = null;
      reject(new Error('Vimeo Player API'));
    };
    document.head.appendChild(s);
  });
  return apiPromise;
};

const vimeoReason = (f: 'api' | string) => {
  if (f === 'api') return 'vimeoErrorBlocked';
  if (/Privacy|Password/i.test(f)) return 'vimeoErrorEmbed';
  if (/NotFound|404/i.test(f)) return 'vimeoErrorGone';
  return 'vimeoErrorOther';
};

interface Props {
  videoId: string;
  hash?: string;
  /** Initial playback position in seconds. */
  start?: number;
  width?: number;
  height?: number;
  tracks?: CaptionTrack[];
  mediaRef: MutableRefObject<HTMLMediaElement | null>;
  onTimeUpdate?: (seconds: number) => void;
  /** Spatial annotation overlay placed in a box matching the video's aspect ratio. */
  overlay: ReactNode | null;
}

export default function VimeoView({
  videoId,
  hash,
  start = 0,
  width,
  height,
  tracks = [],
  mediaRef,
  onTimeUpdate,
  overlay,
}: Props) {
  const t = useTranslations('Viewer');
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [failed, setFailed] = useState<'api' | string | null>(null);
  const [time, setTime] = useState(start);
  const onTime = useRef(onTimeUpdate);
  useEffect(() => {
    onTime.current = onTimeUpdate;
  }, [onTimeUpdate]);

  const embedUrl = useMemo(() => vimeoEmbedUrl(videoId, hash), [videoId, hash]);

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    let player: VimeoPlayerLike | null = null;
    let ready = false;
    let cancelled = false;
    let now = start;
    let playing = false;
    let pending: number | null = start > 0 ? start : null;

    setFailed(null);
    setTime(start);

    const report = (v: number) => {
      now = v;
      setTime(v);
      onTime.current?.(v);
    };

    const proxy = {
      get currentTime() {
        return now;
      },
      set currentTime(v: number) {
        now = v;
        report(v);
        if (ready && player) {
          player.setCurrentTime(v).catch(() => {});
        } else {
          pending = v;
        }
      },
      get paused() {
        return !playing;
      },
      play() {
        return player ? player.play().catch(() => {}) : Promise.resolve();
      },
      pause() {
        player?.pause().catch(() => {});
      },
    };
    mediaRef.current = proxy as unknown as HTMLMediaElement;

    loadApi()
      .then((Vimeo) => {
        if (cancelled) return;
        const p = new Vimeo.Player(iframe);
        player = p;
        p.on('play', () => {
          playing = true;
        });
        p.on('pause', () => {
          playing = false;
        });
        p.on('ended', () => {
          playing = false;
        });
        p.on('timeupdate', (d) => {
          if (typeof d?.seconds === 'number') report(d.seconds);
        });
        p.on('seeked', (d) => {
          if (typeof d?.seconds === 'number') report(d.seconds);
        });
        p.on('error', (d) => {
          if (!cancelled) setFailed(d?.name ?? 'Error');
        });
        p.ready()
          .then(() => {
            if (cancelled) return;
            ready = true;
            if (pending !== null) {
              const target = pending;
              pending = null;
              p.setCurrentTime(target).catch(() => {});
            }
          })
          .catch((e: unknown) => {
            if (cancelled) return;
            const name = e instanceof Error ? e.name : String(e ?? 'Error');
            setFailed(name || 'Error');
          });
      })
      .catch(() => {
        if (!cancelled) setFailed('api');
      });

    return () => {
      cancelled = true;
      player?.destroy().catch(() => {});
      if (mediaRef.current === (proxy as unknown as HTMLMediaElement)) mediaRef.current = null;
    };
  }, [embedUrl, start, mediaRef]);

  // Captions overlay (Vimeo iframe cannot accept manifest WebVTT tracks directly)
  const [chosen, setChosen] = useState(0);
  const [cues, setCues] = useState<Record<string, VttCue[]>>({});
  const track = chosen >= 0 ? tracks[chosen] : undefined;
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

  const line = useMemo(() => {
    const list = track ? cues[track.url] : undefined;
    if (!list) return '';
    return list
      .filter((c) => c.start <= time && time < c.end)
      .map((c) => c.text)
      .join('\n');
  }, [track, cues, time]);

  if (failed !== null) {
    const watch = vimeoPageUrl(videoId, hash, start);
    return (
      <div className="w-full h-full flex items-center justify-center p-6 bg-[var(--ds-surface-2)]" role="alert">
        <div className="max-w-md text-center text-sm text-[var(--ds-fg)] space-y-3">
          <p className="font-semibold">{t('vimeoError')}</p>
          <p className="text-[var(--ds-fg-muted)]">{t(vimeoReason(failed))}</p>
          <a
            href={watch}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block px-3 py-1.5 rounded-lg border border-[var(--ds-border)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-2)]"
          >
            {t('vimeoOpen')}
          </a>
        </div>
      </div>
    );
  }

  const boxStyle =
    width && height
      ? { width: `min(100cqw, calc(100cqh * ${width / height}))`, aspectRatio: `${width} / ${height}` }
      : { width: '100%', height: '100%' };

  return (
    <div className="w-full h-full flex flex-col bg-black">
      {tracks.length > 0 && (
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
        <div className="relative" style={boxStyle}>
          <iframe
            key={embedUrl}
            ref={iframeRef}
            src={embedUrl}
            title="Vimeo video player"
            className="w-full h-full border-0"
            allow="autoplay; fullscreen; picture-in-picture"
            allowFullScreen
          />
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
