// 開発に使っていない機関の実 Manifest を Kasane 本番で開き、最初の Canvas が表示されるかを調べる（protocol.md）。
// 使い方: node real.cjs --in sample.tsv --out out-dir --shots shots-dir [--limit N]
const fs = require('fs');
const path = require('path');
const { launch, viewerUrl, snap, pool } = require('../lib.cjs');

const arg = (k, d) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const IN = arg('--in', path.join(__dirname, 'sample.tsv'));
const OUT = arg('--out', __dirname);
const SHOTS = arg('--shots');
const LIMIT = Number(arg('--limit', 0));
const MAX_WAIT_MS = 45000;
const VIEWER = arg('--viewer', 'kasane'); // protocol.md の「Mirador による切り分け」。既定は Kasane で、従来と同じ動作
const ORIGIN = VIEWER === 'mirador' ? 'https://projectmirador.org' : 'https://kasane.ldas.jp';
const pageUrl = (u) => (VIEWER === 'mirador' ? 'https://projectmirador.org/embed/?iiif-content=' + encodeURIComponent(u) : viewerUrl(u));
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(SHOTS, { recursive: true });

const first = (x) => (Array.isArray(x) ? x[0] : x);
const text = (l) => {
  if (l == null) return '';
  if (typeof l === 'string') return l;
  if (Array.isArray(l)) return text(l[0]);
  if (l['@value']) return String(l['@value']);
  const v = Object.values(l)[0];
  return text(v);
};
const noScheme = (u) => String(u || '').replace(/^https?:\/\//, '').replace(/\/$/, '');

// Manifest を Node から取り、版と最初の Canvas の中身を読む（ブラウザの CORS は受けない）
async function probe(url) {
  const r = { manifestStatus: null, acao: '', version: '', canvases: 0, label: '', bodyType: '', bodyId: '', serviceId: '', probeError: '' };
  try {
    const res = await fetch(url, { headers: { Origin: ORIGIN, Accept: 'application/json, application/ld+json' }, signal: AbortSignal.timeout(40000), redirect: 'follow' });
    r.manifestStatus = res.status;
    r.acao = res.headers.get('access-control-allow-origin') || '';
    if (!res.ok) return r;
    const d = JSON.parse(await res.text());
    const ctx = JSON.stringify(d['@context'] || '');
    r.version = /presentation\/4/.test(ctx) ? '4' : /presentation\/3/.test(ctx) ? '3' : /presentation\/2/.test(ctx) ? '2' : '?';
    r.label = text(d.label).slice(0, 80);
    if (r.version === '2') {
      const cs = (first(d.sequences) || {}).canvases || [];
      r.canvases = cs.length;
      const im = first((cs[0] || {}).images) || {};
      const b = im.resource || {};
      const s = first(b.service) || {};
      r.bodyType = String(b['@type'] || '');
      r.bodyId = b['@id'] || '';
      r.serviceId = s['@id'] || s.id || '';
    } else {
      const cs = d.items || [];
      r.canvases = cs.length;
      const an = first((first((cs[0] || {}).items) || {}).items) || {};
      let b = first(an.body) || {};
      if (b.type === 'Choice') b = first(b.items) || {};
      const s = first(b.service) || {};
      r.bodyType = String(b.type || '');
      r.bodyId = b.id || '';
      r.serviceId = s.id || s['@id'] || '';
    }
  } catch (e) { r.probeError = String(e.message || e).slice(0, 160); }
  return r;
}

// 主表示域（いちばん大きい描画要素）の画素のばらつきを調べる。真っ白・真っ黒の領域は 0 に近い
async function drawn(page, ctx) {
  const box = await page.evaluate(() => {
    const vis = [...document.querySelectorAll('canvas,img,video')].map((e) => ({ tag: e.tagName, r: e.getBoundingClientRect() }))
      .filter((x) => x.r.width > 200 && x.r.height > 200 && x.r.x >= 0 && x.r.y >= 0)
      .sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height);
    if (!vis.length) return null;
    const { x, y, width, height } = vis[0].r;
    return { tag: vis[0].tag, x, y, width: Math.min(width, 1500 - x), height: Math.min(height, 900 - y) };
  });
  if (!box) return { stddev: 0, box: null };
  const buf = await page.screenshot({ clip: { x: box.x, y: box.y, width: box.width, height: box.height } });
  const p = await ctx.newPage();
  const stddev = await p.evaluate(async (b64) => {
    const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
    const c = document.createElement('canvas'); c.width = 64; c.height = 64;
    const g = c.getContext('2d'); g.drawImage(im, 0, 0, 64, 64);
    const d = g.getImageData(0, 0, 64, 64).data; const v = [];
    for (let i = 0; i < d.length; i += 4) v.push(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    const m = v.reduce((a, x) => a + x, 0) / v.length;
    return Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / v.length);
  }, buf.toString('base64'));
  await p.close();
  return { stddev: Math.round(stddev * 10) / 10, box };
}

