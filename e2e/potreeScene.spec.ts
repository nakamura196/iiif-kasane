import { expect, test, type Page } from '@playwright/test';

// Potree point clouds (cloud.js) in a Scene. The cloud is made here, so no outside file is read.
const HOST = 'https://cloud.example';
const CORS = { 'access-control-allow-origin': '*' };
const ORIGIN = [424888, 4514272, 1350]; // survey coordinates, z up

// An upright red L, 2 wide and 3 tall, as one node with a point every 0.1.
const points: number[][] = [];
for (let z = 0; z <= 30; z++) for (let x = 0; x <= 20; x++) if (x <= 5 || z <= 5) points.push([x / 10, 1, z / 10]);

const box = (max: number[]) => ({
  lx: ORIGIN[0], ly: ORIGIN[1], lz: ORIGIN[2],
  ux: ORIGIN[0] + max[0], uy: ORIGIN[1] + max[1], uz: ORIGIN[2] + max[2],
});
const cloudJs = {
  version: '1.7',
  octreeDir: 'data',
  points: points.length,
  boundingBox: box([4, 4, 4]),
  tightBoundingBox: box([2, 1, 3]),
  pointAttributes: ['POSITION_CARTESIAN', 'COLOR_PACKED'],
  spacing: 0.1,
  scale: 0.001,
  hierarchyStepSize: 5,
};

// Without `rgb`, the points have only a position.
function nodeBin(rgb?: number[]): Buffer {
  const size = rgb ? 16 : 12;
  const out = Buffer.alloc(points.length * size);
  points.forEach((p, i) => {
    p.forEach((v, k) => out.writeUInt32LE(Math.round(v * 1000), i * size + k * 4));
    if (rgb) out.set([...rgb, 255], i * size + 12);
  });
  return out;
}

function hierarchy(): Buffer {
  const out = Buffer.alloc(5); // no children, then the number of points
  out.writeUInt32LE(points.length, 1);
  return out;
}

// A GLB with one triangle.
function triangleGlb(): Buffer {
  const bin = Buffer.from(new Float32Array([0, 0, 0, 2, 0, 0, 0, 3, 0]).buffer);
  let json = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [2, 3, 0] }],
    bufferViews: [{ buffer: 0, byteLength: bin.length }],
    buffers: [{ byteLength: bin.length }],
  });
  json = json.padEnd(Math.ceil(json.length / 4) * 4);
  const u32 = (...n: number[]) => Buffer.from(new Uint32Array(n).buffer);
  return Buffer.concat([
    u32(0x46546c67, 2, 28 + json.length + bin.length, json.length, 0x4e4f534a),
    Buffer.from(json),
    u32(bin.length, 0x004e4942),
    bin,
  ]);
}

const cloud = (query = '') => ({ id: `${HOST}/c/cloud.js${query}`, type: 'Model', format: 'application/json', label: { en: ['Detailed'] } });
const light = { id: `${HOST}/light.glb`, type: 'Model', format: 'model/gltf-binary', label: { en: ['Light'] } };
const progressive = { type: 'Choice', behavior: ['progressive'], items: [light, cloud()] };

const inScene = ([x, y, z]: number[]) => ({ type: 'PointSelector', x: ORIGIN[0] + x, y: ORIGIN[2] + z, z: -(ORIGIN[1] + y) });

interface Options {
  marks?: number[][]; // points of the file
  camera?: { at: number[]; lookAt: number[] }; // points of the file
  missing?: string; // a path that answers 404
  replace?: Record<string, object>; // other answers
}

