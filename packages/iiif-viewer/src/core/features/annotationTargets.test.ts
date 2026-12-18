// Annotations whose `target` is a list (issue #408): one entry per annotation, with every place it points at.
import { describe, expect, it } from 'vitest';
import { buildAnnotationGraph, opensDetail } from './annotationGraph';
import { searchLocalAnnotations } from './contentSearch/local';
import { groupByRegion } from '../regions';
import { stepOfSelection, storyOf } from './story';
import { isAnnotationAt, marksOfAnnotation, readCanvasAnnotations } from './annotations';

const P1 = 'https://example.org/canvas/p1';
const P2 = 'https://example.org/canvas/p2';
const P3 = 'https://example.org/canvas/p3';
const IDS = new Set([P1, P2, P3]);
const SIZE = { width: 1000, height: 800 };

const note = (target: unknown, more: object = {}) => ({
  id: 'https://example.org/anno/1',
  type: 'Annotation',
  motivation: 'commenting',
  body: { type: 'TextualBody', value: 'the same hand' },
  target,
  ...more,
});
const read = (canvasId: string, target: unknown, more: object = {}, ids: ReadonlySet<string> | undefined = IDS) =>
  readCanvasAnnotations(canvasId, [{ type: 'AnnotationPage', items: [note(target, more)] }], SIZE, ids);
const rect = (x: number, y: number, w: number, h: number) => ({ type: 'rect', x, y, w, h });

describe('an annotation with targets on two Canvases', () => {
  const target = [`${P1}#xywh=10,20,30,40`, `${P2}#xywh=50,60,70,80`];

  it('has its own place on each of them and names the other', () => {
    const [a] = read(P1, target);
    expect(a.region).toEqual(rect(10, 20, 30, 40));
    expect(a.moreTargets).toBeUndefined();
    expect(a.otherTargets).toEqual([{ canvasId: P2, region: rect(50, 60, 70, 80) }]);
    const [b] = read(P2, target);
    expect(b.region).toEqual(rect(50, 60, 70, 80));
    expect(b.otherTargets).toEqual([{ canvasId: P1, region: rect(10, 20, 30, 40) }]);
  });

  it('is not shown on a third Canvas', () => {
    expect(read(P3, target)).toEqual([]);
  });

  it('names only the Canvases of the manifest', () => {
    const [a] = read(P1, [P1, 'https://elsewhere.example/canvas/9', P2]);
    expect(a.otherTargets?.map((o) => o.canvasId)).toEqual([P2]);
    // the unknown one is not taken to be this Canvas when another target names it
    expect(a.moreTargets).toBeUndefined();
  });

  it('stays on the page that holds it when its first target names an outdated Canvas', () => {
    const [a] = read(P1, ['https://old.example/p1#xywh=1,2,3,4', P2]);
    expect(a.region).toEqual(rect(1, 2, 3, 4));
    expect(a.otherTargets?.map((o) => o.canvasId)).toEqual([P2]);
  });

  it('puts only the first of several unknown Canvases on this one', () => {
    const [a] = read(P1, ['https://x.example/a#xywh=1,2,3,4', 'https://x.example/b#xywh=5,6,7,8']);
    expect(a.region).toEqual(rect(1, 2, 3, 4));
    expect(a.moreTargets).toBeUndefined();
    expect(a.otherTargets).toBeUndefined();
  });

  it('does not measure a region in percent of the other Canvas by the size of this one', () => {
    const [a] = read(P1, [`${P1}#xywh=percent:10,10,10,10`, `${P2}#xywh=percent:10,10,10,10`]);
    expect(a.region).toEqual(rect(100, 80, 100, 80));
    expect(a.otherTargets).toEqual([{ canvasId: P2, region: { type: 'canvas' } }]);
  });
});

