import { expect, test, type Page } from '@playwright/test';

// No broken-image icon while an image opens.
// 1. A static tile store (Image API level 0 with tiles but no `sizes`, as on projektemacher.org) has no small
//    image of the whole. The viewer asked for `full/3509,/…` and then `0,0,3509,2506/1024,/…`; both answered
//    404, and the failed base image showed the browser's broken-image icon until the tiles covered it.
// 2. Any service whose base image fails while its tiles come: the failed base image is hidden.
// The data is served by the test.

const BASE = 'https://example.org/level0-base';
const W = 3509;
const H = 2506;
type Size = { w: number; h: number };

// A 1×1 gray PNG (any image will do; it is drawn at the tile's size)
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNoAAAAggCBd81ytgAAAABJRU5ErkJggg==',
  'base64',
);
const cors = { 'access-control-allow-origin': '*' };

const manifestFor = (service: string, profile: string, size: Size) => ({
  '@context': 'http://iiif.io/api/presentation/3/context.json',
  id: `${BASE}/${profile}/manifest.json`,
  type: 'Manifest',
  label: { en: ['Postcard'] },
  items: [
    {
      id: `${BASE}/${profile}/canvas`,
      type: 'Canvas',
      width: size.w,
      height: size.h,
      items: [
        {
          id: `${BASE}/${profile}/page`,
          type: 'AnnotationPage',
          items: [
            {
              id: `${BASE}/${profile}/image`,
              type: 'Annotation',
              motivation: 'painting',
              body: {
                id: `${service}/full/full/0/default.jpg`,
                type: 'Image',
                format: 'image/jpeg',
                width: size.w,
                height: size.h,
                service: [{ '@id': service, '@type': 'ImageService2', profile }],
              },
              target: `${BASE}/${profile}/canvas`,
            },
          ],
        },
      ],
    },
  ],
});

const infoFor = (service: string, profile: string, scaleFactors: number[], size: Size) => ({
  '@context': 'http://iiif.io/api/image/2/context.json',
  '@id': service,
  protocol: 'http://iiif.io/api/image',
  profile: [`http://iiif.io/api/image/2/${profile}.json`],
  width: size.w,
  height: size.h,
  tiles: [{ width: 512, scaleFactors }],
});

// The files a static tile store has: the tiles at each scale factor.
const tilePathsOf = (size: Size, scaleFactors: number[]) => {
  const paths = new Set<string>();
  for (const f of scaleFactors) {
    const span = 512 * f;
    for (let y = 0; y < size.h; y += span) {
      for (let x = 0; x < size.w; x += span) {
        const w = Math.min(span, size.w - x);
        const h = Math.min(span, size.h - y);
        paths.add(`${x},${y},${w},${h}/${Math.ceil(w / f)},/0/default.jpg`);
      }
    }
  }
  return paths;
};

async function serve(page: Page, profile: 'level0' | 'level1', { coarsest = true, scaleFactors = [1, 2, 4], size = { w: W, h: H } } = {}) {
  const stored = tilePathsOf(size, coarsest ? scaleFactors : scaleFactors.filter((f) => f < Math.max(...scaleFactors)));
  const service = `${BASE}/${profile}/front`;
  const asked: string[] = [];
  await page.route(`${BASE}/**`, (route) => {
    const url = route.request().url();
    if (url.endsWith('/manifest.json')) return route.fulfill({ json: manifestFor(service, profile, size), headers: cors });
    if (url === `${service}/info.json`) return route.fulfill({ json: infoFor(service, profile, scaleFactors, size), headers: cors });
    if (url.startsWith(`${service}/`)) {
      const path = url.slice(service.length + 1);
      asked.push(path);
      // level 0: only the stored files. level 1 here: any region comes (the viewer may merge tiles), but every
      // base image (the whole image, by keyword or as pixels) fails
      const served =
        profile === 'level0'
          ? stored.has(path) || path === 'full/full/0/default.jpg'
          : !path.startsWith('full/') && !path.startsWith(`0,0,${size.w},${size.h}/`);
      if (served) {
        return route.fulfill({ body: PNG, contentType: 'image/png', headers: cors });
      }
    }
    return route.fulfill({ status: 404, contentType: 'text/html', body: '<p>not found</p>', headers: cors });
  });
  return { service, asked };
}