// Returns the files of the cloud that were asked for.
async function open(page: Page, body: object, { marks = [], camera, missing, replace }: Options = {}) {
  const id = `${HOST}/manifest.json`;
  const scene = `${id}/scene`;
  const manifest = {
    '@context': 'http://iiif.io/api/presentation/4/context.json',
    id,
    type: 'Manifest',
    label: { en: ['Cloud'] },
    items: [
      {
        id: scene,
        type: 'Scene',
        items: [
          {
            id: `${scene}/page`,
            type: 'AnnotationPage',
            items: [
              { id: `${scene}/a`, type: 'Annotation', motivation: ['painting'], body, target: { id: scene, type: 'Scene' } },
              ...(camera
                ? [
                    {
                      id: `${scene}/camera`,
                      type: 'Annotation',
                      motivation: ['painting'],
                      body: { id: `${scene}/camera/body`, type: 'PerspectiveCamera', lookAt: inScene(camera.lookAt) },
                      target: { type: 'SpecificResource', source: { id: scene, type: 'Scene' }, selector: [inScene(camera.at)] },
                    },
                  ]
                : []),
            ],
          },
        ],
        annotations: [
          {
            id: `${scene}/notes`,
            type: 'AnnotationPage',
            items: marks.map((mark, i) => ({
              id: `${scene}/note/${i}`,
              type: 'Annotation',
              motivation: ['commenting'],
              body: { type: 'TextualBody', value: `note ${i}`, language: 'en' },
              target: {
                type: 'SpecificResource',
                id: `${scene}/target/${i}`,
                source: { id: scene, type: 'Scene' },
                selector: [inScene(mark)],
              },
            })),
          },
        ],
      },
    ],
  };
  const files: Record<string, () => object> = {
    '/manifest.json': () => ({ json: manifest }),
    '/light.glb': () => ({ body: triangleGlb() }),
    '/c/cloud.js': () => ({ json: cloudJs }),
    '/c/data/r/r.hrc': () => ({ body: hierarchy() }),
    '/c/data/r/r.bin': () => ({ body: nodeBin([255, 0, 0]) }),
  };
  const asked: URL[] = [];
  await page.route(`${HOST}/**`, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/c/')) asked.push(url);
    const file = url.pathname === missing ? undefined : replace?.[url.pathname] ? () => replace[url.pathname] : files[url.pathname];
    return route.fulfill(file ? { ...file(), headers: CORS } : { status: 404, body: '<html>not found</html>', headers: CORS });
  });
  await page.goto(`/en/viewer/?iiif-content=${encodeURIComponent(id)}`);
  return asked;
}

// Mean colour of the drawn points in the upper and the lower third of the L (the rest of the view is the plain background).
async function colours(page: Page): Promise<{ top: number[]; bottom: number[] } | null> {
  const png = (await page.locator('canvas').first().screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = document.createElement('canvas');
    [c.width, c.height] = [img.width, img.height];
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const at = (x: number, y: number) => Array.from(d.slice((y * c.width + x) * 4, (y * c.width + x) * 4 + 3));
    // The view buttons are at the right and the bottom, so look at the middle.
    const background = at(Math.floor(c.width * 0.3), Math.floor(c.height * 0.1));
    const drawn: { y: number; rgb: number[] }[] = [];
    for (let y = Math.floor(c.height * 0.12); y < c.height * 0.88; y++) {
      for (let x = Math.floor(c.width * 0.3); x < c.width * 0.75; x++) {
        const rgb = at(x, y);
        if (Math.max(...rgb.map((v, i) => Math.abs(v - background[i]))) > 25) drawn.push({ y, rgb });
      }
    }
    if (drawn.length < 2000) return null;
    const [y0, y1] = [drawn[0].y, drawn[drawn.length - 1].y];
    const mean = (part: typeof drawn) => [0, 1, 2].map((i) => Math.round(part.reduce((sum, p) => sum + p.rgb[i], 0) / part.length));
    return {
      top: mean(drawn.filter((p) => p.y < y0 + (y1 - y0) / 3)),
      bottom: mean(drawn.filter((p) => p.y > y1 - (y1 - y0) / 3)),
    };
  }, png);
}

// Width and height of the red area on the screen, in pixels.
async function redArea(page: Page): Promise<{ w: number; h: number }> {
  const png = (await page.locator('canvas').first().screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = document.createElement('canvas');
    [c.width, c.height] = [img.width, img.height];
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -1, -1];
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] < 150 || d[i + 1] > 80 || d[i + 2] > 80) continue;
      const [x, y] = [(i / 4) % c.width, Math.floor(i / 4 / c.width)];
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    }
    return x1 < 0 ? { w: 0, h: 0 } : { w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }, png);
}

