import { describe, expect, it } from 'vitest';
import type { ManifestV4 } from '../types/iiif';
import { geoAnnotations, geoFeaturesNamedBy, parseManifestV4 } from './manifestParser';

// One broken entry in a manifest must not take the rest of the manifest down with it.
const C = 'https://example.org/canvas/1';
const S = 'https://example.org/scene/1';

const georefManifest = (features: unknown[]) =>
  ({
    id: 'https://example.org/manifest',
    type: 'Manifest',
    items: [{
      id: C,
      type: 'Canvas',
      width: 100,
      height: 100,
      items: [],
      annotations: [{
        type: 'AnnotationPage',
        items: [{ id: `${C}/geo`, type: 'Annotation', motivation: 'georeferencing', target: C, body: { type: 'FeatureCollection', features } }],
      }],
    }],
  }) as unknown as ManifestV4;

const place = {
  '@id': 'https://example.org/place/1',
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [139.7, 35.6] },
  properties: { title: 'Edo', resourceCoords: [10, 20] },
};

describe('georeferencing features that cannot be placed', () => {
  it.each([
    ['null', null],
    ['null properties (valid GeoJSON)', { ...place, properties: null }],
    ['no resourceCoords', { ...place, properties: { title: 'x' } }],
    ['resourceCoords that are not numbers', { ...place, properties: { title: 'x', resourceCoords: ['a', 1] } }],
    ['null geometry (valid GeoJSON)', { ...place, geometry: null }],
    ['coordinates that are not numbers', { ...place, geometry: { type: 'Point', coordinates: [null, 35] } }],
  ])('skips %s and keeps the others', (_name, broken) => {
    const { geoFeatures, annotations } = parseManifestV4(georefManifest([broken, place]), null, 'en');
    const listed = geoAnnotations(geoFeatures, annotations);
    expect(listed.map((a) => a.title)).toEqual(['Edo']);
    expect(geoFeaturesNamedBy(geoFeatures, listed)).toEqual([place]);
  });
});

it('keeps a place whose elevation is null', () => {
  const p = { ...place, geometry: { type: 'Point', coordinates: [139.7, 35.6, null] } };
  expect(parseManifestV4(georefManifest([p]), null, 'en').geoFeatures).toEqual([p]);
});

// The map draws points only, so a line or an area is placed at the centre of its extent.
it.each([
  ['LineString', { type: 'LineString', coordinates: [[139, 35], [140, 36]] }],
  ['Polygon', { type: 'Polygon', coordinates: [[[139, 35], [140, 35], [140, 36], [139, 35]]] }],
  ['GeometryCollection', { type: 'GeometryCollection', geometries: [{ type: 'Point', coordinates: [139, 35] }, { type: 'Point', coordinates: [140, 36] }] }],
])('keeps a place whose geometry is a %s', (_name, geometry) => {
  const { geoFeatures, geoCanvasId } = parseManifestV4(georefManifest([{ ...place, geometry }]), null, 'en');
  expect(geoCanvasId).toBe(C);
  expect(geoFeatures).toEqual([{ ...place, geometry: { type: 'Point', coordinates: [139.5, 35.5] } }]);
});

it('skips a line without any usable position', () => {
  const broken = { ...place, geometry: { type: 'LineString', coordinates: [[null, 35], []] } };
  expect(parseManifestV4(georefManifest([broken, place]), null, 'en').geoFeatures).toEqual([place]);
});

const sceneManifest = (selectors: unknown[]) =>
  ({
    id: 'https://example.org/manifest',
    type: 'Manifest',
    items: [{
      id: S,
      type: 'Scene',
      items: [],
      annotations: [{
        type: 'AnnotationPage',
        items: selectors.map((selector, i) => ({
          id: `${S}/note/${i}`,
          type: 'Annotation',
          motivation: ['commenting'],
          body: { type: 'TextualBody', value: `note ${i}` },
          target: { type: 'SpecificResource', source: [{ id: S, type: 'Scene' }], selector: [selector] },
        })),
      }],
    }],
  }) as unknown as ManifestV4;

describe('3D notes with broken coordinates', () => {
  it('skips a point that is not numeric and keeps the others', () => {
    const { annotations } = parseManifestV4(
      sceneManifest([{ type: 'PointSelector', x: 'bad', y: 0, z: 0 }, { type: 'PointSelector', x: 1, y: 2, z: 3 }]),
      null,
      'en',
    );
    expect(annotations.map((a) => a.position)).toEqual([{ x: 1, y: 2, z: 3 }]);
  });

  it('reads a missing coordinate as 0, as for Cameras', () => {
    const { annotations } = parseManifestV4(sceneManifest([{ type: 'PointSelector', x: 1, y: 2 }]), null, 'en');
    expect(annotations[0].position).toEqual({ x: 1, y: 2, z: 0 });
    expect(annotations[0].data?.target?.selector?.value).toEqual([1, 2, 0]);
  });

  it('does not take a point in time (only `instant`) for a place at the origin', () => {
    const instant = { type: 'PointSelector', instant: 5 };
    const manifest = sceneManifest([instant, { type: 'PointSelector', x: 1, y: 2, z: 3 }]);
    expect(parseManifestV4(manifest, null, 'en').annotations.map((a) => a.position)).toEqual([{ x: 1, y: 2, z: 3 }]);

    const both = sceneManifest([null]);
    const note = (both.items[0] as unknown as { annotations: { items: { target: { selector: unknown[] } }[] }[] }).annotations[0].items[0];
    note.target.selector = [instant, { type: 'PointSelector', x: 1, y: 2, z: 3 }];
    expect(parseManifestV4(both, null, 'en').annotations.map((a) => a.position)).toEqual([{ x: 1, y: 2, z: 3 }]);
  });

  it('ignores a normal that is not numeric', () => {
    const { annotations } = parseManifestV4(
      sceneManifest([{ type: 'PointSelector', x: 1, y: 2, z: 3, normal: ['a', 0, 1] }]),
      null,
      'en',
    );
    expect(JSON.stringify(annotations[0])).not.toContain('"a"');
  });
});
