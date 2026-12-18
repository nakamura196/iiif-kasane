import { describe, expect, it } from 'vitest';
import { annotationPlainText, readCanvasAnnotations, targetOfAnnotation } from './annotations';
import { searchLocalAnnotations, targetOfSearchMatch } from './contentSearch';
import type { CanvasTarget } from './structure';
import { timedTextsOf } from './temporal';

const CANVAS_ID = 'https://example.org/manifest/canvas/1';

// One shared video Canvas fixture covering every common annotation shape:
// time-only + HTML + tags, region-only, time+region + HTML + tag, tagging-only,
// supplementing timed text, painting text, and multi-language Choice + tag.
const VIDEO_CANVAS = {
  id: CANVAS_ID,
  type: 'Canvas',
  width: 1920,
  height: 1080,
  duration: 120,
  items: [
    {
      id: `${CANVAS_ID}/painting-page`,
      type: 'AnnotationPage',
      items: [
        {
          id: `${CANVAS_ID}/anno/painting-text`,
          type: 'Annotation',
          motivation: 'painting',
          body: { type: 'TextualBody', value: 'Title card', format: 'text/plain' },
          target: `${CANVAS_ID}#xywh=10,10,80,40&t=85,95`,
        },
      ],
    },
  ],
  annotations: [
    {
      id: `${CANVAS_ID}/anno-page/1`,
      type: 'AnnotationPage',
      items: [
        {
          id: `${CANVAS_ID}/anno/time-html-tags`,
          type: 'Annotation',
          motivation: 'commenting',
          body: [
            { type: 'TextualBody', value: '<p>Kanda &amp; Jimbocho<br>District &#x3042;</p>', format: 'text/html' },
            { type: 'TextualBody', value: 'location:Kanda', purpose: 'tagging' },
            { type: 'TextualBody', value: 'scene:ruins', purpose: ['tagging'] },
          ],
          target: `${CANVAS_ID}#t=10,25`,
        },
        {
          id: `${CANVAS_ID}/anno/region-only`,
          type: 'Annotation',
          motivation: 'commenting',
          body: { type: 'TextualBody', value: 'Station building', format: 'text/plain' },
          target: `${CANVAS_ID}#xywh=100,50,200,120`,
        },
        {
          id: `${CANVAS_ID}/anno/time-and-region`,
          type: 'Annotation',
          motivation: 'commenting',
          body: [
            { type: 'TextualBody', value: '<b>Tramway</b> &amp; crowd', format: 'text/html' },
            { type: 'TextualBody', value: 'scene:street', purpose: 'tagging' },
          ],
          target: `${CANVAS_ID}#t=30,45&xywh=120,80,300,180`,
        },
        {
          id: `${CANVAS_ID}/anno/tagging-only`,
          type: 'Annotation',
          motivation: 'tagging',
          body: { type: 'TextualBody', value: 'archive_tag' },
          target: `${CANVAS_ID}#t=50,60`,
        },
        {
          id: `${CANVAS_ID}/anno/supplementing-timed`,
          type: 'Annotation',
          motivation: 'supplementing',
          body: { type: 'TextualBody', value: 'Narration line', format: 'text/plain' },
          target: `${CANVAS_ID}#t=70,80`,
        },
        {
          id: `${CANVAS_ID}/anno/choice-multilang`,
          type: 'Annotation',
          motivation: 'commenting',
          body: [
            {
              type: 'Choice',
              items: [
                { type: 'TextualBody', value: 'English title', language: 'en', format: 'text/plain' },
                { type: 'TextualBody', value: '日本語タイトル', language: 'ja', format: 'text/plain' },
              ],
            },
            { type: 'TextualBody', value: 'tag_hidden', purpose: 'tagging' },
          ],
          target: `${CANVAS_ID}#t=96,105&xywh=50,60,100,80`,
        },
      ],
    },
  ],
};

