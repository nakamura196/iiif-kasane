import { describe, expect, it } from 'vitest';
import { POINT_ATTRIBUTES } from 'potree-core';
import {
  POTREE_ATTRIBUTE_BYTES,
  checkPotreeCloud,
  checkPotreeNodeFile,
  heightColour,
  isPotreeModel,
  isPotreeUrlAmong,
  potreeFileUrl,
  shownLevelAt,
} from './potree';

const CLOUD = 'https://example.org/capitol/cloud.js';

describe('isPotreeModel', () => {
  it('goes by the file name', () => {
    expect(isPotreeModel({ format: 'application/json' }, CLOUD)).toBe(true);
    expect(isPotreeModel({}, `${CLOUD}?sig=a#x`)).toBe(true);
    expect(isPotreeModel({}, 'https://example.org/soundcloud.js')).toBe(false);
    expect(isPotreeModel({}, 'https://example.org/a.glb')).toBe(false);
  });
  it('lets a format of another kind win', () => {
    expect(isPotreeModel({ format: 'model/gltf-binary' }, CLOUD)).toBe(false);
    expect(isPotreeModel({ format: 'application/3dtiles+json' }, CLOUD)).toBe(false);
  });
});

describe('isPotreeUrlAmong', () => {
  it('follows the URL being drawn', () => {
    const options = [{ url: 'https://example.org/a.glb', body: {} }, { url: CLOUD, body: {} }];
    expect(isPotreeUrlAmong(CLOUD, options)).toBe(true);
    expect(isPotreeUrlAmong('https://example.org/a.glb', options)).toBe(false);
    expect(isPotreeUrlAmong(`${CLOUD}?sig=1`, options)).toBe(true);
  });
});

describe('potreeFileUrl', () => {
  it('resolves next to cloud.js and keeps the signature', () => {
    expect(potreeFileUrl('data/r/r.hrc', `${CLOUD}?sig=a~b`)).toBe('https://example.org/capitol/data/r/r.hrc?sig=a~b');
  });
  it('does not send the signature to another host', () => {
    expect(potreeFileUrl('https://cdn.example/r.bin', `${CLOUD}?sig=a`)).toBe('https://cdn.example/r.bin');
  });
});

describe('checkPotreeCloud', () => {
  const cloud = { octreeDir: 'data', boundingBox: {}, pointAttributes: ['POSITION_CARTESIAN', 'COLOR_PACKED'] };
  it('gives the bytes per point', () => expect(checkPotreeCloud(cloud)).toBe(16));
  it('knows the attributes of the loader', () => {
    expect(POTREE_ATTRIBUTE_BYTES).toEqual(
      Object.fromEntries(Object.entries(POINT_ATTRIBUTES).map(([name, a]) => [name, a.byteSize])),
    );
  });
  it('refuses what would be drawn as noise', () => {
    expect(() => checkPotreeCloud({ ...cloud, pointAttributes: ['POSITION_CARTESIAN', 'GPS'] })).toThrow(/GPS/);
    expect(() => checkPotreeCloud({ ...cloud, pointAttributes: [{ name: 'COLOR_PACKED' }] })).toThrow(/Unknown/);
    expect(() => checkPotreeCloud({ ...cloud, pointAttributes: 'LAZ' })).toThrow(/LAZ/);
    expect(() => checkPotreeCloud({})).toThrow(/Not a Potree/);
  });
});

describe('checkPotreeNodeFile', () => {
  it('accepts whole files', () => {
    expect(() => checkPotreeNodeFile('/r/r.hrc', null, 15, 16)).not.toThrow();
    expect(() => checkPotreeNodeFile('/r/r.bin', 'application/octet-stream', 160, 16)).not.toThrow();
  });
  it('refuses pages and cut files', () => {
    expect(() => checkPotreeNodeFile('/r/r.bin', 'text/html; charset=utf-8', 160, 16)).toThrow(/r\.bin/);
    expect(() => checkPotreeNodeFile('/r/r.bin', null, 161, 16)).toThrow();
    expect(() => checkPotreeNodeFile('/r/r.hrc', null, 12, 16)).toThrow();
    expect(() => checkPotreeNodeFile('/r/r.hrc', null, 0, 16)).toThrow();
  });
});

describe('shownLevelAt', () => {
  const shown = new Set(['r', 'r0', 'r04', 'r042']);
  it('goes down only where finer nodes are shown', () => {
    // r04 is the upper x half of the lower corner; r042 its upper y half.
    expect(shownLevelAt('r', 8, [2.5, 1.5, 0.5], shown)).toBe(3);
    expect(shownLevelAt('r', 8, [3, 0.5, 0.5], shown)).toBe(2);
    expect(shownLevelAt('r', 8, [7, 7, 7], shown)).toBe(0);
  });
  it('starts at the node of the point', () => expect(shownLevelAt('r0', 4, [3, 0.5, 0.5], shown)).toBe(2));
});

describe('heightColour', () => {
  it('runs from dark to light and stays inside', () => {
    expect(heightColour(0)).toEqual([68, 1, 84]);
    expect(heightColour(1)).toEqual([253, 231, 37]);
    expect(heightColour(5)).toEqual([253, 231, 37]);
    expect(heightColour(NaN)).toEqual([68, 1, 84]);
  });
});