// Watches every frame for an <img> that failed and is still on screen (the broken-image icon).
const watchBroken = (page: Page) =>
  page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __broken: string[] }).__broken = seen;
    const look = () => {
      for (const img of document.querySelectorAll('img')) {
        if (!img.complete || img.naturalWidth > 0 || !img.getAttribute('src')) continue;
        const css = getComputedStyle(img);
        const box = img.getBoundingClientRect();
        if (css.visibility === 'hidden' || css.display === 'none' || box.width === 0 || box.height === 0) continue;
        if (!seen.includes(img.src)) seen.push(img.src);
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });

const broken = (page: Page) => page.evaluate(() => (window as unknown as { __broken: string[] }).__broken);
const loadedTiles = (page: Page, service: string) =>
  page.locator(`img[src^="${service}/"]`).evaluateAll((imgs) =>
    imgs.filter((i) => i instanceof HTMLImageElement && i.complete && i.naturalWidth > 0).length,
  );

test('a static tile store (level 0, no sizes): the coarsest tiles are the base image, and no broken image shows', async ({ page }) => {
  await watchBroken(page);
  const { service, asked } = await serve(page, 'level0');
  await page.goto(`/en/viewer/?iiif-content=${encodeURIComponent(`${BASE}/level0/manifest.json`)}`);

  await expect.poll(() => loadedTiles(page, service)).toBeGreaterThan(0);
  // let the view tiles that follow the base image come too
  await page.waitForTimeout(1500);
  // no resize of the whole, which a static store does not have
  expect(asked.filter((p) => /^full\/\d+,/.test(p) || p.startsWith(`0,0,${W},${H}/`))).toEqual([]);
  // the coarsest tiles were asked for as the base image
  expect(asked).toContain('0,0,2048,2048/512,/0/default.jpg');
  await expect(page.getByText('Could not load the image')).toHaveCount(0);
  expect(await broken(page)).toEqual([]);
});

test('a base image that fails while the tiles come is hidden, not shown as a broken image', async ({ page }) => {
  await watchBroken(page);
  const { service } = await serve(page, 'level1');
  await page.goto(`/en/viewer/?iiif-content=${encodeURIComponent(`${BASE}/level1/manifest.json`)}`);

  await expect.poll(() => loadedTiles(page, service)).toBeGreaterThan(0);
  await page.waitForTimeout(1000);
  expect(await broken(page)).toEqual([]);
});

// The frame with the icon comes only now and then (it depends on when the browser paints), so this looks at
// what makes it possible: an image that has not loaded yet must not be visible.
for (const profile of ['level0', 'level1'] as const) {
  test(`the base image is hidden until it has loaded (${profile})`, async ({ page }) => {
    const { service } = await serve(page, profile);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(`${service}/**/default.jpg`, async (route) => {
      await held;
      await route.fallback();
    });
    await page.goto(`/en/viewer/?iiif-content=${encodeURIComponent(`${BASE}/${profile}/manifest.json`)}`);

    const images = page.locator(`img[src^="${service}/"]`);
    await expect(images).toHaveCount(profile === 'level0' ? 4 : 1);
    for (const img of await images.all()) await expect(img).toHaveCSS('visibility', 'hidden');
    // the display draws its own sign for the first image: no second one
    await expect(page.getByRole('status').filter({ hasText: 'Loading image' })).toBeVisible();
    await expect(page.locator('[data-image-loading]')).toHaveCount(0);

    release();
    if (profile === 'level0') for (const img of await page.locator('img[data-base-tile]').all()) await expect(img).toHaveCSS('visibility', 'visible');
    else await expect.poll(() => loadedTiles(page, service)).toBeGreaterThan(0);
  });
}

