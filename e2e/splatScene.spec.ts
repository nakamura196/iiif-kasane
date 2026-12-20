import { expect, test, type Page } from '@playwright/test';

// Gaussian splats in a Scene. All models are made here, so no outside file is read.
const HOST = 'https://splat.example';
const CORS = { 'access-control-allow-origin': '*' };

// A 3DGS PLY: an upright red L of round splats, about 2 wide and 3 tall, moved by `offset`.
function splatPly(offset = 0): Buffer {
  const centres: [number, number, number][] = [];
  for (let y = 0; y <= 3; y += 0.1) for (let x = 0; x <= 2; x += 0.1) if (x < 0.5 || y < 0.5) centres.push([x, y, 0]);
  const props = ['x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'];
  const header = `ply\nformat binary_little_endian 1.0\nelement vertex ${centres.length}\n${props.map((p) => `property float ${p}\n`).join('')}end_header\n`;
  const size = Math.log(0.06);
  const rows = centres.flatMap(([x, y, z]) => [x + offset, y, z, 1.77, -1.77, -1.77, 8, size, size, size, 1, 0, 0, 0]);
  return Buffer.concat([Buffer.from(header), Buffer.from(new Float32Array(rows).buffer)]);
}

const MESH_PLY = Buffer.from(
  'ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0\n1 0 0\n0 1 0\n3 0 1 2\n',
);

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

const glb = { id: `${HOST}/light.glb`, type: 'Model', format: 'model/gltf-binary', label: { en: ['Light'] } };
const splat = { id: `${HOST}/room.ply`, type: 'Model', format: 'model/ply', label: { en: ['Detailed'] } };
const progressive = { type: 'Choice', items: [glb, splat], behavior: ['progressive'] };
const scaled = (x: number, y: number, z: number) => ({
  type: 'SpecificResource',
  source: splat,
  transform: [{ type: 'ScaleTransform', x, y, z }],
});

async function open(page: Page, body: object, ply: Buffer, onGet: () => Promise<void> = async () => {}, head: 'ok' | 'refused' = 'ok') {
  const id = `${HOST}/manifest.json`;
  const scene = `${id}/scene`;
  const manifest = {
    '@context': 'http://iiif.io/api/presentation/4/context.json',
    id,
    type: 'Manifest',
    label: { en: ['Splat'] },
    items: [
      {
        id: scene,
        type: 'Scene',
        items: [
          {
            id: `${scene}/page`,
            type: 'AnnotationPage',
            items: [{ id: `${scene}/a`, type: 'Annotation', motivation: ['painting'], body, target: { id: scene, type: 'Scene' } }],
          },
        ],
      },
    ],
  };
  await page.route(`${HOST}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/manifest.json') return route.fulfill({ json: manifest, headers: CORS });
    if (path === '/light.glb') return route.fulfill({ body: triangleGlb(), headers: CORS });
    if (route.request().method() === 'HEAD') return head === 'ok' ? route.fulfill({ status: 200, headers: CORS }) : route.abort();
    await onGet();
    return route.fulfill({ body: ply, headers: CORS });
  });
  await page.goto(`/en/viewer/?iiif-content=${encodeURIComponent(id)}`);
}

const light = (page: Page) => page.getByRole('radio', { name: 'Light' });
const detailed = (page: Page) => page.getByRole('radio', { name: 'Detailed' });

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

test('the light model stays until the detailed splat has arrived', async ({ page }) => {
  let asked = false;
  let send = () => {};
  const held = new Promise<void>((resolve) => (send = resolve));
  await open(page, progressive, splatPly(), () => ((asked = true), held));
  await expect.poll(() => asked).toBe(true);
  await expect(light(page)).toBeChecked();
  send();
  await expect(detailed(page)).toBeChecked();
  await expect.poll(async () => (await redArea(page)).h).toBeGreaterThan(50);
});

test('the light model stays when the detailed file is not a splat', async ({ page }) => {
  const kept = page.waitForEvent('console', (m) => m.text().includes('keeping the light model'));
  await open(page, progressive, MESH_PLY);
  await kept;
  await expect(light(page)).toBeChecked();
  await expect(page.getByText('not a Gaussian splat')).toHaveCount(0);
});

test('a host that refuses HEAD still gets the detailed splat', async ({ page }) => {
  await open(page, progressive, splatPly(), undefined, 'refused');
  await expect(detailed(page)).toBeChecked();
});

test('a splat in map coordinates is drawn', async ({ page }) => {
  await open(page, splat, splatPly(139700));
  await expect.poll(async () => (await redArea(page)).h).toBeGreaterThan(50);
});

// The camera fits the bounds of the manifest's transform, so the drawn size must follow them.
for (const [name, x, y, ratio] of [
  ['mirrored', 1, -1, 2 / 3],
  ['stretched', 3, 1, 2],
] as const) {
  test(`a ${name} splat keeps its shape`, async ({ page }) => {
    await open(page, scaled(x, y, 1), splatPly());
    await expect.poll(async () => (await redArea(page)).h).toBeGreaterThan(50);
    await expect
      .poll(async () => {
        const { w, h } = await redArea(page);
        return Math.abs(w / h / ratio - 1);
      })
      // The camera looks slightly down, so perspective changes the ratio by up to 0.2.
      .toBeLessThan(0.25);
    // Fills a good part of the view: spark's averaged scale drew a mirrored splat at a third.
    const { h, w } = await redArea(page);
    expect(Math.max(h, w)).toBeGreaterThan(250);
  });
}
