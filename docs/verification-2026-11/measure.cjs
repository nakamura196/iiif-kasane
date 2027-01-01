#!/usr/bin/env node
// Cookbook 75 行を Kasane の本番で測る。使い方:
//   node measure.cjs [--only 0001,0002] [--shots <画面写真のフォルダ>] [--out <出力フォルダ>]
// 出力: cookbook-75.tsv、raw/cookbook-raw.json、run-info.json（日時・版・環境）
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const L = require('./lib.cjs');
const K = require('./conditions.cjs');

const arg = (k, d) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const HERE = __dirname;
const OUT = arg('--out', HERE);
const SHOTS = arg('--shots', path.join(__dirname, 'shots'));
const ONLY = (arg('--only', '') || '').split(',').filter(Boolean);
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(path.join(OUT, 'raw'), { recursive: true });

const rows = require('./recipes.json').filter((r) => !ONLY.length || ONLY.some((o) => r.recipe.startsWith(o)));

async function getJson(u) {
  try { const r = await fetch(u); if (!r.ok) return null; return await r.json(); } catch (e) { return null; }
}
const stripHtml = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

async function envInfo(browser) {
  const info = { measuredAt: new Date().toISOString(), measuredAtLocal: new Date().toString(), node: process.version, chrome: browser.version(), playwright: require(process.env.PLAYWRIGHT_PATH ? process.env.PLAYWRIGHT_PATH + '/package.json' : 'playwright/package.json').version, os: `${process.platform} ${require('os').release()}` };
  try {
    const r = await fetch(L.KASANE + 'ja/viewer/');
    info.kasaneHeaders = { status: r.status, 'last-modified': r.headers.get('last-modified'), etag: r.headers.get('etag'), server: r.headers.get('server'), date: r.headers.get('date') };
  } catch (e) { info.kasaneHeaders = String(e); }
  try {
    const out = execFileSync('gh', ['api', 'repos/nakamura196/iiif-kasane/deployments?environment=github-pages&per_page=1', '--jq', '.[0]|{sha,created_at}'], { encoding: 'utf8' });
    info.githubPagesDeployment = JSON.parse(out);
  } catch (e) { info.githubPagesDeployment = '取得できず（gh が無い、または権限なし）'; }
  return info;
}

