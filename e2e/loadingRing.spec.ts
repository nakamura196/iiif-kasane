import { expect, test, type Locator, type Page, type Route } from '@playwright/test';

// The ring that stands for an image not drawn yet, in the views where it is easily lost: a page larger than the
// screen, an option of a Choice shown again, a login being checked, a base image that fails before its tiles
// come, and the comparison of two images. The data is served by the test, and held back until it is released.

const BASE = 'https://example.org/loading-ring';
const W = 3509;
const H = 2506;

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNoAAAAggCBd81ytgAAAABJRU5ErkJggg==',
  'base64',
);
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const png = (route: Route) => route.fulfill({ body: PNG, contentType: 'image/png', headers: cors });
const missing = (route: Route) => route.fulfill({ status: 404, body: '', headers: cors });

const gate = () => {
  let open = () => {};
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { open, opened };
};

const imageOf = (name: string, services: object[] = []) => ({
  id: `${BASE}/${name}/full/max/0/default.jpg`,
  type: 'Image',
  format: 'image/jpeg',
  label: { en: [name] },
  width: W,
  height: H,
  service: [{ id: `${BASE}/${name}`, type: 'ImageService3', profile: 'level1', service: services }],
});

const manifestOf = (bodies: object[], behavior?: string) => ({
  '@context': 'http://iiif.io/api/presentation/3/context.json',
  id: `${BASE}/manifest.json`,
  type: 'Manifest',
  label: { en: ['Rings'] },
  ...(behavior ? { behavior: [behavior] } : {}),
  items: bodies.map((body, i) => ({
    id: `${BASE}/canvas/${i}`,
    type: 'Canvas',
    width: W,
    height: H,
    items: [
      {
        id: `${BASE}/canvas/${i}/page`,
        type: 'AnnotationPage',
        items: [{ id: `${BASE}/canvas/${i}/image`, type: 'Annotation', motivation: 'painting', target: `${BASE}/canvas/${i}`, body }],
      },
    ],
  })),
});

const infoOf = (service: string) => ({
  '@context': 'http://iiif.io/api/image/3/context.json',
  id: service,
  type: 'ImageService3',
  protocol: 'http://iiif.io/api/image',
  profile: 'level1',
  width: W,
  height: H,
  tiles: [{ width: 512, scaleFactors: [1, 2, 4] }],
});

const choiceOf = (...names: string[]) => ({ type: 'Choice', items: names.map((n) => imageOf(n)) });
const isBase = (url: string) => /\/full\/[^/]+\/0\/default\.jpg$/.test(url) || url.includes(`/0,0,${W},${H}/`);

/** Serves the manifest and the info.json files; `image` answers the images. */
async function serve(page: Page, manifest: object, image: (route: Route, url: string) => unknown) {
  await page.route(`${BASE}/**`, (route) => {
    const url = route.request().url();
    if (url.endsWith('/manifest.json')) return route.fulfill({ json: manifest, headers: cors });
    if (url.endsWith('/info.json')) return route.fulfill({ json: infoOf(url.slice(0, -'/info.json'.length)), headers: cors });
    return image(route, url);
  });
}

const open = (page: Page) => page.goto(`/en/viewer/?iiif-content=${encodeURIComponent(`${BASE}/manifest.json`)}`);
const came = (page: Page, name: string) =>
  page.locator(`img[src^="${BASE}/${name}/"]`).evaluateAll((imgs) => imgs.filter((i) => i instanceof HTMLImageElement && i.complete && i.naturalWidth > 0).length);
