import { expect, test, type Page } from '@playwright/test';

// An annotation with several targets (issue #408): a box at each place, and a link on its card to the page of the
// other target. The manifest and the image are served by this test.

const BASE = 'https://example.org/multi-target';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNoAAAAggCBd81ytgAAAABJRU5ErkJggg==',
  'base64',
);
const canvas = (n: number) => `${BASE}/canvas/p${n}`;

const both = {
  id: `${BASE}/annotation/both`,
  type: 'Annotation',
  motivation: 'commenting',
  body: { type: 'TextualBody', value: 'The same seal', format: 'text/plain' },
  target: [`${canvas(1)}#xywh=100,100,200,100`, `${canvas(2)}#xywh=600,500,200,100`],
};
const twice = {
  id: `${BASE}/annotation/twice`,
  type: 'Annotation',
  motivation: 'commenting',
  body: { type: 'TextualBody', value: 'Two corrections', format: 'text/plain' },
  target: [`${canvas(1)}#xywh=100,400,200,100`, `${canvas(1)}#xywh=600,400,200,100`],
};
const alone = {
  id: `${BASE}/annotation/alone`,
  type: 'Annotation',
  motivation: 'commenting',
  body: { type: 'TextualBody', value: 'Only here', format: 'text/plain' },
  target: `${canvas(2)}#xywh=100,100,200,100`,
};

const page = (n: number, items: unknown[]) => ({
  id: canvas(n),
  type: 'Canvas',
  label: { none: [`Page ${n}`] },
  width: 1000,
  height: 800,
  items: [
    {
      id: `${canvas(n)}/page`,
      type: 'AnnotationPage',
      items: [
        {
          id: `${canvas(n)}/image`,
          type: 'Annotation',
          motivation: 'painting',
          body: { id: `${BASE}/p${n}.png`, type: 'Image', format: 'image/png', width: 1000, height: 800 },
          target: canvas(n),
        },
      ],
    },
  ],
  annotations: [{ id: `${canvas(n)}/annotations`, type: 'AnnotationPage', items }],
});

const manifest = {
  '@context': 'http://iiif.io/api/presentation/3/context.json',
  id: `${BASE}/manifest`,
  type: 'Manifest',
  label: { none: ['several targets'] },
  items: [page(1, [both, twice]), page(2, [alone, both])],
};

const open = async (p: Page) => {
  await p.route(`${BASE}/**`, (route) =>
    route.request().url().endsWith('.png')
      ? route.fulfill({ body: PNG, contentType: 'image/png' })
      : route.fulfill({ json: manifest, headers: { 'access-control-allow-origin': '*' } }),
  );
  await p.goto(`/en/viewer/?iiif-content=${encodeURIComponent(`${BASE}/manifest`)}&tab=canvasAnnotations`);
  await expect(p.locator('[data-annotation-list]').getByText('The same seal')).toBeVisible();
};
const cardOf = (p: Page, a: { id: string }) => p.locator(`[data-annotation-list] [data-annotation-id="${a.id}"]`);
const marksOf = (p: Page, a: { id: string }) => p.locator(`[data-overlay="annotations"] [data-annotation-id="${a.id}"]`);

test('the link on the card goes to the page of the other target with the annotation still chosen', async ({ page: p }) => {
  await open(p);
  await expect(marksOf(p, both)).toHaveCount(1);

  // choosing the card does not turn the page
  await cardOf(p, both).getByText('The same seal').click();
  await expect(cardOf(p, both)).toHaveAttribute('aria-current', 'true');
  await expect(cardOf(p, twice)).toBeVisible();

  const before = (await marksOf(p, both).boundingBox())!;
  await cardOf(p, both).getByRole('button', { name: 'Page 2' }).click();
  await expect(cardOf(p, alone)).toBeVisible();
  await expect(cardOf(p, twice)).toHaveCount(0);
  await expect(cardOf(p, both)).toHaveAttribute('aria-current', 'true');
  // the image comes closer to the box on page 2 (both boxes are the same size on their pages)
  await expect.poll(async () => (await marksOf(p, both).boundingBox())?.width ?? 0).toBeGreaterThan(before.width * 1.2);

  // and back, by the link to page 1
  await cardOf(p, both).getByRole('button', { name: 'Page 1' }).click();
  await expect(cardOf(p, twice)).toBeVisible();
  await expect(cardOf(p, both)).toHaveAttribute('aria-current', 'true');
});

test('turning the page by hand still clears the selection', async ({ page: p }) => {
  await open(p);
  await cardOf(p, both).getByText('The same seal').click();
  await expect(cardOf(p, both)).toHaveAttribute('aria-current', 'true');
  await p.getByRole('button', { name: 'Next', exact: true }).first().click();
  await expect(cardOf(p, alone)).toBeVisible();
  await expect(cardOf(p, both)).not.toHaveAttribute('aria-current', 'true');
});

test('two places on one page: one card, two boxes, chosen together by either of them', async ({ page: p }) => {
  await open(p);
  await expect(cardOf(p, twice)).toHaveCount(1);
  await expect(cardOf(p, twice).locator('[data-other-targets]')).toHaveCount(0);
  await expect(marksOf(p, twice)).toHaveCount(2);
  await marksOf(p, twice).nth(1).click();
  await expect(cardOf(p, twice)).toHaveAttribute('aria-current', 'true');
  for (const i of [0, 1]) await expect(marksOf(p, twice).nth(i)).toHaveClass(/bg-orange-500/);
});

test('the Story tab reads on past an annotation that is a step on two pages', async ({ page: p }) => {
  await open(p);
  await p.goto(`/en/viewer/?iiif-content=${encodeURIComponent(`${BASE}/manifest`)}&tab=story`);
  // steps: both (page 1), twice, alone, both (page 2)
  const panel = p.getByRole('navigation', { name: /step|scene/i });
  for (const n of [1, 2, 3, 4]) {
    await expect(p.getByText(`${n} / 4`, { exact: true }).first()).toBeVisible();
    if (n < 4) await panel.getByRole('button').nth(n).click();
  }
  await expect(panel.getByRole('button').nth(3)).toHaveAttribute('aria-current', 'true');
  await expect(p.getByText('4 / 4', { exact: true }).first()).toBeVisible();
});
