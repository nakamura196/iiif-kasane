// Internal URL and media-type helpers shared by 3D model format detectors.
// Framework-free: must not import three.js. Not part of the public core barrel.

export const SPLAT_EXTENSIONS = ['.ply', '.spz', '.splat', '.ksplat', '.sog'] as const;

export function mediaTypeOf(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const raw = (body as { format?: unknown }).format;
  if (typeof raw !== 'string') return null;
  const mediaType = raw.split(';', 1)[0].trim().toLowerCase();
  return mediaType || null;
}

export function pathnameOf(url: string): string {
  try {
    return new URL(url, 'https://example.invalid').pathname;
  } catch {
    return url.split(/[?#]/, 1)[0];
  }
}

export function hasSplatExtension(lowerPathname: string): boolean {
  return SPLAT_EXTENSIONS.some((ext) => lowerPathname.endsWith(ext));
}
