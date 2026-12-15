// A Vimeo page given as the body of a Video painting annotation.
// IIIF has no Vimeo profile; manifests put the Vimeo page or player URL in the body `id`.
// Such a body is played in Vimeo's embedded player (the video is not copied).

export interface VimeoRef {
  id: string;
  /** Privacy hash for unlisted Vimeo videos, when present in the URL. */
  hash?: string;
}

const DIGITS = /^\d+$/;
const HASH = /^[0-9a-f]+$/i;

/**
 * Extract the Vimeo video id (and optional unlisted hash) from a Vimeo URL, or null when the URL is not a Vimeo video.
 *
 * Accepted forms:
 * - https://vimeo.com/1217635997
 * - https://vimeo.com/1217635997/abcdef1234
 * - https://vimeo.com/channels/staffpicks/1217635997
 * - https://player.vimeo.com/video/1217635997?h=abcdef1234
 */
export const vimeoRefOf = (url: string): VimeoRef | null => {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split('/').filter(Boolean);
  if (host === 'player.vimeo.com') {
    if (parts[0] !== 'video' || !DIGITS.test(parts[1] ?? '')) return null;
    const h = u.searchParams.get('h');
    return h && HASH.test(h) ? { id: parts[1], hash: h } : { id: parts[1] };
  }
  if (host !== 'vimeo.com' && host !== 'www.vimeo.com') return null;
  const i = parts.findIndex((p) => DIGITS.test(p));
  if (i < 0) return null;
  const next = parts[i + 1];
  return next && HASH.test(next) ? { id: parts[i], hash: next } : { id: parts[i] };
};

/** Parse a time value (`90`, `1m30s`, `1h2m3s`) into seconds; 0 when invalid. */
const parseSeconds = (raw: string): number => {
  if (/^\d+$/.test(raw)) return Number(raw);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(raw);
  if (!m || (!m[1] && !m[2] && !m[3])) return 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
};

/** Where the URL asks the video to start (`#t=1m30s`, `#t=90`, `?t=90`), in seconds; 0 when absent. */
export const vimeoStartOf = (url: string): number => {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return 0;
  }
  const hashMatch = /^#t=([0-9hms]+)$/i.exec(u.hash);
  if (hashMatch) return parseSeconds(hashMatch[1]);
  const q = u.searchParams.get('t') ?? u.searchParams.get('start');
  return q ? parseSeconds(q) : 0;
};

/** Canonical Vimeo watch page URL. */
export const vimeoPageUrl = (id: string, hash?: string, start = 0): string => {
  const base = hash ? `https://vimeo.com/${id}/${hash}` : `https://vimeo.com/${id}`;
  return start > 0 ? `${base}#t=${Math.floor(start)}s` : base;
};

/**
 * Vimeo embedded player URL.
 * Title, byline and portrait are hidden so they do not cover spatial annotations at the top-left.
 * `dnt=1` disables Vimeo viewer tracking cookies.
 */
export const vimeoEmbedUrl = (id: string, hash?: string): string => {
  const q = new URLSearchParams({ title: '0', byline: '0', portrait: '0', dnt: '1' });
  if (hash) q.set('h', hash);
  return `https://player.vimeo.com/video/${id}?${q}`;
};
