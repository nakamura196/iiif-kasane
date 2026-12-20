import { describe, expect, it } from 'vitest';
import {
  inheritRootQuery,
  isTilesetModel,
  isTilesetUrlAmong,
  tilesetIsYUp,
  tilesetUpAxis,
  type Bounds3,
} from './tiles3d';

// Apply the renderer's glTF Y-up -> Z-up rotation (+90 deg about X: (x, y, z) -> (x, -z, y)) to an AABB.
function rotatePlus90X(b: Bounds3): Bounds3 {
  return {
    min: [b.min[0], -b.max[2], b.min[1]],
    max: [b.max[0], -b.min[2], b.max[1]],
  };
}

function boxFromCenterHalf(
  center: readonly [number, number, number],
  half: readonly [number, number, number],
): Bounds3 {
  return {
    min: [center[0] - half[0], center[1] - half[1], center[2] - half[2]],
    max: [center[0] + half[0], center[1] + half[1], center[2] + half[2]],
  };
}

describe('isTilesetModel', () => {
  it('detects application/3dtiles+json format regardless of case, parameters, or URL', () => {
    expect(
      isTilesetModel(
        { id: 'https://example.org/model', type: 'Model', format: 'application/3dtiles+json' },
        'https://example.org/model',
      ),
    ).toBe(true);
    expect(
      isTilesetModel(
        { format: 'Application/3DTiles+JSON; version=1.1; charset=utf-8' },
        'https://example.org/scene.glb',
      ),
    ).toBe(true);
  });

  it('lets explicit model/* formats override a /tileset.json URL', () => {
    expect(
      isTilesetModel(
        { type: 'Model', format: 'model/gltf-binary' },
        'https://example.org/foo/tileset.json',
      ),
    ).toBe(false);
    expect(
      isTilesetModel(
        { type: 'Model', format: 'MODEL/GLTF+JSON; charset=utf-8' },
        'https://example.org/foo/tileset.json',
      ),
    ).toBe(false);
  });

  it('falls back to /tileset.json URL path when no 3D Tiles or model/* format is present', () => {
    expect(isTilesetModel(undefined, 'https://example.org/rotunde/tileset.json')).toBe(true);
    expect(isTilesetModel({}, 'https://example.org/rotunde/TILESET.JSON?token=1#top')).toBe(true);
    expect(
      isTilesetModel({ format: 'application/json' }, 'https://example.org/rotunde/tileset.json'),
    ).toBe(true);
    expect(isTilesetModel(undefined, '/assets/tileset.json')).toBe(true);
  });

  it('rejects URLs whose path does not end in /tileset.json', () => {
    expect(isTilesetModel(undefined, 'https://example.org/rotunde/model.glb')).toBe(false);
    expect(isTilesetModel(undefined, 'https://example.org/rotunde/my-tileset.json')).toBe(false);
    expect(isTilesetModel(undefined, 'https://example.org/rotunde/tileset.json/extra')).toBe(false);
    expect(isTilesetModel(undefined, 'https://example.org/rotunde/model.glb?ref=/tileset.json')).toBe(false);
    expect(isTilesetModel(undefined, 'https://example.org/rotunde/model.glb#/tileset.json')).toBe(false);
    expect(isTilesetModel(undefined, '')).toBe(false);
  });
});