async function main() {
  const browser = await L.launch();
  const info = await envInfo(browser);
  console.log('env', JSON.stringify(info));
  const items = [];
  for (const r of rows) {
    const mans = await Promise.all(r.urls.map((u) => (typeof u === 'string' ? getJson(u) : null)));
    r.urls.forEach((u, i) => items.push({ r, i, u, m: mans[i], allM: mans }));
  }
  const results = await L.pool(items, async (it) => {
    const { r, i, u, m } = it;
    const kurl = typeof u === 'string' ? L.viewerUrl(u) : u.raw;
    const shot = path.join(SHOTS, `${r.recipe}-${r.api}-${i}.png`);
    const hook = K.HOOKS[r.recipe];
    const after = async (page, c) => {
      const a = {};
      try {
        // 動画・音声の再生を 1 回始め、3 秒後の位置を見る
        a.media = await page.evaluate(async () => {
          const els = [...document.querySelectorAll('video,audio')];
          for (const e of els) { e.muted = true; try { await e.play(); } catch (err) { /* 再生できない */ } }
          await new Promise((res) => setTimeout(res, 3000));
          return els.map((e) => ({ tag: e.tagName.toLowerCase(), currentTime: e.currentTime, paused: e.paused, error: e.error ? e.error.code : null, readyState: e.readyState }));
        });
      } catch (e) { a.mediaError = String(e.message).slice(0, 100); }
      if (hook) {
        try { Object.assign(a, await hook(page, c, m, { clickTab: L.clickTab }, i)); } catch (e) { a.hookError = String(e.message).slice(0, 200); }
      }
      try { await page.screenshot({ path: shot.replace('.png', '-after.png') }); } catch (e) { /* 写真が撮れなくても続ける */ }
      return a;
    };
    const c = await L.capture(browser, kurl, { shot, after });
    // 参照先（注釈ページなど）の中身
    let ref = null;
    if (typeof u === 'string' && /0269|0306/.test(r.recipe)) {
      const ap = await getJson(u.replace('manifest.json', 'annotationpage.json'));
      const body = ap && ap.items && ap.items[0] && ap.items[0].body;
      const b = Array.isArray(body) ? body.find((x) => x.value) : body;
      ref = { text: stripHtml(b && b.value) };
    }
    if (typeof u === 'string' && /0309/.test(r.recipe)) {
      const ac = await getJson(u.replace('manifest.json', 'anno_coll.json'));
      ref = { label: ac && Object.values(ac.label || {}).flat()[0] };
    }
    // 画像が出ないとき、Manifest の画像を先方に直接問い合わせ、提供側の不具合かを確かめる
    if (m && (c.initial?.imgs || []).length === 0 && typeof u === 'string') {
      c.providerCheck = [];
      for (const b of K.paintingBodiesOf(m).filter((x) => x.type === 'Image').slice(0, 2)) {
        try { const rr = await fetch(b.id, { method: 'HEAD' }); if (rr.status >= 400) c.providerCheck.push(`${rr.status} ${b.id.slice(0, 160)}`); } catch (e) { c.providerCheck.push(`FAILED ${b.id.slice(0, 160)}`); }
      }
    }
    let conds;
    try { conds = K.conditionsFor({ recipe: r.recipe, api: r.api, idx: i, c, m, ref, urls: it.allM }); }
    catch (e) { conds = [{ level: 'base', name: '条件の評価でエラー', pass: false, detail: String(e.message).slice(0, 150) }]; }
    const verdict = K.verdictOf(conds);
    console.log(r.recipe, r.api, i, verdict);
    return { recipe: r.recipe, api: r.api, idx: i, url: typeof u === 'string' ? u : u.raw, kasane: kurl, verdict, conds, capture: c, ref };
  }, 4);

  fs.writeFileSync(path.join(OUT, 'raw', 'cookbook-raw.json'), JSON.stringify(results, null, 1));
  fs.writeFileSync(path.join(OUT, 'run-info.json'), JSON.stringify({ ...info, shots: SHOTS, rowsMeasured: rows.length, urlsMeasured: items.length }, null, 1));

  // TSV
  const esc = (s) => String(s ?? '').replace(/[\t\r\n]+/g, ' ');
  const head = ['recipe', 'api_version', 'title', 'subject', 'urls', 'verdict', 'evidence', 'notes'];
  const lines = [head.join('\t')];
  for (const r of rows) {
    const rs = results.filter((x) => x.recipe === r.recipe && x.api === r.api).sort((a, b) => a.idx - b.idx);
    const verdict = rs.map((x) => x.verdict).reduce((a, b) => (K.RANK[a] <= K.RANK[b] ? a : b));
    const multi = rs.length > 1;
    const ev = rs.map((x) => (multi ? `[${x.idx + 1}/${rs.length} ${path.basename(x.url)} → ${x.verdict}] ` : '') + x.conds.map((c) => `${c.level === 'base' ? '基本' : '主題'}${c.pass ? '○' : '×'} ${c.name}${c.detail ? '（' + String(c.detail).slice(0, 110) + '）' : ''}`).join('; ')).join(' || ');
    const notes = [];
    for (const x of rs) {
      const pf = K.providerFaults(x.capture);
      if (pf.length) notes.push(`提供側: ${pf.slice(0, 2).join(' / ')}`);
      const e = x.capture.errors;
      if (e.console.length || e.pageerror.length) notes.push(`${multi ? '[' + (x.idx + 1) + '] ' : ''}ページのエラー console ${e.console.length} 件 pageerror ${e.pageerror.length} 件: ${(e.pageerror[0] || e.console[0] || '').slice(0, 120)}`);
      if (x.capture.fatal) notes.push('開けない: ' + x.capture.fatal);
      if (x.capture.after && x.capture.after.hookError) notes.push('操作でエラー: ' + x.capture.after.hookError);
    }
    lines.push([r.recipe, r.api, r.title, K.SUBJECTS[r.recipe] || '', r.urls.map((u) => (typeof u === 'string' ? u : u.raw)).join(' '), verdict, ev, [...new Set(notes)].join(' | ')].map(esc).join('\t'));
  }
  fs.writeFileSync(path.join(OUT, ONLY.length ? 'cookbook-partial.tsv' : 'cookbook-75.tsv'), lines.join('\n') + '\n');
  await browser.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
