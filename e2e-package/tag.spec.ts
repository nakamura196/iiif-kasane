import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { test, expect } from '@playwright/test';
import { mimeTypes } from '../scripts/lib/mime-types.mjs';

// The <iiif-kasane> tag bundle as shipped in the npm package (dist/iiif-kasane.js from the installed tarball).
// A local server (any free port) stands in for a user's website: the page, the bundle, a manifest and an image.
// Nothing is read from the outside network.
// The server listens on port 0 (any free port) so that a busy port cannot fail the test.
const PKG = process.env.SMOKE_PKG_DIR;

function png(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'ascii');
    data.copy(out, 8);
    out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])), data.length + 8);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 0, 0, 0, 0], 8);
  const rows = Buffer.alloc((width + 1) * height, 0xcc);
  for (let y = 0; y < height; y++) rows[y * (width + 1)] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

let origin = '';
const manifest = () => ({
  '@context': 'http://iiif.io/api/presentation/3/context.json',
  id: `${origin}/manifest.json`,
  type: 'Manifest',
  label: { en: ['Smoke test manifest'] },
  items: [
    {
      id: `${origin}/canvas/1`,
      type: 'Canvas',
      width: 800,
      height: 600,
      items: [
        {
          id: `${origin}/canvas/1/page`,
          type: 'AnnotationPage',
          items: [
            {
              id: `${origin}/canvas/1/page/image`,
              type: 'Annotation',
              motivation: 'painting',
              body: { id: `${origin}/image.png`, type: 'Image', format: 'image/png', width: 800, height: 600 },
              target: `${origin}/canvas/1`,
            },
          ],
        },
      ],
    },
  ],
});

const authManifest = () => ({
  '@context': 'http://iiif.io/api/presentation/3/context.json',
  id: `${origin}/auth-manifest.json`,
  type: 'Manifest',
  label: { en: ['Auth smoke manifest'], ja: ['認証テスト資料'] },
  items: [
    {
      id: `${origin}/auth-canvas/1`,
      type: 'Canvas',
      width: 800,
      height: 600,
      items: [
        {
          id: `${origin}/auth-canvas/1/page`,
          type: 'AnnotationPage',
          items: [
            {
              id: `${origin}/auth-canvas/1/page/image`,
              type: 'Annotation',
              motivation: 'painting',
              body: {
                id: `${origin}/image.png`,
                type: 'Image',
                format: 'image/png',
                width: 800,
                height: 600,
                service: [
                  {
                    id: `${origin}/auth-probe`,
                    type: 'AuthProbeService2',
                    service: [
                      {
                        id: `${origin}/auth-login`,
                        type: 'AuthAccessService2',
                        profile: 'active',
                        label: { en: ['Log in'], ja: ['ログイン'] },
                        heading: { en: ['Sign in required'], ja: ['ログインが必要です'] },
                        note: { en: ['Please sign in to view.'], ja: ['閲覧にはサインインが必要です。'] },
                        confirmLabel: { en: ['Proceed to login'], ja: ['ログインへ進む'] },
                        service: [{ id: `${origin}/auth-token`, type: 'AuthAccessTokenService2' }],
                      },
                    ],
                  },
                ],
              },
              target: `${origin}/auth-canvas/1`,
            },
          ],
        },
      ],
    },
  ],
});

const pageHtml = () => `<!doctype html><html><head><meta charset="utf-8"><style>iiif-kasane{display:block;height:480px}</style></head><body>
<iiif-kasane iiif-content="${origin}/manifest.json" locale="en" theme="light"></iiif-kasane>
<script type="module" src="/dist/iiif-kasane.js"></script></body></html>`;

const pageWithStyleHtml = () => `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="/dist/style.css" data-iiif-viewer-style>
<style>iiif-kasane{display:block;height:480px}</style></head><body>
<iiif-kasane iiif-content="${origin}/manifest.json" locale="en" theme="light"></iiif-kasane>
<script type="module" src="/dist/iiif-kasane.js"></script></body></html>`;

const authPageHtml = (locale: string) => `<!doctype html><html><head><meta charset="utf-8"><style>iiif-kasane{display:block;height:480px}</style></head><body>
<iiif-kasane iiif-content="${origin}/auth-manifest.json" locale="${locale}" theme="light"></iiif-kasane>
<script type="module" src="/dist/iiif-kasane.js"></script></body></html>`;