describe('an annotation with several targets on one Canvas', () => {
  it('is one entry with several marks that share its id', () => {
    const list = read(P1, [`${P1}#xywh=10,20,30,40`, `${P1}#xywh=50,60,70,80`]);
    expect(list).toHaveLength(1);
    const marks = marksOfAnnotation(list[0]);
    expect(marks.map((m) => m.region)).toEqual([rect(10, 20, 30, 40), rect(50, 60, 70, 80)]);
    expect(new Set(marks.map((m) => m.id)).size).toBe(1);
    expect(marks.every((m) => m.moreTargets === undefined)).toBe(true);
  });

  it('keeps the region id and the class of each target', () => {
    const specific = (n: number) => ({
      id: `https://example.org/region/${n}`,
      type: 'SpecificResource',
      source: P1,
      styleClass: `c${n}`,
      selector: { type: 'FragmentSelector', value: `xywh=${n},0,10,10` },
    });
    const marks = marksOfAnnotation(read(P1, [specific(1), specific(2), `${P1}#xywh=9,9,9,9`])[0]);
    expect(marks.map((m) => m.regionId)).toEqual(['https://example.org/region/1', 'https://example.org/region/2', undefined]);
    expect(marks.map((m) => m.targetClasses)).toEqual([['c1'], ['c2'], undefined]);
  });

  it('counts the same place written twice once', () => {
    expect(read(P1, [`${P1}#xywh=1,2,3,4`, `${P1}#xywh=1,2,3,4`])[0].moreTargets).toBeUndefined();
  });

  it('is shown at the time of any of its targets', () => {
    const [a] = read(P1, [`${P1}#t=1,2`, `${P1}#t=5,6`]);
    expect([0, 1.5, 3, 5.5, 7].map((s) => isAnnotationAt(a, s))).toEqual([false, true, false, true, false]);
    expect(marksOfAnnotation(a).map((m) => m.time)).toEqual([{ start: 1, end: 2 }, { start: 5, end: 6 }]);
  });

  it('leaves out the whole Canvas, but not the lines, of supplementing text', () => {
    const [a] = read(P1, [P1, `${P1}#xywh=1,2,3,4`], { motivation: 'supplementing' });
    expect(a.region).toEqual(rect(1, 2, 3, 4));
    expect(a.moreTargets).toBeUndefined();
  });
});

it('an annotation with one target is as before, in a list or not', () => {
  const [a] = read(P1, `${P1}#xywh=1,2,3,4`);
  expect(read(P1, [`${P1}#xywh=1,2,3,4`])).toEqual([a]);
  expect('moreTargets' in a || 'otherTargets' in a).toBe(false);
  expect(marksOfAnnotation(a)[0]).toBe(a);
});

it('a text search finds it on each of its Canvases, as separate hits', () => {
  const target = [`${P1}#xywh=1,2,3,4`, `${P2}#xywh=5,6,7,8`];
  const hits = searchLocalAnnotations(
    [P1, P2].map((canvasId) => ({ canvasId, annotations: read(canvasId, target) })),
    'hand',
  );
  expect(hits.map((h) => h.canvasId)).toEqual([P1, P2]);
  expect(new Set(hits.map((h) => h.id)).size).toBe(2);
});

describe('a shared region that is not the first target', () => {
  const a = { id: 'a', regionId: 'r1', moreTargets: [{ regionId: 'r2' }] };
  const b = { id: 'b', regionId: 'r2' };
  const ids = (list: { id: string; regionId?: string; moreTargets?: { regionId?: string }[] }[]) =>
    groupByRegion(list).map((g) => g.annotations.map((x) => x.id));

  it('is grouped in the list, as it is on the image', () => {
    expect(ids([a, b, { id: 'c' }])).toEqual([['a', 'b'], ['c']]);
    // two groups met before are joined, in the order of the list
    expect(ids([b, { id: 'c' }, { id: 'd', regionId: 'r1' }, a])).toEqual([['b', 'd', 'a'], ['c']]);
  });

  it('is in the diagram, and opens the detail view', () => {
    const graph = buildAnnotationGraph([a, b], undefined, 'en');
    expect(graph.adjacency.get('r:r2')).toHaveLength(2);
    expect(opensDetail({ id: 'x', moreTargets: [{ regionId: 'r2' }] })).toBe(true);
  });
});

describe('a story with an annotation on two Canvases', () => {
  const step = (id: string, target: unknown) => ({ ...note(target), id });
  const both = step('both', [`${P1}#xywh=1,2,3,4`, `${P2}#xywh=5,6,7,8`]);
  const canvas = (id: string, items: unknown[]) => ({
    id,
    type: 'Canvas',
    width: 1000,
    height: 800,
    items: [],
    annotations: [{ id: `${id}/a`, type: 'AnnotationPage', items }],
  });
  const story = storyOf({
    id: 'https://example.org/m',
    type: 'Manifest',
    items: [canvas(P1, [both, step('b', `${P1}#xywh=9,9,9,9`)]), canvas(P2, [step('c', `${P2}#xywh=9,9,9,9`), both])],
  } as never)!;

  it('has a step on each, and choosing it does not jump back to the first', () => {
    expect(story.steps.map((s) => s.id)).toEqual(['both', 'b', 'c', 'both']);
    expect(stepOfSelection(story, 'both', 3, P2)).toBe(3);
    expect(stepOfSelection(story, 'both', 3, P1)).toBe(3); // the page is still turning
    expect(stepOfSelection(story, 'both', 2, P2)).toBe(3); // its mark was pressed on page 2
    expect(stepOfSelection(story, 'both', 1, P1)).toBe(0);
    expect(stepOfSelection(story, 'none', 1, P1)).toBe(-1);
  });
});
