// 共通の測定部品。Node.js (CommonJS)。Playwright は Kasane のリポジトリの node_modules から読む。
// 環境変数 PLAYWRIGHT_PATH で別の場所を指定できる。
const path = require('path');
const PW = process.env.PLAYWRIGHT_PATH || 'playwright';
const { chromium } = require(PW);

const KASANE = process.env.KASANE_BASE || 'https://kasane.ldas.jp/';
const viewerUrl = (u, lang = 'ja') => KASANE + lang + '/viewer/?iiif-content=' + encodeURIComponent(u);

async function launch() {
  // 音声・動画のコーデックが要るので、実の Chrome を使う
  return chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
}

// 1 回分の画面の状態を数える。条件はこの値（snap）に対して書く。
async function snap(page) {
  return page.evaluate(() => {
    const media = (el) => ({
      tag: el.tagName.toLowerCase(),
      src: el.currentSrc || el.src || '',
      readyState: el.readyState, duration: Number.isFinite(el.duration) ? el.duration : null,
      currentTime: el.currentTime, paused: el.paused, error: el.error ? el.error.code : null,
      tracks: [...el.querySelectorAll('track')].map((t) => ({ kind: t.kind, srclang: t.srclang, label: t.label, src: t.src })),
      textTracks: [...el.textTracks].map((t) => ({ kind: t.kind, language: t.language, label: t.label, mode: t.mode })),
    });
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const shapes = {};
    for (const t of ['rect', 'polygon', 'circle', 'path', 'ellipse', 'line', 'polyline']) {
      shapes[t] = [...document.querySelectorAll(t)].filter((e) => vis(e) && !e.closest('button')).length;
    }
    return {
      text: document.body.innerText,
      imgs: [...document.images].filter((i) => i.naturalWidth > 0 && vis(i)).map((i) => ({ src: i.currentSrc || i.src, w: i.naturalWidth })),
      imgsBroken: [...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.currentSrc || i.src),
      media: [...document.querySelectorAll('video,audio')].map(media),
      canvas: [...document.querySelectorAll('canvas')].filter(vis).map((c) => ({ w: c.width, h: c.height })),
      shapes,
      overlays: [...document.querySelectorAll('[data-annotation-id]')].map((e) => { const r = e.getBoundingClientRect(); return { id: e.getAttribute('data-annotation-id'), tag: e.tagName.toLowerCase(), title: e.getAttribute('title') || '', x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; }),
      overlayKids: document.querySelectorAll('[data-iiif-overlay] *').length,
      links: [...document.querySelectorAll('a[href]')].map((a) => ({ t: a.innerText.trim().slice(0, 60), h: a.href })).slice(0, 80),
      title: document.title,
      pager: (document.body.innerText.match(/\b(\d+)\s*\/\s*(\d+)\b/) || [])[0] || null,
    };
  });
}

const SKIP_TABS = ['推論', 'ほかの表示'];
async function tabLabels(page) {
  return page.evaluate(() => {
    const bar = [...document.querySelectorAll('div')].find((d) => d.className.toString().includes('overflow-x-auto') && d.className.toString().includes('border-b') && d.querySelector(':scope > button'));
    return bar ? [...bar.querySelectorAll(':scope > button')].map((b) => b.innerText.trim()) : [];
  });
}
async function clickTab(page, label) {
  await page.evaluate((label) => {
    const bar = [...document.querySelectorAll('div')].find((d) => d.className.toString().includes('overflow-x-auto') && d.className.toString().includes('border-b') && d.querySelector(':scope > button'));
    const b = bar && [...bar.querySelectorAll(':scope > button')].find((x) => x.innerText.trim() === label);
    if (b) b.click();
  }, label);
  await page.waitForTimeout(900);
}

// 開いて、全タブの文字と画面の状態を集める。
async function capture(browser, url, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 }, locale: 'ja-JP' });
  const page = await ctx.newPage();
  const errors = { console: [], pageerror: [], http: [] };
  page.on('console', (m) => { if (m.type() === 'error') errors.console.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errors.pageerror.push(String(e.message || e).slice(0, 300)));
  page.on('response', (r) => { if (r.status() >= 400) errors.http.push(r.status() + ' ' + r.url().slice(0, 200)); });
  page.on('requestfailed', (r) => { errors.http.push('FAILED(' + (r.failure() && r.failure().errorText) + ') ' + r.url().slice(0, 200)); });
  const requests = [];
  page.on('request', (r) => { const u = r.url(); if (/info\.json|\/full\/|\/\d+,\d+,\d+,\d+\/|\.(vtt|mp4|mp3|m4a|glb|gltf|obj|ply|splat)(\?|$)/i.test(u)) requests.push(u.slice(0, 200)); });
  const out = { url, errors, tabs: {}, loadMs: null, requests };
  const t0 = Date.now();
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    // 本文が出るまで最大 25 秒待つ。出たら描画が落ち着くまで少し待つ
    for (let i = 0; i < 50; i++) {
      const n = await page.evaluate(() => document.body.innerText.length);
      if (n > 80) break;
      await page.waitForTimeout(500);
    }
    out.loadMs = Date.now() - t0;
    await page.waitForTimeout(opts.settle || 5000);
    // 「読み込み中」の表示が消えるまで、最大 20 秒待つ（先方のサーバが遅いと、画像がまだ出ていない）
    for (let i = 0; i < 40; i++) {
      const loading = await page.evaluate(() => /読み込み中/.test(document.body.innerText));
      if (!loading) break;
      await page.waitForTimeout(500);
    }
    out.labels = await tabLabels(page);
    out.initial = await snap(page);
    if (opts.shot) await page.screenshot({ path: opts.shot });
    if (!opts.noTabs) {
      for (const l of out.labels) {
        if (SKIP_TABS.includes(l)) continue;
        await clickTab(page, l);
        const s = await snap(page);
        out.tabs[l] = { text: s.text, shapes: s.shapes, imgs: s.imgs.length, imgList: s.imgs.map((i) => i.src), overlayKids: s.overlayKids, links: s.links, media: s.media, canvas: s.canvas, overlays: s.overlays };
        if (opts.shot && opts.shotTabs) await page.screenshot({ path: opts.shot.replace(/\.png$/, '-' + l + '.png') });
      }
    }
    if (opts.after) out.after = await opts.after(page, out);
  } catch (e) {
    out.fatal = String(e.message || e).slice(0, 300);
  }
  out.errors = errors;
  await ctx.close();
  return out;
}

// 同時に開くのは最大 4 ページ
async function pool(items, worker, n = 4) {
  const res = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const k = i++; res[k] = await worker(items[k], k); }
  }));
  return res;
}

module.exports = { chromium, KASANE, viewerUrl, launch, snap, capture, pool, tabLabels, clickTab, SKIP_TABS };
