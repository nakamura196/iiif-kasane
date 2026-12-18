'use client';

import { useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { vimeoEmbedUrl, vimeoPageUrl } from '../../core';
import { useTranslations } from '../env';
import type { CaptionTrack } from './MediaView';
import VideoStage, { VideoErrorCard } from './VideoStage';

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

  if (failed !== null) {
    const watch = vimeoPageUrl(videoId, hash, start);
    return (
      <VideoErrorCard
        title={t('vimeoError')}
        reason={t(vimeoReason(failed))}
        href={watch}
        linkLabel={t('vimeoOpen')}
      />
    );
  }

  return (
    <VideoStage width={width} height={height} overlay={overlay} externalCaptions={{ tracks, time }}>
      <iframe
        key={embedUrl}
        ref={iframeRef}
        src={embedUrl}
        title="Vimeo video player"
        className="w-full h-full border-0"
        allow="autoplay; fullscreen; picture-in-picture"
        allowFullScreen
      />
    </VideoStage>
  );
}