test('the second image of a Choice shows a ring in view until it has loaded, also when zoomed in', async ({ page }) => {
  const manifest = manifestFor(`${BASE}/choice/a`, 'level1', { w: W, h: H });
  const annotation = manifest.items[0].items[0].items[0];
  const option = (name: string) => {
    const service = `${BASE}/choice/${name}`;
    return { ...annotation.body, id: `${service}/full/full/0/default.jpg`, label: { en: [name] }, service: [{ '@id': service, '@type': 'ImageService2', profile: 'level1' }] };
  };
  const choice = { ...manifest, items: [{ ...manifest.items[0], items: [{ ...manifest.items[0].items[0], items: [{ ...annotation, body: { type: 'Choice', items: [option('a'), option('b')] } }] }] }] };
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(`${BASE}/**`, async (route) => {
    const url = route.request().url();
    if (url.endsWith('/manifest.json')) return route.fulfill({ json: choice, headers: cors });
    if (url.endsWith('/info.json')) return route.fulfill({ json: infoFor(url.slice(0, -'/info.json'.length), 'level1', [1, 2, 4], { w: W, h: H }), headers: cors });
    if (url.startsWith(`${BASE}/choice/b/`)) await held;
    return route.fulfill({ body: PNG, contentType: 'image/png', headers: cors });
  });
  await page.goto(`/en/viewer/?iiif-content=${encodeURIComponent(`${BASE}/level1/manifest.json`)}`);
  await expect.poll(() => loadedTiles(page, `${BASE}/choice/a`)).toBeGreaterThan(0);
  const ring = page.locator('[data-image-loading]');
  await expect(ring).toHaveCount(0);

  // zoom in near a corner, so that the middle of the Canvas is out of view
  const before = (await page.locator(`img[src^="${BASE}/choice/a/"]`).first().boundingBox())!;
  await page.mouse.move(before.x + 20, before.y + 20);
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -300);
  await expect.poll(async () => (await page.locator(`img[src^="${BASE}/choice/a/"]`).first().boundingBox())!.width).toBeGreaterThan(before.width * 3);

  await page.getByRole('combobox', { name: 'Choice' }).selectOption({ label: 'b' });
  await expect(ring).toHaveCount(1);
  await expect(ring).toBeInViewport({ ratio: 1 });
  const size = (await ring.boundingBox())!;
  expect(size.width).toBeLessThan(60);

  release();
  await expect.poll(() => loadedTiles(page, `${BASE}/choice/b`)).toBeGreaterThan(0);
  await expect(ring).toHaveCount(0);
});

test('when the coarsest tiles of a store are missing, the finer ones still draw and no error stays', async ({ page }) => {
  await watchBroken(page);
  const { service } = await serve(page, 'level0', { coarsest: false });
  await page.goto(`/en/viewer/?iiif-content=${encodeURIComponent(`${BASE}/level0/manifest.json`)}`);

  await expect.poll(() => loadedTiles(page, service)).toBeGreaterThan(0);
  // the failure of the base tiles is cleared by the tiles that came, and is not told again on later renders
  await page.mouse.move(640, 360);
  await page.mouse.wheel(0, -200);
  await page.waitForTimeout(1500);
  await expect(page.getByText('Could not load the image')).toHaveCount(0);
  expect(await broken(page)).toEqual([]);
});

test('when the only tiles of a store are missing, the error is shown', async ({ page }) => {
  const { service } = await serve(page, 'level0', { coarsest: false, scaleFactors: [4] });
  await page.goto(`/en/viewer/?iiif-content=${encodeURIComponent(`${BASE}/level0/manifest.json`)}`);

  await expect(page.getByText('Could not load the image')).toBeVisible();
  expect(await loadedTiles(page, service)).toBe(0);
});

test('a large store without its coarsest tiles: the finer ones cover the whole picture', async ({ page }) => {
  const { service } = await serve(page, 'level0', { coarsest: false, size: { w: 14000, h: 14000 } });
  await page.goto(`/en/viewer/?iiif-content=${encodeURIComponent(`${BASE}/level0/manifest.json`)}`);

  // 14 x 14 tiles of scale factor 2, more than the usual limit of 150
  await expect.poll(() => loadedTiles(page, service)).toBe(196);
  await expect(page.getByText('Could not load the image')).toHaveCount(0);
});

test('when the finer tiles would be too many for the view, the error stays instead of part of the picture', async ({ page }) => {
  const { service } = await serve(page, 'level0', { coarsest: false, scaleFactors: [1, 8], size: { w: 14000, h: 14000 } });
  await page.goto(`/en/viewer/?iiif-content=${encodeURIComponent(`${BASE}/level0/manifest.json`)}`);

  await expect(page.getByText('Could not load the image')).toBeVisible();
  expect(await loadedTiles(page, service)).toBe(0);
});