test('a signed point cloud in survey coordinates stands upright', async ({ page }) => {
  const asked = await open(page, cloud('?sig=a~b'));
  await expect.poll(async () => (await redArea(page)).h).toBeGreaterThan(150);
  const { w, h } = await redArea(page);
  expect(h / w).toBeGreaterThan(1.2);
  expect(asked.length).toBeGreaterThanOrEqual(3);
  expect(asked.filter((u) => u.search !== '?sig=a~b')).toEqual([]);
});

test('points hide the mark behind them, not the one on them', async ({ page }) => {
  // The camera looks along +y of the file.
  await open(page, cloud(), { marks: [[0.2, 1, 1.5], [0.2, 2, 1.2]] });
  await expect(page.locator('.w-6.h-6.rounded-full.border-gray-400')).toHaveCount(1);
  await expect(page.locator('.w-6.h-6.rounded-full.border-blue-500')).toHaveCount(1);
});

for (const missing of ['/c/cloud.js', '/c/data/r/r.hrc', '/c/data/r/r.bin']) {
  test(`says so when ${missing} is missing`, async ({ page }) => {
    await open(page, cloud(), { missing });
    await expect(page.getByText('Could not load the 3D model')).toBeVisible();
  });
}

test('a progressive model switches to the point cloud', async ({ page }) => {
  await open(page, progressive);
  await expect(page.getByRole('radio', { name: 'Detailed' })).toBeChecked();
  await expect.poll(async () => (await redArea(page)).h).toBeGreaterThan(150);
});

test('the light model stays when the point cloud is missing', async ({ page }) => {
  const kept = page.waitForEvent('console', (m) => m.text().includes('keeping the light model'));
  await open(page, progressive, { missing: '/c/cloud.js' });
  await kept;
  await expect(page.getByRole('radio', { name: 'Light' })).toBeChecked();
});

test('colours are drawn as they are in the file', async ({ page }) => {
  await open(page, cloud(), { replace: { '/c/data/r/r.bin': { body: nodeBin([90, 90, 90]) } } });
  await expect.poll(() => colours(page)).not.toBeNull();
  const { top } = (await colours(page))!;
  for (const channel of top) expect(Math.abs(channel - 90)).toBeLessThan(12);
});

test('a cloud without colours is coloured by height', async ({ page }) => {
  await open(page, cloud(), {
    replace: {
      '/c/cloud.js': { json: { ...cloudJs, pointAttributes: ['POSITION_CARTESIAN'] } },
      '/c/data/r/r.bin': { body: nodeBin() },
    },
  });
  await expect.poll(() => colours(page)).not.toBeNull();
  const { top, bottom } = (await colours(page))!;
  expect(Math.max(...top.map((v, i) => Math.abs(v - bottom[i])))).toBeGreaterThan(60);
});

test('the light model stays when the point cloud is of a kind that cannot be read', async ({ page }) => {
  const kept = page.waitForEvent('console', (m) => m.text().includes('keeping the light model'));
  await open(page, progressive, { replace: { '/c/cloud.js': { json: { ...cloudJs, pointAttributes: 'LAZ' } } } });
  await kept;
  await expect(page.getByRole('radio', { name: 'Light' })).toBeChecked();
});

const html = { body: '<!doctype html><title>App</title>', contentType: 'text/html' };
const damaged: [string, string, object][] = [
  ['a page instead of the hierarchy', '/c/data/r/r.hrc', html],
  ['a page instead of the points', '/c/data/r/r.bin', html],
  ['cut points', '/c/data/r/r.bin', { body: nodeBin([255, 0, 0]).subarray(0, 1001) }],
];
for (const [what, path, answer] of damaged) {
  test(`says so when the host sends ${what} with status 200`, async ({ page }) => {
    await open(page, cloud(), { replace: { [path]: answer } });
    await expect(page.getByText('Could not load the 3D model')).toBeVisible();
  });
}

test('the Fit button finds a cloud that the first view misses', async ({ page }) => {
  const asked = await open(page, cloud(), { camera: { at: [1, -6, 1.5], lookAt: [1, -20, 1.5] } });
  await expect.poll(() => asked.length).toBeGreaterThanOrEqual(2);
  await expect(async () => {
    await page.getByRole('button', { name: 'Fit', exact: true }).click();
    expect((await redArea(page)).h).toBeGreaterThan(100);
  }).toPass({ timeout: 20_000 });
});