describe('tilesetIsYUp', () => {
  // Real rotunde root tile numbers: bounding box exported in Y-up, same as un-rotated glTF content.
  const rotundeTileYUp = boxFromCenterHalf([-0.008, 3.498, 0.036], [5.987, 3.481, 5.987]);
  const rotundeGltfUnrotated: Bounds3 = {
    min: [-5.99, 0.02, -5.95],
    max: [5.98, 6.98, 6.02],
  };
  // Content bounds after TilesRenderer applies its +90 deg X (Y-up -> Z-up) rotation.
  const rotundeContentRotated = rotatePlus90X(rotundeGltfUnrotated);

  it('returns true for a Y-up tileset (rotunde root tile)', () => {
    expect(tilesetIsYUp(rotundeContentRotated, rotundeTileYUp)).toBe(true);
  });

  it('returns false for a spec-conformant Z-up tileset', () => {
    const rotundeTileZUp = rotatePlus90X(rotundeTileYUp);
    expect(tilesetIsYUp(rotundeContentRotated, rotundeTileZUp)).toBe(false);
  });

  it('returns false for a symmetric cube centered at the origin', () => {
    const cube: Bounds3 = { min: [-5, -5, -5], max: [5, 5, 5] };
    expect(tilesetIsYUp(cube, cube)).toBe(false);
  });

  it('respects the 5% tile-diagonal tolerance', () => {
    // Box size 20 x 10 x 20 -> diagonal = 30 -> 5% tolerance = 1.5.
    const tile: Bounds3 = { min: [-10, 0, -10], max: [10, 10, 10] };
    const withinTol = rotatePlus90X({ min: [-11, 0, -10], max: [10, 11, 10] });
    const outsideTol = rotatePlus90X({ min: [-12, 0, -10], max: [10, 10, 10] });
    expect(tilesetIsYUp(withinTol, tile)).toBe(true);
    expect(tilesetIsYUp(outsideTol, tile)).toBe(false);
  });

  it('returns false when neither rotated nor unrotated content fits', () => {
    const tile: Bounds3 = { min: [0, 0, 0], max: [2, 2, 2] };
    const farAway: Bounds3 = { min: [100, 100, 100], max: [102, 102, 102] };
    expect(tilesetIsYUp(farAway, tile)).toBe(false);
  });

  it('returns false for non-finite or inverted bounds', () => {
    const valid: Bounds3 = { min: [0, 0, 0], max: [1, 2, 1] };
    expect(tilesetIsYUp({ min: [NaN, 0, 0], max: [1, 1, 1] }, valid)).toBe(false);
    expect(tilesetIsYUp(valid, { min: [0, 0, 0], max: [Infinity, 1, 1] })).toBe(false);
    expect(tilesetIsYUp({ min: [-Infinity, 0, 0], max: [1, 1, 1] }, valid)).toBe(false);
    expect(tilesetIsYUp({ min: [5, 0, 0], max: [1, 1, 1] }, valid)).toBe(false);
  });
});

describe('isTilesetUrlAmong', () => {
  const tilesetBody = { type: 'Model', format: 'application/3dtiles+json' };
  const glbBody = { type: 'Model', format: 'model/gltf-binary' };
  const gltfJsonBody = { type: 'Model', format: 'model/gltf+json' };
  const options = [
    { url: 'https://example.org/scan/model', body: tilesetBody },
    { url: 'https://example.org/scan/light.glb', body: glbBody },
    { url: 'https://example.org/scan/scene.json', body: gltfJsonBody },
  ];

  it('uses the matching option body when the URL matches exactly', () => {
    expect(isTilesetUrlAmong('https://example.org/scan/model', options, glbBody)).toBe(true);
    expect(isTilesetUrlAmong('https://example.org/scan/light.glb', options, tilesetBody)).toBe(false);
    expect(isTilesetUrlAmong('https://example.org/scan/scene.json', options, tilesetBody)).toBe(false);
  });

  it('detects a substitute .glb or .gltf of a tileset body as non-tileset', () => {
    expect(
      isTilesetUrlAmong('https://example.org/auth/substitute.glb?token=1#mesh', options, tilesetBody),
    ).toBe(false);
    expect(
      isTilesetUrlAmong('https://example.org/auth/substitute.GLTF?token=1', options, tilesetBody),
    ).toBe(false);
  });

  it('detects a signed tileset.json URL ignoring query, hash, and case', () => {
    expect(
      isTilesetUrlAmong('https://example.org/scan/tileset.json?token=abc#root', options, glbBody),
    ).toBe(true);
    expect(
      isTilesetUrlAmong('https://example.org/scan/TILESET.JSON?sig=xyz', options),
    ).toBe(true);
  });

  it('falls back to fallbackBody for extensionless URLs', () => {
    expect(
      isTilesetUrlAmong('https://example.org/signed/asset-1?token=abc', options, tilesetBody),
    ).toBe(true);
    expect(
      isTilesetUrlAmong('https://example.org/signed/asset-1?token=abc', options, glbBody),
    ).toBe(false);
    expect(
      isTilesetUrlAmong('https://example.org/signed/asset-1?token=abc', options),
    ).toBe(false);
  });

  it('works with no options', () => {
    expect(isTilesetUrlAmong('https://example.org/model.glb', [])).toBe(false);
    expect(isTilesetUrlAmong('https://example.org/tileset.json?token=1', [])).toBe(true);
    expect(isTilesetUrlAmong('https://example.org/asset', [], tilesetBody)).toBe(true);
    expect(isTilesetUrlAmong('https://example.org/asset', [])).toBe(false);
  });
});

