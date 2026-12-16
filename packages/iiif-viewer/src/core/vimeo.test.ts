import { describe, expect, it } from 'vitest';
import { containersOf } from './services/containers';
import { vimeoEmbedUrl, vimeoPageUrl, vimeoRefOf, vimeoStartOf } from './vimeo';
import type { ManifestV4 } from './types/iiif';

describe('vimeoRefOf', () => {
  it('reads standard, unlisted, channel and player URLs', () => {
    expect(vimeoRefOf('https://vimeo.com/1217635997')).toEqual({ id: '1217635997' });
    expect(vimeoRefOf('https://www.vimeo.com/1217635997')).toEqual({ id: '1217635997' });
    expect(vimeoRefOf('https://vimeo.com/1217635997/abcdef1234')).toEqual({
      id: '1217635997',
      hash: 'abcdef1234',
    });
    expect(vimeoRefOf('https://vimeo.com/channels/staffpicks/1217635997')).toEqual({ id: '1217635997' });
    expect(vimeoRefOf('https://player.vimeo.com/video/1217635997')).toEqual({ id: '1217635997' });
    expect(vimeoRefOf('https://player.vimeo.com/video/1217635997?h=abcdef1234')).toEqual({
      id: '1217635997',
      hash: 'abcdef1234',
    });
  });

  it('rejects non-Vimeo, non-video and malformed URLs', () => {
    expect(vimeoRefOf('https://example.org/video.mp4')).toBeNull();
    expect(vimeoRefOf('https://www.youtube.com/watch?v=MT885UdXin4')).toBeNull();
    expect(vimeoRefOf('https://vimeo.com/channels/staffpicks')).toBeNull();
    expect(vimeoRefOf('https://player.vimeo.com/1217635997')).toBeNull();
    expect(vimeoRefOf('ftp://vimeo.com/1217635997')).toBeNull();
    expect(vimeoRefOf('not a url')).toBeNull();
  });

  it('ignores non-hex trailing segments on vimeo.com', () => {
    expect(vimeoRefOf('https://vimeo.com/1217635997/settings')).toEqual({ id: '1217635997' });
  });
});

describe('vimeoStartOf', () => {
  it('reads hash and query start times', () => {
    expect(vimeoStartOf('https://vimeo.com/1217635997#t=90s')).toBe(90);
    expect(vimeoStartOf('https://vimeo.com/1217635997#t=1m30s')).toBe(90);
    expect(vimeoStartOf('https://vimeo.com/1217635997#t=1h2m3s')).toBe(3723);
    expect(vimeoStartOf('https://vimeo.com/1217635997?t=45')).toBe(45);
    expect(vimeoStartOf('https://player.vimeo.com/video/1217635997?start=12')).toBe(12);
    expect(vimeoStartOf('https://vimeo.com/1217635997')).toBe(0);
    expect(vimeoStartOf('not a url')).toBe(0);
  });
});

describe('vimeoPageUrl and vimeoEmbedUrl', () => {
  it('builds canonical watch and embed URLs', () => {
    expect(vimeoPageUrl('1217635997')).toBe('https://vimeo.com/1217635997');
    expect(vimeoPageUrl('1217635997', 'abc123', 65.8)).toBe('https://vimeo.com/1217635997/abc123#t=65s');
    expect(vimeoEmbedUrl('1217635997')).toBe(
      'https://player.vimeo.com/video/1217635997?title=0&byline=0&portrait=0&dnt=1',
    );
    expect(vimeoEmbedUrl('1217635997', 'abc123')).toBe(
      'https://player.vimeo.com/video/1217635997?title=0&byline=0&portrait=0&dnt=1&h=abc123',
    );
  });
});

describe('Vimeo manifest parsing', () => {
  it('reads a Vimeo painting body (format text/html) as a Video option with canvas dimensions', () => {
    const manifest: ManifestV4 = {
      '@context': 'http://iiif.io/api/presentation/3/context.json',
      id: 'https://example.org/manifest.json',
      type: 'Manifest',
      label: { ja: ['1846-00 久茂地小学校 運動会'] },
      items: [
        {
          id: 'https://example.org/canvas/1',
          type: 'Canvas',
          width: 854,
          height: 480,
          duration: 206,
          items: [
            {
              id: 'https://example.org/page/1',
              type: 'AnnotationPage',
              items: [
                {
                  id: 'https://example.org/anno/1',
                  type: 'Annotation',
                  motivation: 'painting',
                  target: 'https://example.org/canvas/1',
                  body: {
                    id: 'https://vimeo.com/1217635997',
                    type: 'Video',
                    format: 'text/html',
                    width: 854,
                    height: 480,
                    duration: 206,
                  },
                },
              ],
            },
          ],
        },
      ],
    };
    const [canvas] = containersOf(manifest);
    expect(canvas?.kind).toBe('Canvas');
    expect(canvas?.width).toBe(854);
    expect(canvas?.height).toBe(480);
    const opt = canvas?.painting[0]?.options[0];
    expect(opt?.kind).toBe('Video');
    expect(opt?.url).toBe('https://vimeo.com/1217635997');
    expect(opt ? vimeoRefOf(opt.url) : null).toEqual({ id: '1217635997' });
  });
});