describe('multimedia consistency across annotations, timedTexts, search, and targets', () => {
  const pages = [...VIDEO_CANVAS.items, ...VIDEO_CANVAS.annotations];
  const annotations = readCanvasAnnotations(CANVAS_ID, pages);
  const byId = new Map(annotations.map((a) => [a.id, a]));
  const timed = timedTextsOf(VIDEO_CANVAS);
  const timedById = new Map(timed.map((t) => [t.id, t]));

  const cases: Array<{
    name: string;
    id: string;
    inAnnotations: boolean;
    inTimedTexts: boolean;
    plainText?: string;
    query?: string;
    excludedTagQuery?: string;
    expectedTarget?: CanvasTarget;
  }> = [
    {
      name: 'time-only HTML annotation with tagging bodies',
      id: `${CANVAS_ID}/anno/time-html-tags`,
      inAnnotations: true,
      inTimedTexts: true,
      plainText: 'Kanda & Jimbocho District あ',
      query: 'Jimbocho',
      excludedTagQuery: 'scene:ruins',
      expectedTarget: { canvasId: CANVAS_ID, t: [10, 25] },
    },
    {
      name: 'region-only annotation',
      id: `${CANVAS_ID}/anno/region-only`,
      inAnnotations: true,
      inTimedTexts: false,
      plainText: 'Station building',
      query: 'Station',
      expectedTarget: { canvasId: CANVAS_ID, xywh: [100, 50, 200, 120] },
    },
    {
      name: 'spatio-temporal (time + region) annotation preserves both t and xywh',
      id: `${CANVAS_ID}/anno/time-and-region`,
      inAnnotations: true,
      inTimedTexts: false,
      plainText: 'Tramway & crowd',
      query: 'Tramway',
      excludedTagQuery: 'scene:street',
      expectedTarget: { canvasId: CANVAS_ID, xywh: [120, 80, 300, 180], t: [30, 45] },
    },
    {
      name: 'tagging-only annotation is excluded from text, timedTexts, and search',
      id: `${CANVAS_ID}/anno/tagging-only`,
      inAnnotations: true,
      inTimedTexts: false,
      plainText: '',
      excludedTagQuery: 'archive_tag',
      expectedTarget: { canvasId: CANVAS_ID, t: [50, 60] },
    },
    {
      name: 'whole-canvas supplementing timed annotation appears only in timedTexts',
      id: `${CANVAS_ID}/anno/supplementing-timed`,
      inAnnotations: false,
      inTimedTexts: true,
    },
    {
      name: 'painting text annotation is excluded from timedTexts but keeps t+xywh target',
      id: `${CANVAS_ID}/anno/painting-text`,
      inAnnotations: true,
      inTimedTexts: false,
      plainText: 'Title card',
      query: 'Title card',
      expectedTarget: { canvasId: CANVAS_ID, xywh: [10, 10, 80, 40], t: [85, 95] },
    },
  ];

  it.each(cases)('$name', (c) => {
    const anno = byId.get(c.id);
    expect(Boolean(anno)).toBe(c.inAnnotations);
    expect(timedById.has(c.id)).toBe(c.inTimedTexts);

    if (anno && c.plainText !== undefined) {
      expect(annotationPlainText(anno)).toBe(c.plainText);
    }

    if (anno && c.expectedTarget) {
      expect(targetOfAnnotation(CANVAS_ID, anno)).toEqual(c.expectedTarget);
    }

    if (c.query && c.expectedTarget) {
      const hits = searchLocalAnnotations([{ canvasId: CANVAS_ID, annotations }], c.query);
      expect(hits).toHaveLength(1);
      expect(targetOfSearchMatch(hits[0])).toEqual(c.expectedTarget);
    }

    if (c.excludedTagQuery) {
      const hits = searchLocalAnnotations([{ canvasId: CANVAS_ID, annotations }], c.excludedTagQuery);
      expect(hits).toHaveLength(0);
    }
  });

  it('timedTextsOf decodes HTML entities and excludes both string and array tagging purposes', () => {
    const entry = timedById.get(`${CANVAS_ID}/anno/time-html-tags`);
    expect(entry?.text).toBe('Kanda & Jimbocho\nDistrict あ');
    expect(entry?.text).not.toContain('location:Kanda');
    expect(entry?.text).not.toContain('scene:ruins');
  });

  it('annotationPlainText respects locale for Choice bodies and excludes tags for overlays', () => {
    const anno = byId.get(`${CANVAS_ID}/anno/choice-multilang`)!;
    expect(annotationPlainText(anno, { locale: 'ja', separator: ' / ' })).toBe('日本語タイトル');
    expect(annotationPlainText(anno, { locale: 'en', separator: ' / ' })).toBe('English title');
    expect(annotationPlainText(anno)).not.toContain('tag_hidden');
  });
});
