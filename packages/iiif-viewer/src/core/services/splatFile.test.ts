import { describe, expect, it } from 'vitest';
import { isEvenTransform, splatFileName } from './splatFile';

describe('splatFileName', () => {
  it('uses the drawn URL when it has a splat extension', () => {
    expect(splatFileName('https://example.org/a/room.PLY?x=1', 'https://example.org/b.splat')).toBe('room.PLY');
  });
  it('ignores other extensions of a substitute URL', () => {
    expect(splatFileName('https://example.org/get.php?token=abc', 'https://example.org/room.splat')).toBe('room.splat');
    expect(splatFileName('https://example.org/v1.2', 'https://example.org/room.ksplat')).toBe('room.ksplat');
  });
  it('falls back to the drawn name, or a fixed one', () => {
    expect(splatFileName('https://example.org/get.php', 'https://example.org/model')).toBe('get.php');
    expect(splatFileName('https://example.org/')).toBe('model');
  });
});

describe('isEvenTransform', () => {
  const scale = (x: number, y: number, z: number) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 5, 6, 7, 1];
  it('accepts turning, moving and even scaling', () => {
    expect(isEvenTransform(scale(1, 1, 1))).toBe(true);
    expect(isEvenTransform(scale(0.001, 0.001, 0.001))).toBe(true);
    // 180 degrees about x
    expect(isEvenTransform(scale(1, -1, -1))).toBe(true);
    const [c, s] = [2 * Math.cos(0.7), 2 * Math.sin(0.7)];
    expect(isEvenTransform([c, s, 0, 0, -s, c, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1])).toBe(true);
  });
  it('rejects mirroring, stretching and shearing', () => {
    expect(isEvenTransform(scale(1, -1, 1))).toBe(false);
    expect(isEvenTransform(scale(-1, -1, -1))).toBe(false);
    expect(isEvenTransform(scale(2, 1, 1))).toBe(false);
    expect(isEvenTransform([1, 0, 0, 0, 0.5, Math.sqrt(0.75), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])).toBe(false);
  });
});
