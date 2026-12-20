import { describe, expect, it } from 'vitest';
import { isSplatModel, isSplatPlyHeader, isSplatUrlAmong, robustBounds } from './splats';

describe('isSplatModel', () => {
  it('detects splat media types regardless of case, parameters, or URL', () => {
    expect(
      isSplatModel({ type: 'Model', format: 'model/ply' }, 'https://example.org/asset'),
    ).toBe(true);
    expect(
      isSplatModel({ format: 'Application/PLY; charset=binary' }, 'https://example.org/scene.glb'),
    ).toBe(true);
    expect(
      isSplatModel({ format: 'MODEL/VND.GAUSSIAN-SPLAT; version=1' }, 'https://example.org/model'),
    ).toBe(true);
    expect(
      isSplatModel({ format: 'model/spz' }, 'https://example.org/scan'),
    ).toBe(true);
  });

  it('lets other explicit model/* and 3D Tiles formats override a splat URL extension', () => {
    expect(
      isSplatModel({ type: 'Model', format: 'model/gltf-binary' }, 'https://example.org/foo.ply'),
    ).toBe(false);
    expect(
      isSplatModel({ type: 'Model', format: 'MODEL/GLTF+JSON; charset=utf-8' }, 'https://example.org/foo.spz'),
    ).toBe(false);
    expect(
      isSplatModel({ type: 'Model', format: 'model/obj' }, 'https://example.org/foo.splat'),
    ).toBe(false);
    expect(
      isSplatModel({ type: 'Model', format: 'application/3dtiles+json' }, 'https://example.org/foo.ksplat'),
    ).toBe(false);
  });

  it('falls back to .ply, .spz, .splat, .ksplat, and .sog URL paths ignoring query, hash, and case', () => {
    expect(isSplatModel(undefined, 'https://example.org/scan/scene.ply')).toBe(true);
    expect(isSplatModel({}, 'https://example.org/scan/SCENE.SPZ?token=1#main')).toBe(true);
    expect(isSplatModel({ format: 'application/octet-stream' }, 'https://example.org/scan/room.splat')).toBe(true);
    expect(isSplatModel(undefined, '/assets/garden.KSPLAT?sig=abc')).toBe(true);
    expect(isSplatModel(undefined, 'https://example.org/scan/object.Sog#v2')).toBe(true);
  });

  it('rejects non-splat URLs and query/hash false matches', () => {
    expect(isSplatModel(undefined, 'https://example.org/scan/model.glb')).toBe(false);
    expect(isSplatModel(undefined, 'https://example.org/scan/tileset.json')).toBe(false);
    expect(isSplatModel(undefined, 'https://example.org/scan/model.glb?ref=scene.ply')).toBe(false);
    expect(isSplatModel(undefined, 'https://example.org/scan/model.glb#scene.spz')).toBe(false);
    expect(isSplatModel(undefined, 'https://example.org/scan/scene.ply/extra')).toBe(false);
    expect(isSplatModel(undefined, '')).toBe(false);
  });
});

describe('isSplatUrlAmong', () => {
  const splatBody = { type: 'Model', format: 'model/spz' };
  const glbBody = { type: 'Model', format: 'model/gltf-binary' };
  const tilesetBody = { type: 'Model', format: 'application/3dtiles+json' };
  const options = [
    { url: 'https://example.org/scan/splat-asset', body: splatBody },
    { url: 'https://example.org/scan/light.glb', body: glbBody },
    { url: 'https://example.org/scan/misnamed.ply', body: glbBody },
  ];

  it('uses the matching option body when the URL matches exactly', () => {
    expect(isSplatUrlAmong('https://example.org/scan/splat-asset', options, glbBody)).toBe(true);
    expect(isSplatUrlAmong('https://example.org/scan/light.glb', options, splatBody)).toBe(false);
    expect(isSplatUrlAmong('https://example.org/scan/misnamed.ply', options, splatBody)).toBe(false);
  });

  it('detects substitute .glb, .gltf, and .json URLs as non-splat even with a splat fallbackBody', () => {
    expect(
      isSplatUrlAmong('https://example.org/auth/substitute.glb?token=1#mesh', options, splatBody),
    ).toBe(false);
    expect(
      isSplatUrlAmong('https://example.org/auth/substitute.GLTF?token=1', options, splatBody),
    ).toBe(false);
    expect(
      isSplatUrlAmong('https://example.org/auth/tileset.JSON?token=1', options, splatBody),
    ).toBe(false);
  });

  it('detects signed splat URLs by extension ignoring query, hash, and case', () => {
    expect(
      isSplatUrlAmong('https://example.org/signed/room.spz?token=abc#v1', options, glbBody),
    ).toBe(true);
    expect(
      isSplatUrlAmong('https://example.org/signed/ROOM.KSPLAT?sig=xyz', options, tilesetBody),
    ).toBe(true);
    expect(
      isSplatUrlAmong('https://example.org/signed/model.SOG', []),
    ).toBe(true);
  });

  it('falls back to fallbackBody for extensionless signed URLs', () => {
    expect(
      isSplatUrlAmong('https://example.org/signed/asset-1?token=abc', options, splatBody),
    ).toBe(true);
    expect(
      isSplatUrlAmong('https://example.org/signed/asset-1?token=abc', options, glbBody),
    ).toBe(false);
    expect(
      isSplatUrlAmong('https://example.org/signed/asset-1?token=abc', options),
    ).toBe(false);
  });
});