describe('tilesetUpAxis', () => {
  const rotundeTileYUp = boxFromCenterHalf([-0.008, 3.498, 0.036], [5.987, 3.481, 5.987]);
  const rotundeContentRotated = rotatePlus90X({
    min: [-5.99, 0.02, -5.95],
    max: [5.98, 6.98, 6.02],
  });

  it('returns y for a Y-up tileset and z for a Z-up tileset', () => {
    expect(tilesetUpAxis(rotundeContentRotated, rotundeTileYUp)).toBe('y');
    expect(tilesetUpAxis(rotundeContentRotated, rotatePlus90X(rotundeTileYUp))).toBe('z');
  });

  it('returns null for a cube centered at the origin', () => {
    const cube: Bounds3 = { min: [-5, -5, -5], max: [5, 5, 5] };
    expect(tilesetUpAxis(cube, cube)).toBeNull();
  });

  it('returns null when neither orientation fits or bounds are non-finite', () => {
    const tile: Bounds3 = { min: [0, 0, 0], max: [2, 2, 2] };
    const farAway: Bounds3 = { min: [100, 100, 100], max: [102, 102, 102] };
    expect(tilesetUpAxis(farAway, tile)).toBeNull();
    expect(tilesetUpAxis({ min: [NaN, 0, 0], max: [1, 1, 1] }, tile)).toBeNull();
  });
});

describe('inheritRootQuery', () => {
  const signedRoot = 'https://cdn.example.org/scan/tileset.json?token=abc&exp=123';

  it('copies root query parameters onto same-origin tile and sub-tileset URLs', () => {
    expect(inheritRootQuery('https://cdn.example.org/scan/0/tile.glb', signedRoot)).toBe(
      'https://cdn.example.org/scan/0/tile.glb?token=abc&exp=123',
    );
    expect(inheritRootQuery('https://cdn.example.org/scan/sub/tileset.json', signedRoot)).toBe(
      'https://cdn.example.org/scan/sub/tileset.json?token=abc&exp=123',
    );
  });

  it('never sends root query parameters to another origin', () => {
    expect(inheritRootQuery('https://other.example.org/scan/tile.glb', signedRoot)).toBe(
      'https://other.example.org/scan/tile.glb',
    );
    expect(inheritRootQuery('http://cdn.example.org/scan/tile.glb', signedRoot)).toBe(
      'http://cdn.example.org/scan/tile.glb',
    );
    expect(inheritRootQuery('https://cdn.example.org:8443/scan/tile.glb', signedRoot)).toBe(
      'https://cdn.example.org:8443/scan/tile.glb',
    );
  });

  it('copies parameters exactly as written, without encoding them again', () => {
    expect(
      inheritRootQuery(
        'https://cdn.example.org/scan/tile.glb?a=x~y',
        'https://cdn.example.org/scan/tileset.json?Signature=ab~c-d_e&Key=a%2Fb+c&flag',
      ),
    ).toBe('https://cdn.example.org/scan/tile.glb?a=x~y&Signature=ab~c-d_e&Key=a%2Fb+c&flag');
  });

  it('keeps existing tile parameters and only adds missing ones', () => {
    expect(
      inheritRootQuery('https://cdn.example.org/scan/tile.glb?token=own&v=2', signedRoot),
    ).toBe('https://cdn.example.org/scan/tile.glb?token=own&v=2&exp=123');
  });

  it('returns the tile URL unchanged when the root URL has no query', () => {
    const plainRoot = 'https://cdn.example.org/scan/tileset.json';
    expect(inheritRootQuery('https://cdn.example.org/scan/tile.glb', plainRoot)).toBe(
      'https://cdn.example.org/scan/tile.glb',
    );
  });

  it('returns relative or invalid URLs unchanged', () => {
    expect(inheritRootQuery('0/tile.glb', signedRoot)).toBe('0/tile.glb');
    expect(inheritRootQuery('/scan/tile.glb', signedRoot)).toBe('/scan/tile.glb');
    expect(inheritRootQuery('https://cdn.example.org/scan/tile.glb', '/scan/tileset.json?token=abc')).toBe(
      'https://cdn.example.org/scan/tile.glb',
    );
    expect(inheritRootQuery('not a url', signedRoot)).toBe('not a url');
    expect(inheritRootQuery('https://cdn.example.org/scan/tile.glb', 'not a url')).toBe(
      'https://cdn.example.org/scan/tile.glb',
    );
  });
});