const centreOf = async (l: Locator) => {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
const rings = (page: Page) => page.locator('[data-image-loading]');
const sign = (page: Page) => page.getByRole('status').filter({ hasText: 'Loading image' });

test('a page of a strip larger than the screen: the ring stays in the part in view', async ({ page }) => {
  const images = gate();
  await serve(page, manifestOf([imageOf('p0'), imageOf('p1')], 'continuous'), async (route) => {
    await images.opened;
    return png(route);
  });
  // a page is as high as the strip, so it is wider than this window
  await page.setViewportSize({ width: 500, height: 1000 });
  await open(page);
  const ring = page.locator(`[data-canvas-id="${BASE}/canvas/0"] [data-image-loading]`);
  await expect(ring).toBeInViewport({ ratio: 1 });
  const strip = page.locator('[data-iiif-strip]');
  await strip.evaluate((el) => el.scrollTo({ left: 400 }));
  await expect.poll(() => strip.evaluate((el) => el.scrollLeft)).toBe(400);
  await expect(ring).toBeInViewport({ ratio: 1 });
  const box = (await strip.boundingBox())!;
  await expect.poll(async () => Math.abs((await centreOf(ring)).x - (box.x + box.width / 2))).toBeLessThan(3);

  images.open();
  await expect(rings(page)).toHaveCount(0);
});

test('the first option of a Choice shown again has its sign while it is read again', async ({ page }) => {
  const again = gate();
  let hold = false;
  await serve(page, manifestOf([choiceOf('a', 'b')]), async (route, url) => {
    if (hold && url.startsWith(`${BASE}/a/`)) await again.opened;
    return png(route);
  });
  await page.setViewportSize({ width: 700, height: 500 });
  await open(page);
  await expect.poll(() => came(page, 'a')).toBeGreaterThan(0);
  await expect(sign(page)).toHaveCount(0);
  const choice = page.getByRole('combobox', { name: 'Choice' });
  await choice.selectOption({ label: 'b' });
  await expect.poll(() => came(page, 'b')).toBeGreaterThan(0);
  // a larger window asks for another size of a, which the browser does not have
  hold = true;
  const stage = page.locator('[data-iiif-stage]');
  const before = (await stage.boundingBox())!.width;
  await page.setViewportSize({ width: 1400, height: 1000 });
  await expect.poll(async () => (await stage.boundingBox())!.width).toBeGreaterThan(before * 1.3);
  await choice.selectOption({ label: 'a' });
  await expect(sign(page)).toBeVisible();
  again.open();
  await expect.poll(() => came(page, 'a')).toBeGreaterThan(0);
  await expect(sign(page)).toHaveCount(0);
});

test('a login being checked, and the image put in its place, have a sign', async ({ page }) => {
  const probe = gate();
  const closed = gate();
  const granted = gate();
  const service = { id: `${BASE}/probe`, type: 'AuthProbeService2', service: [] };
  await serve(page, manifestOf([imageOf('closed', [service])]), async (route, url) => {
    if (url.endsWith('/probe')) {
      await probe.opened;
      return route.fulfill({ json: { type: 'AuthProbeResult2', status: 302, location: imageOf('granted') }, headers: cors });
    }
    if (url.startsWith(`${BASE}/closed/`)) {
      await closed.opened;
      return missing(route);
    }
    await granted.opened;
    return png(route);
  });
  await open(page);
  await expect(page.locator(`img[src^="${BASE}/closed/"]`).first()).toBeAttached();
  await expect(sign(page)).toBeVisible();

  // the closed image fails, and then the probe names another one
  closed.open();
  await expect(sign(page)).toHaveCount(0);
  probe.open();
  await expect(page.locator(`img[src^="${BASE}/granted/"]`).first()).toBeAttached();
  await expect(sign(page)).toBeVisible();
  granted.open();
  await expect.poll(() => came(page, 'granted')).toBeGreaterThan(0);
  await expect(sign(page)).toHaveCount(0);
  await expect(page.getByText('Could not load the image')).toHaveCount(0);
});

test('a base image that failed: the sign stays until the first tile comes, and no error shows meanwhile', async ({ page }) => {
  const tiles = gate();
  await serve(page, manifestOf([imageOf('a')]), async (route, url) => {
    if (isBase(url)) return missing(route);
    await tiles.opened;
    return png(route);
  });
  await open(page);
  // the base image has failed: more than one <img> means that the tiles are asked for
  await expect.poll(() => page.locator(`img[src^="${BASE}/a/"]`).count()).toBeGreaterThan(1);
  await expect(sign(page)).toBeVisible();
  await expect(page.getByText('Could not load the image')).toHaveCount(0);
  tiles.open();
  await expect.poll(() => came(page, 'a')).toBeGreaterThan(0);
  await expect(sign(page)).toHaveCount(0);
});

test('comparing: the ring of B is where B is seen, whole, in every mode', async ({ page }) => {
  const held = gate();
  await serve(page, manifestOf([choiceOf('a', 'b')]), async (route, url) => {
    if (url.startsWith(`${BASE}/b/`)) await held.opened;
    return png(route);
  });
  await open(page);
  await expect.poll(() => came(page, 'a')).toBeGreaterThan(0);
  const mode = page.getByLabel('Compare', { exact: true });
  const ring = rings(page);

  await mode.selectOption('swipe');
  const b = page.locator('[data-iiif-compare-b]');
  await expect(ring).toHaveCount(1);
  const box = (await b.boundingBox())!;
  // right of the line, which is in the middle
  await expect.poll(async () => (await ring.boundingBox())!.x).toBeGreaterThan(box.x + box.width / 2);
  // not inside B, which is cut by the line
  await expect(b.locator('[data-image-loading]')).toHaveCount(0);

  await mode.selectOption('spyglass');
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2 - 40);
  await expect(ring).toHaveCount(1);
  await expect.poll(async () => Math.abs((await centreOf(ring)).x - (box.x + box.width / 2 - 60))).toBeLessThan(3);
  await expect.poll(async () => Math.abs((await centreOf(ring)).y - (box.y + box.height / 2 - 40))).toBeLessThan(3);

  await mode.selectOption('overlay');
  await expect(ring).toHaveCount(1);
  await expect.poll(async () => Math.abs((await centreOf(ring)).x - (box.x + box.width / 2))).toBeLessThan(3);

  await mode.selectOption('side');
  await expect(ring).toHaveCount(1);
  await expect.poll(async () => (await ring.boundingBox())!.x).toBeGreaterThan(box.x + box.width / 2);

  held.open();
  await expect.poll(() => came(page, 'b')).toBeGreaterThan(0);
  await expect(ring).toHaveCount(0);
});