async function open(browser, url, info, shot) {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 }, locale: 'ja-JP' });
  const page = await ctx.newPage();
  const sv = noScheme(info.serviceId); const bd = noScheme(info.bodyId);
  const o = { imageOk: 0, imageBad: [], console: [], pageerror: [], mixed: 0, cors: 0, otherBad: [] };
  // 試運転で変更: URL の前方一致だと、バックスラッシュの正規化や別の配信先で取りこぼす。同じ host への応答で数える
  const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ''; } };
  const hosts = new Set([hostOf(info.serviceId), hostOf(info.bodyId)].filter(Boolean));
  const isTarget = (u) => hosts.has(hostOf(u));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/Mixed Content/i.test(t)) o.mixed++;
    if (/CORS|Access-Control-Allow-Origin/i.test(t)) o.cors++;
    if (o.console.length < 8) o.console.push(t.slice(0, 220));
  });
  page.on('pageerror', (e) => { if (o.pageerror.length < 5) o.pageerror.push(String(e.message || e).slice(0, 220)); });
  page.on('response', (r) => {
    const u = r.url();
    if (!isTarget(u)) { if (r.status() >= 400 && o.otherBad.length < 8) o.otherBad.push(r.status() + ' ' + u.slice(0, 140)); return; }
    if (r.status() >= 400) { if (o.imageBad.length < 8) o.imageBad.push(r.status() + ' ' + u.slice(0, 140)); return; }
    const ct = r.headers()['content-type'] || '';
    if (/^image\//.test(ct) || /octet-stream/.test(ct)) o.imageOk++;
  });
  page.on('requestfailed', (r) => { if (isTarget(r.url()) && o.imageBad.length < 8) o.imageBad.push('FAILED(' + (r.failure() && r.failure().errorText) + ') ' + r.url().slice(0, 140)); });
  let fatal = '';
  const t0 = Date.now();
  try {
    await page.goto(pageUrl(url), { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(6000);
    while (Date.now() - t0 < MAX_WAIT_MS && !(o.imageOk > 0 && !/読み込み中/.test(await page.evaluate(() => document.body.innerText)))) await page.waitForTimeout(1000);
    await page.waitForTimeout(3000); // タイルの描画が落ち着くまで
  } catch (e) { fatal = String(e.message || e).slice(0, 200); }
  let s = { text: '', pager: null, canvas: [] }; let d = { stddev: 0, box: null };
  try { s = await snap(page); d = await drawn(page, ctx); await page.screenshot({ path: shot }); } catch (e) { fatal = fatal || String(e.message || e).slice(0, 200); }
  await ctx.close();
  return {
    ms: Date.now() - t0, fatal, imageOk: o.imageOk, imageBad: o.imageBad, otherBad: o.otherBad, console: o.console, pageerror: o.pageerror,
    mixed: o.mixed, cors: o.cors, stddev: d.stddev, tag: d.box ? d.box.tag : '', pager: s.pager,
    labelShown: info.label ? s.text.includes(info.label.slice(0, 20)) : null, text: s.text.slice(0, 400),
  };
}

function verdict(i, v, minStd) {
  if (i.manifestStatus == null || i.manifestStatus >= 400) return ['FAIL', 'manifest-http'];
  if (i.probeError) return ['FAIL', 'manifest-parse'];
  if (v.imageOk > 0 && v.stddev >= minStd) return ['OK', ''];
  if (!i.acao) return ['FAIL', 'manifest-cors'];
  if (v.mixed > 0) return ['FAIL', 'mixed-content'];
  if (v.imageBad.length && v.imageOk === 0) return [ 'FAIL', v.cors > 0 ? 'image-cors' : 'image-http'];
  if (!i.serviceId && !i.bodyId) return ['FAIL', 'no-first-body'];
  if (!/image|video|sound|audio|model|dataset/i.test(i.bodyType)) return ['FAIL', 'nonconformant-body'];
  return ['FAIL', 'viewer-or-unknown'];
}

(async () => {
  const lines = fs.readFileSync(IN, 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t'));
  const rows = (LIMIT ? lines.slice(0, LIMIT) : lines).map(([host, source, manifest], k) => ({ host, source, manifest, k }));
  const minStd = Number(arg('--min-std', 3));
  const browser = await launch();
  const started = new Date().toISOString();
  const one = async (r, retry) => {
    const info = await probe(r.manifest);
    const v = await open(browser, r.manifest, info, path.join(SHOTS, `${String(r.k).padStart(3, '0')}${retry ? '-r' : ''}.png`));
    const [status, cause] = verdict(info, v, minStd);
    return { ...r, ...info, ...v, status, cause, retried: !!retry };
  };
  let res = await pool(rows, (r) => one(r, false), 4);
  // 一時的な失敗を除くため、失敗した行だけ 60 秒おいて 1 回だけ開き直す
  const bad = res.filter((x) => x.status !== 'OK');
  if (bad.length) {
    await new Promise((f) => setTimeout(f, 60000));
    const again = await pool(bad, (r) => one(r, true), 2);
    for (const a of again) { const k = res.findIndex((x) => x.k === a.k); a.firstAttempt = { status: res[k].status, cause: res[k].cause }; res[k] = a; }
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'raw.json'), JSON.stringify({ started, ended: new Date().toISOString(), minStd, res }, null, 1));
  const head = ['k', 'host', 'source', 'version', 'canvases', 'bodyType', 'status', 'cause', 'retried', 'imageOk', 'stddev', 'manifestStatus', 'acao', 'pager', 'labelShown', 'ms', 'manifest'];
  fs.writeFileSync(path.join(OUT, 'result.tsv'), [head.join('\t'), ...res.map((x) => head.map((h) => String(x[h] ?? '')).join('\t'))].join('\n') + '\n');
  const c = {}; for (const x of res) { const key = x.status + (x.cause ? ':' + x.cause : ''); c[key] = (c[key] || 0) + 1; }
  console.log(JSON.stringify(c));
})();