let server: Server;
test.beforeAll(async () => {
  test.skip(!PKG, 'SMOKE_PKG_DIR is not set (run through scripts/smoke-package.mjs)');
  const image = png(800, 600);
  server = createServer((req, res) => {
    let url: string;
    try {
      url = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    } catch {
      res.writeHead(400);
      res.end();
      return;
    }
    const send = (type: string, body: string | Buffer) => {
      res.writeHead(200, { 'content-type': type, 'access-control-allow-origin': '*' });
      res.end(body);
    };
    if (url === '/') return send('text/html', pageHtml());
    if (url === '/with-style') return send('text/html', pageWithStyleHtml());
    if (url === '/auth-ja') return send('text/html', authPageHtml('ja'));
    if (url === '/auth-en') return send('text/html', authPageHtml('en'));
    if (url === '/manifest.json') return send('application/json', JSON.stringify(manifest()));
    if (url === '/auth-manifest.json') return send('application/json', JSON.stringify(authManifest()));
    if (url === '/auth-probe') return send('application/json', JSON.stringify({ type: 'AuthProbeResult2', status: 401 }));
    if (url === '/auth-token') {
      return send(
        'text/html',
        '<!doctype html><script>const p=new URLSearchParams(location.search);parent.postMessage({type:"AuthAccessTokenError2",messageId:p.get("messageId"),profile:"missingCredentials"},"*");</script>',
      );
    }
    if (url === '/image.png') return send('image/png', image);
    const type = mimeTypes[extname(url)];
    if (url.startsWith('/dist/') && !url.includes('..') && type) {
      try {
        return send(type, readFileSync(join(PKG!, url)));
      } catch {
        /* falls through to 404 */
      }
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((ok, fail) => {
    server.once('error', fail);
    server.listen(0, () => {
      origin = `http://localhost:${(server.address() as AddressInfo).port}`;
      ok();
    });
  });
});
test.afterAll(() => server?.close());

// Known limit: page.route does not see requests made by a service worker; the page registers none.
test('the <iiif-kasane> tag from the packed package shows a manifest', async ({ page }) => {
  const errors: string[] = [];
  const missing: string[] = [];
  const outside: string[] = [];
  const failed: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => r.status() >= 400 && missing.push(`${r.status()} ${r.url()}`));
  // Nothing outside the local server may be read: abort and record such requests.
  await page.route('**/*', (route) => {
    if (route.request().url().startsWith(origin + '/')) return route.continue();
    outside.push(route.request().url());
    return route.abort();
  });
  // An aborted outside request also fires requestfailed; it is already counted in `outside`.
  page.on('requestfailed', (r) => {
    if (!outside.includes(r.url())) failed.push(`${r.url()} ${r.failure()?.errorText}`);
  });
  await page.goto(origin + '/');
  const tag = page.locator('iiif-kasane');
  // The viewer shows the painted image as an <img> on its stage, and the manifest label in the About panel.
  const img = tag.locator('[data-iiif-stage] img');
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((e) => (e as HTMLImageElement).naturalWidth)).toBe(800);
  await expect(tag.getByText('Smoke test manifest').first()).toBeAttached();
  expect(errors).toEqual([]);
  expect(missing).toEqual([]);
  expect(outside).toEqual([]);
  expect(failed).toEqual([]);
});

test('waits for style.css before rendering the viewer (no unstyled flash)', async ({ page }) => {
  let releaseCss!: () => void;
  const cssRequested = new Promise<void>((resolve) => {
    void page.route('**/dist/style.css', async (route) => {
      resolve();
      await new Promise<void>((r) => {
        releaseCss = r;
      });
      await route.continue();
    });
  });

  await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  await cssRequested;

  // Give the module script time to connect the custom element; it must not render before style.css loads.
  await page.waitForTimeout(300);
  const tag = page.locator('iiif-kasane');
  await expect(tag.locator('[data-iiif-stage]')).toHaveCount(0);
  await expect(tag.locator('button')).toHaveCount(0);

  releaseCss();

  const img = tag.locator('[data-iiif-stage] img');
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((e) => (e as HTMLImageElement).naturalWidth)).toBe(800);
});

test('still renders if style.css fails to load', async ({ page }) => {
  await page.route('**/dist/style.css', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto(origin + '/');
  const tag = page.locator('iiif-kasane');
  await expect(tag.getByText('Smoke test manifest').first()).toBeAttached();
  await expect(tag.locator('button').first()).toBeAttached();
});

test('reuses an existing data-iiif-viewer-style link from the host page', async ({ page }) => {
  await page.goto(origin + '/with-style');
  const img = page.locator('iiif-kasane [data-iiif-stage] img');
  await expect(img).toBeVisible();
  await expect(page.locator('link[data-iiif-viewer-style]')).toHaveCount(1);
});

test('shows the Auth 2.0 prompt in Japanese when locale="ja"', async ({ page }) => {
  await page.goto(origin + '/auth-ja');
  const prompt = page.locator('iiif-kasane [data-auth-panel="prompt"]');
  await expect(prompt).toBeVisible();
  await expect(prompt).toContainText('ログインが必要です');
  await expect(prompt).toContainText('閲覧にはサインインが必要です。');
  await expect(prompt.getByRole('button', { name: 'ログインへ進む' })).toBeVisible();
});

test('shows the Auth 2.0 prompt in English when locale="en" and updates when locale changes to "ja"', async ({ page }) => {
  await page.goto(origin + '/auth-en');
  const tag = page.locator('iiif-kasane');
  const prompt = tag.locator('[data-auth-panel="prompt"]');
  await expect(prompt).toBeVisible();
  await expect(prompt).toContainText('Sign in required');
  await expect(prompt.getByRole('button', { name: 'Proceed to login' })).toBeVisible();

  await tag.evaluate((el) => el.setAttribute('locale', 'ja'));
  await expect(prompt).toContainText('ログインが必要です');
  await expect(prompt.getByRole('button', { name: 'ログインへ進む' })).toBeVisible();
});