test('comparing: each side has its ring while both are read, not covered by the other side', async ({ page }) => {
  const held = gate();
  await serve(page, manifestOf([choiceOf('a', 'b')]), async (route) => {
    await held.opened;
    return png(route);
  });
  await page.goto(`/en/compare/?iiif-content=${encodeURIComponent(`${BASE}/manifest.json`)}&a=0&b=1&mode=swipe`);
  await expect(rings(page)).toHaveCount(2);
  const box = (await page.locator('[data-iiif-compare-b]').boundingBox())!;
  const middle = box.x + box.width / 2;
  await expect
    .poll(async () => (await rings(page).evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.left, r.right]))).map(([l, r]) => (r < middle ? 'A' : l > middle ? 'B' : 'cut')).sort())
    .toEqual(['A', 'B']);
  held.open();
  await expect(rings(page)).toHaveCount(0);
});

test('comparing: the ring of an aligned B is where the alignment puts B, at its usual size', async ({ page }) => {
  const held = gate();
  // B at a quarter of its size, in the bottom right corner of A
  const matrix = [0.25, 0, 0, 0.25, W * 0.75, H * 0.75];
  // only the members of a Curation can be aligned (they are named by their Canvas ids)
  const curation = {
    '@context': ['http://iiif.io/api/presentation/2/context.json', 'http://codh.rois.ac.jp/iiif/curation/1/context.json'],
    '@id': `${BASE}/curation.json`,
    '@type': 'cr:Curation',
    label: 'Two prints',
    selections: [
      {
        '@id': `${BASE}/curation/range`,
        '@type': 'sc:Range',
        within: { '@id': `${BASE}/manifest.json`, '@type': 'sc:Manifest' },
        members: [0, 1].map((i) => ({ '@id': `${BASE}/canvas/${i}`, '@type': 'sc:Canvas', label: `print ${i}` })),
      },
    ],
  };
  await serve(page, manifestOf([imageOf('a'), imageOf('b')]), async (route, url) => {
    if (url.endsWith('/curation.json')) return route.fulfill({ json: curation, headers: cors });
    if (url.endsWith('/align.json')) return route.fulfill({ json: { pairs: [{ a: `${BASE}/canvas/0`, b: `${BASE}/canvas/1`, matrix }] }, headers: cors });
    if (url.startsWith(`${BASE}/b/`)) await held.opened;
    return png(route);
  });
  await page.goto(
    `/en/compare/?iiif-content=${encodeURIComponent(`${BASE}/curation.json`)}&a=0&b=1&mode=overlay&align=${encodeURIComponent(`${BASE}/align.json`)}`,
  );
  await expect(page.locator('[data-iiif-compare-aligned]')).toBeAttached();
  await expect(rings(page)).toHaveCount(1);
  const a = page.locator('[data-iiif-stage]').first();
  await expect
    .poll(async () => {
      const s = (await a.boundingBox())!;
      const c = await centreOf(rings(page));
      return Math.hypot(c.x - (s.x + s.width * 0.875), c.y - (s.y + s.height * 0.875));
    })
    .toBeLessThan(3);
  // the small ring, not scaled down with B
  expect((await rings(page).boundingBox())!.width).toBeGreaterThanOrEqual(13.9);
  held.open();
  await expect(rings(page)).toHaveCount(0);
});
