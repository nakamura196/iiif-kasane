import { describe, expect, it } from 'vitest';
import { activeCaptionText, videoStageBoxStyle } from './VideoStage';

describe('videoStageBoxStyle', () => {
  it('computes a container-query aspect-ratio box when positive width and height are given', () => {
    expect(videoStageBoxStyle(1920, 1080)).toEqual({
      width: `min(100cqw, calc(100cqh * ${1920 / 1080}))`,
      aspectRatio: '1920 / 1080',
    });
  });

  it('falls back to 100% width and height when dimensions are missing or non-positive', () => {
    expect(videoStageBoxStyle(undefined, undefined)).toEqual({ width: '100%', height: '100%' });
    expect(videoStageBoxStyle(1920, 0)).toEqual({ width: '100%', height: '100%' });
    expect(videoStageBoxStyle(-10, 100)).toEqual({ width: '100%', height: '100%' });
  });
});

describe('activeCaptionText', () => {
  const cues = [
    { start: 0, end: 5, text: 'First line' },
    { start: 3, end: 8, text: 'Overlap line' },
    { start: 10, end: 15, text: 'Later line' },
  ];

  it('returns matching cues at [start, end) joined by newlines', () => {
    expect(activeCaptionText(cues, 0)).toBe('First line');
    expect(activeCaptionText(cues, 4)).toBe('First line\nOverlap line');
    expect(activeCaptionText(cues, 5)).toBe('Overlap line');
    expect(activeCaptionText(cues, 8)).toBe('');
    expect(activeCaptionText(cues, 12)).toBe('Later line');
  });

  it('returns empty string when cues are undefined or empty', () => {
    expect(activeCaptionText(undefined, 2)).toBe('');
    expect(activeCaptionText([], 2)).toBe('');
  });
});