describe('isSplatPlyHeader', () => {
  it('accepts standard 3DGS PLY headers with f_dc_0', () => {
    const header = [
      'ply',
      'format binary_little_endian 1.0',
      'element vertex 42000',
      'property float x',
      'property float y',
      'property float z',
      'property float f_dc_0',
      'property float f_dc_1',
      'property float f_dc_2',
      'property float opacity',
      'property float scale_0',
      'property float scale_1',
      'property float scale_2',
      'property float rot_0',
      'property float rot_1',
      'property float rot_2',
      'property float rot_3',
      'end_header',
    ].join('\n');
    expect(isSplatPlyHeader(header)).toBe(true);
    expect(isSplatPlyHeader(`\uFEFF${header.replace(/\n/g, '\r\n')}`)).toBe(true);
  });

  it('accepts compressed 3DGS PLY headers with packed_position', () => {
    const compressed = [
      'ply',
      'format binary_little_endian 1.0',
      'comment Generated by SuperSplat',
      'element chunk 12',
      'property float min_x',
      'element vertex 3072',
      'property uint packed_position',
      'property uint packed_rotation',
      'property uint packed_scale',
      'property uint packed_color',
      'end_header',
    ].join('\n');
    expect(isSplatPlyHeader(compressed)).toBe(true);
  });

  it('rejects plain mesh and point-cloud PLY headers', () => {
    const meshPly = [
      'ply',
      'format binary_little_endian 1.0',
      'element vertex 8',
      'property float x',
      'property float y',
      'property float z',
      'property uchar red',
      'property uchar green',
      'property uchar blue',
      'element face 12',
      'property list uchar int vertex_indices',
      'end_header',
    ].join('\n');
    expect(isSplatPlyHeader(meshPly)).toBe(false);
  });

  it('ignores comment lines, text after end_header, and non-PLY inputs', () => {
    const commentMention = [
      'ply',
      'format ascii 1.0',
      'comment not actually f_dc_0 or property float f_dc_0',
      'element vertex 1',
      'property float x',
      'property float y',
      'property float z',
      'end_header',
      'property float f_dc_0',
    ].join('\n');
    expect(isSplatPlyHeader(commentMention)).toBe(false);
    expect(isSplatPlyHeader('not a ply\nproperty float f_dc_0\nend_header')).toBe(false);
    expect(isSplatPlyHeader('')).toBe(false);
  });
});

describe('robustBounds', () => {
  it('returns null for empty, incomplete, or all-non-finite inputs', () => {
    expect(robustBounds([])).toBeNull();
    expect(robustBounds([1, 2])).toBeNull();
    expect(robustBounds([NaN, 0, 0, 0, Infinity, 0, 0, 0, -Infinity])).toBeNull();
  });

  it('works for a single point', () => {
    expect(robustBounds([2, -3, 5])).toEqual({
      min: [2, -3, 5],
      max: [2, -3, 5],
    });
  });

  it('works for flat data without producing NaN or inverted bounds', () => {
    const flat: number[] = [];
    for (let i = 0; i <= 100; i++) {
      flat.push(i, 4, 200 - i * 2);
    }
    const b = robustBounds(flat);
    expect(b).not.toBeNull();
    expect(b!.min[1]).toBe(4);
    expect(b!.max[1]).toBe(4);
    // 1st..99th percentile on X is [1, 99] (extent 98), padded beyond [0, 100].
    expect(b!.min[0]).toBeLessThan(0);
    expect(b!.max[0]).toBeGreaterThan(100);
    expect(b!.min[2]).toBeLessThan(0);
    expect(b!.max[2]).toBeGreaterThan(200);
  });

  it('ignores stray outlier splats and non-finite triples', () => {
    const pts: number[] = [];
    for (let i = 0; i < 500; i++) {
      const t = (i / 499) * 2 - 1; // [-1, 1]
      pts.push(t, t * 2, -t);
    }
    // Add <1% extreme outliers on both tails and non-finite triples.
    pts.push(1e6, -1e6, 5e5);
    pts.push(-1e6, 1e6, -5e5);
    pts.push(NaN, 9999, 9999);
    pts.push(8888, Infinity, 8888);

    const b = robustBounds(new Float32Array(pts));
    expect(b).not.toBeNull();
    expect(b!.min[0]).toBeGreaterThan(-1.2);
    expect(b!.max[0]).toBeLessThan(1.2);
    expect(b!.min[1]).toBeGreaterThan(-2.4);
    expect(b!.max[1]).toBeLessThan(2.4);
    expect(b!.min[2]).toBeGreaterThan(-1.2);
    expect(b!.max[2]).toBeLessThan(1.2);
  });
});
