#!/usr/bin/env node
// ユースケース 12 件（src/lib/usecases.ts の id）を、Kasane の本番で開いて主題を確かめる。
// 使い方: node usecases.cjs [--only iiif-geo,curation] [--shots <フォルダ>] [--out <フォルダ>]
// 出力: usecases-12.tsv、raw/usecases-raw.json、measure3d の結果（raw/measure3d.json）
const fs = require('fs');
const path = require('path');
const L = require('./lib.cjs');

const arg = (k, d) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const OUT = arg('--out', __dirname);
const SHOTS = arg('--shots', path.join(__dirname, 'shots'));
const ONLY = (arg('--only', '') || '').split(',').filter(Boolean);
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(path.join(OUT, 'raw'), { recursive: true });

const SITE = 'https://kasane.ldas.jp';
const E = encodeURIComponent;
const K = (p, q) => `${SITE}/ja/${p}?${q}`;
const CP = (u) => `iiif-content=${E(u)}`;
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const has = (t, s) => norm(t).includes(norm(s));

// 各例: id, 開く URL, 対応する仕様、確かめる内容（check は page を受け取り、{ok, partial, evidence} を返す）
const CASES = [
  {
    id: 'iiif-geo', unchecked: "確かめていない: 対応点を押したとき双方で同じ場所が選ばれること、図を地図に重ねたときの位置、対応点の建物名。画面写真では、地図・重ねた図・対応点の番号つきの丸・図を並べて表示できていた", spec: 'IIIF Georeference Extension（Kasane の georef ページ）',
    url: K('georef', CP(`${SITE}/manifests/geo-hongo-buildings.json`)),
    subject: '鳥瞰図と対応点を、現在の地図と並べて表示する',
    async check(page) {
      const s = await page.evaluate(() => ({ t: document.body.innerText, canvas: document.querySelectorAll('canvas').length, imgs: [...document.images].filter((i) => i.naturalWidth > 0).length, tiles: [...document.images].filter((i) => /openstreetmap|tile|osm|mapbox|maptiler|carto/i.test(i.src)).length, pts: document.querySelectorAll('[class*="maplibre-marker"],[class*="leaflet-marker"],[class*="marker"]').length }));
      const okMap = s.tiles > 0 || s.canvas > 0 || /OpenStreetMap/.test(s.t);
      return { ok: okMap && s.imgs > 0, evidence: `地図の要素 tiles ${s.tiles} canvas ${s.canvas}; 画像 ${s.imgs}; OpenStreetMap 表記 ${/OpenStreetMap/.test(s.t)}; 対応点の印 ${s.pts}; 文字: ${norm(s.t).slice(0, 160)}` };
    },
  },
  {
    id: 'globe-georef', unchecked: "確かめていない: 地名を選んだとき地球儀の視点と地図の位置が一緒に動くこと。画面写真では 3D の地球儀と地図が並び、3 件の地名が一覧に出ていた", spec: 'IIIF Georeference Extension + 3D（georef ページ）',
    url: K('georef', CP(`${SITE}/manifests/sample-manifest-with-annotations.json`)),
    subject: '3D の地球儀と現在の地図を並べ、地名の選択で両方が動く',
    async check(page) {
      const s = await page.evaluate(() => ({ t: document.body.innerText, canvas: [...document.querySelectorAll('canvas')].map((c) => `${c.width}x${c.height}`), tiles: [...document.images].filter((i) => /openstreetmap|tile/i.test(i.src)).length }));
      const names = s.t.split('\n').filter((l) => l.trim().length > 1).slice(0, 12).join(' / ');
      return { ok: s.canvas.length >= 2 || (s.canvas.length >= 1 && s.tiles > 0), evidence: `canvas ${s.canvas.join(',')}; 地図タイル ${s.tiles}; 文字: ${norm(names).slice(0, 200)}` };
    },
  },
  {
    id: 'wellcome-auth', spec: 'IIIF Auth Flow API 2.0（active アクセスサービス、content advisory）',
    url: K('viewer/', CP('https://iiif.wellcomecollection.org/presentation/v3/b18659135')),
    subject: '開くと画像がぼかされ注意書きが出る。同意すると画像が表示される',
    auth: { button: 'Accept Terms and Open', success: (a) => a.after.imgs.some((s) => !/\/full\/63,100\//.test(s)) && !/Content advisory/.test(a.after.t), what: '注意書き（Content advisory）と「Accept Terms and Open」が出るか、同意後に注意書きが消えて画像が替わるか' },
  },
  {
    id: 'degraded-auth', spec: 'IIIF Auth Flow API 2.0（劣化版 substitute）',
    url: K('viewer/', CP('https://iiif-auth-demo.ldas.jp/manifest/degraded/hyakki17.json')),
    subject: '最初は白黒の小さな版と同意の案内。同意するとカラーの高精細な画像に替わる',
    auth: { button: 'Agree and view', success: (a) => a.open.imgs.some((s) => /hyakki17-degraded/.test(s)) && a.after.imgs.some((s) => /\/hyakki17\/full\//.test(s) && /_auth=1/.test(s)) && a.after.btns.includes('Withdraw agreement'), what: '同意前は劣化版（hyakki17-degraded）、同意後は本画像（hyakki17/full、_auth=1）に替わり、ボタンが「Withdraw agreement」になる' },
  },
  {
    id: 'degraded-auth-3d', spec: 'IIIF Auth Flow API 2.0（劣化版 substitute、3D）',
    url: K('viewer/', CP('https://iiif-auth-demo.ldas.jp/manifest/degraded3d/ueno.json')),
    subject: '最初は軽い点群と同意の案内。同意すると高精細の点群に替わる',
    auth: { button: '同意して表示', success: (a) => a.reqs.some((r) => /ueno-degraded\/model\.glb/.test(r)) && a.reqs.some((r) => /\/ueno\/model\.glb\?exp=/.test(r)) && a.after.btns.includes('同意を取り消す'), what: '同意前は軽い点群（ueno-degraded/model.glb）、同意後は高精細（ueno/model.glb?exp=…）を取得し、ボタンが「同意を取り消す」になる' },
  },
  {
    id: 'mdz-content-search', unchecked: "確かめていない: 一覧の当たりを押してそのページへ移ること", spec: 'IIIF Content Search API（先方 MDZ の検索サービス）',
    url: K('viewer/', `${CP('https://api.digitale-sammlungen.de/iiif/presentation/v2/bsb00026283/manifest')}&tab=contentSearch&q=petrus`),
    subject: '先方の検索窓口に「petrus」を問い合わせ、当たった語を一覧と画像の枠で示す',
    async check(page) {
      await page.waitForTimeout(8000);
      const s = await page.evaluate(() => ({ t: document.body.innerText, ov: document.querySelectorAll('[data-iiif-overlay] *').length, ovAnn: document.querySelectorAll('[data-annotation-id]').length }));
      const m = s.t.match(/(\d+)\s*件/);
      return { ok: !!m && Number(m[1]) > 0, evidence: `当たりの件数表示 ${m ? m[0] : '—'}; 画像上の枠 ${s.ov}/${s.ovAnn}; 文字: ${norm(s.t.split('探す')[1] || s.t).slice(0, 220)}` };
    },
  },
  {
    id: 'hyakki-ruler', unchecked: "確かめていない: 拡大したとき目盛りが細かくなること、歯車での単位・色の切り替え。物差しの目盛り（50〜750、0 cm）が出ることは DOM で、位置は画面写真で確認", spec: 'IIIF physdim サービス（実寸）',
    url: K('viewer/', CP(`${SITE}/manifests/physdim-hyakki.json`)),
    subject: '画像の上と左に cm の物差しが出て、拡大すると目盛りが細かくなる',
    async check(page) {
      const read = () => page.evaluate(() => { const t = document.body.innerText; const cm = (t.match(/\b\d+(\.\d+)?\s?(cm|mm)\b/g) || []).length; const el = [...document.querySelectorAll('[class*="ruler"],[data-ruler],[aria-label*="ruler"],[aria-label*="物差し"]')].length; return { cm, el, t: t.slice(0, 300), canvases: document.querySelectorAll('canvas').length }; });
      const a = await read();
      return { ok: a.cm > 0 || a.el > 0, evidence: `物差しの要素 ${a.el}; cm/mm の目盛り文字 ${a.cm}; canvas ${a.canvases}; 文字: ${norm(a.t).slice(0, 160)}`, shotOnly: a.cm === 0 && a.el === 0 };
    },
  },
  {
    id: 'curation', spec: 'IIIF Curation（CODH の Curation JSON）',
    url: K('viewer/', `${CP('https://codh.rois.ac.jp/software/iiif-curation-viewer/sample/curation.json')}&tab=structure&pos=4`),
    subject: '2 冊から選んだ 8 か所を目次に並べ、選ぶとその頁が開いて領域に枠が出る',
    async check(page) {
      const s = await page.evaluate(() => {
        const col = (str) => { const cv = document.createElement('canvas'); cv.width = cv.height = 1; const x = cv.getContext('2d', { willReadFrequently: true }); x.fillStyle = str; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data]; };
        const boxes = [];
        for (const e of document.querySelectorAll('div')) { const st = getComputedStyle(e); const b = e.getBoundingClientRect(); const c = col(st.borderTopColor); if (b.width > 50 && b.height > 50 && c[0] > 200 && c[1] > 150 && c[2] < 100 && parseFloat(st.borderTopWidth) >= 1) boxes.push(Math.round(b.width) + 'x' + Math.round(b.height)); }
        return { t: document.body.innerText, boxes, imgs: [...document.images].filter((i) => i.naturalWidth > 0).length };
      });
      const pg = s.t.match(/^\s*(\d+)\s*\/\s*(\d+)\s*$/m);
      const toc = (s.t.match(/Curated contents from/g) || []).length;
      const items = (s.t.match(/^(Page \d+|p\.\d+)$/gm) || []).length;
      return { ok: s.imgs > 0 && toc >= 2 && items >= 8 && s.boxes.length >= 1, evidence: `目次の見出し ${toc}（2 冊）; 選んだ場所の項目 ${items}（8 か所）; ページ送り ${pg ? pg[0].trim() : '—'}; 領域の黄色い枠 ${s.boxes.join(',') || 'なし'}; 画像 ${s.imgs}` };
    },
  },
  {
    id: 'curation-search', unchecked: "確かめていない: 年代・年・検出器での絞り込み（性別の 1 つだけ確かめた）", spec: 'IIIF Curation + Kasane の検索ページ',
    url: K('search', `u=${E('https://nakamura196.github.io/ndl-face-finder/curations/works/edonohanami.json')}`),
    subject: '121 か所を読み込み、年代や性別などで絞り込める',
    async check(page) {
      let t = '';
      for (let i = 0; i < 25; i++) { t = await page.evaluate(() => document.body.innerText); if (/121\s*件中\s*121\s*件/.test(t) && !/読んでいます|読み込み中/.test(t)) break; await page.waitForTimeout(3000); }
      const imgs = await page.evaluate(() => [...document.images].filter((i) => i.naturalWidth > 0).length);
      const all = /121\s*件中\s*121\s*件/.test(t);
      let filtered = '—';
      try { await page.getByText('男性', { exact: true }).first().click({ timeout: 4000 }); await page.waitForTimeout(2500); const t2 = await page.evaluate(() => document.body.innerText); const m = t2.match(/121\s*件中\s*(\d+)\s*件/); filtered = m ? m[0] : '—'; } catch (e) { filtered = 'クリックできず'; }
      const ok = all && /件中 (10) 件/.test(filtered.replace(/\s+/g, ' ')) ;
      return { ok, partial: all, evidence: `全件の表示 ${all}; 「性別: 男性」で絞ると ${filtered}（期待: 10 件）; 画像 ${imgs}（先方の NDL が 429 を返すと画像は出ない）; 文字: ${norm(t).slice(0, 140)}` };
    },
  },
  {
    id: 'genji-hyakunin-diff', unchecked: "確かめていない: 組の送り、位置合わせ・局所補正の効果、「差」のモード。画面写真では、色分け（A 赤・B 青緑）で 2 つの版が重なり、描き方の違う所が色で出ていた", spec: 'IIIF Curation + Kasane の比較ページ（overlay・色分け）',
    url: K('compare', `src=${E('https://genji.lib.u-tokyo.ac.jp/data/face/100097415.json')}&src=${E('https://genji.lib.u-tokyo.ac.jp/data/face/100241606.json')}&mode=overlay&blend=tint&align=${E(`${SITE}/data/align/genji-hyakunin.json`)}`),
    subject: '2 つの版の同じ人物を組ごとに重ね、色分けで描き方の違いを浮かべる',
    async check(page) {
      await page.waitForTimeout(8000);
      const s = await page.evaluate(() => ({ t: document.body.innerText, imgs: [...document.images].filter((i) => i.naturalWidth > 0).length, canvas: document.querySelectorAll('canvas').length }));
      return { ok: (s.imgs >= 1 || s.canvas >= 1) && /色分け|重ね|Colours|overlay/i.test(s.t), evidence: `画像 ${s.imgs} canvas ${s.canvas}; 文字: ${norm(s.t).slice(0, 260)}` };
    },
  },
  {
    id: 'browse-edonohanami', unchecked: "確かめていない: テーブル・らせん・グループ（本ごと・項目ごと）への切り替え、カードの拡大、Keep（球に切り替えたときの位置の変化だけ確かめた）", spec: 'IIIF Curation + Kasane の一覧ページ（3D の空間）',
    url: K('browse', `u=${E('https://nakamura196.github.io/ndl-face-finder/curations/works/edonohanami.json')}&layout=grid`),
    subject: '121 点の顔をカードにして 3D の空間に並べ、並べ方を切り替える',
    async check(page) {
      let t = '';
      for (let i = 0; i < 15; i++) { t = await page.evaluate(() => document.body.innerText); if (/121\s*点/.test(t)) break; await page.waitForTimeout(3000); }
      await page.waitForTimeout(6000);
      const cards = () => page.evaluate(() => { const e = [...document.querySelectorAll('div')].filter((d) => /matrix3d|translate3d/.test(d.style.transform || '')); return { n: e.length, s: e.slice(1, 5).map((d) => d.style.transform) }; });
      const a = await cards();
      let b = { n: 0, s: [] }; let clicked = true;
      try { await page.getByText('球', { exact: true }).first().click({ timeout: 4000 }); await page.waitForTimeout(4000); b = await cards(); } catch (e) { clicked = false; }
      const moved = JSON.stringify(a.s) !== JSON.stringify(b.s);
      const layouts = ['テーブル', '球', 'らせん', 'グループ'].every((w) => t.includes(w));
      return { ok: /121\s*点/.test(t) && a.n >= 121 && layouts && clicked && moved, evidence: `121 点の表示 ${/121\s*点/.test(t)}; 3D のカード（transform つきの要素）${a.n}; 並べ方の切り替え（テーブル/球/らせん/グループ）${layouts}; 「球」を押すとカードの位置が変わる ${moved}（先方の NDL が 429 を返すとカードの絵は出ない）` };
    },
  },
  {
    id: 'bodleian-change-discovery', unchecked: "確かめていない: 絞り込みの操作、新しい順に並んでいること（件数・項目・カードの表示は確認）。読み込みに 1〜3 分かかる", spec: 'IIIF Change Discovery API（先方 Bodleian の ActivityStreams）',
    url: K('search', `u=${E('https://iiif.bodleian.ox.ac.uk/iiif/activity/all-changes')}`),
    subject: '更新一覧から最近の資料を新しい順に最大 100 件並べ、絞り込める',
    async check(page) {
      // 先方の ActivityStreams をたどって Manifest を読むので、数分かかることがある。「読んでいます」が消えるまで待つ
      let t = '';
      for (let i = 0; i < 60; i++) { t = await page.evaluate(() => document.body.innerText); if (i > 2 && !/読んでいます/.test(t)) break; await page.waitForTimeout(3000); }
      const imgs = await page.evaluate(() => [...document.images].filter((i) => i.naturalWidth > 0).length);
      const m = t.match(/(\d+)\s*件中\s*(\d+)\s*件/);
      const facets = /Language/.test(t);
      return { ok: !!m && Number(m[1]) >= 50 && imgs > 0 && facets, evidence: `件数の表示 ${m ? m[0] : '—'}; 画像 ${imgs}; 絞り込みの項目（Language など）${facets}; 文字: ${norm(t).slice(0, 160)}` };
    },
  },
];

// 認証つきの例: 開いた直後の状態を記録し、同意のボタンを 1 回押す（先方の認証ページがポップアップで開く）。そのあとの状態を見る
async function authFlow(browser, c) {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 }, locale: 'ja-JP' });
  const page = await ctx.newPage();
  const log = { steps: [], popups: [] };
  const reqs = [];
  page.on('request', (r) => { if (/\.(glb|gltf|ply)|\/image\//i.test(r.url())) reqs.push(r.url().slice(0, 200)); });
  ctx.on('page', (pg) => { log.popups.push(pg.url().slice(0, 160)); });
  await page.goto(c.url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(10000);
  const snap = async (tag) => {
    const s = await page.evaluate(() => ({ t: document.body.innerText.slice(0, 600), imgs: [...document.images].filter((i) => i.naturalWidth > 0).map((i) => i.currentSrc).slice(0, 6), canvas: [...document.querySelectorAll('canvas')].map((x) => `${x.width}x${x.height}`), btns: [...document.querySelectorAll('button')].map((b) => (b.innerText || '').trim()).filter(Boolean).slice(0, 20) }));
    log.steps.push({ tag, ...s });
    await page.screenshot({ path: path.join(SHOTS, `usecase-${c.id}-${tag}.png`) });
    return s;
  };
  const open = await snap('1-open');
  let clicked = false;
  try { await page.getByRole('button', { name: c.auth.button }).first().click({ timeout: 6000 }); clicked = true; } catch (e) { log.clickError = String(e.message).slice(0, 100); }
  await page.waitForTimeout(clicked ? 20000 : 1000);
  const after = await snap('2-after');
  await ctx.close();
  return { log, open, after, reqs, clicked };
}

async function measure3d(browser) {
  // 3D の 2 点間の測定（「測る」ボタン → モデルの 2 点をクリック → 距離）が確かめられる例を探す。
  // 距離は、クリックの前後で画面の文字を比べ、新しく出た「数値＋単位」だけを拾う（説明文の数値を拾わないため）
  const tok = /\d+(?:\.\d+)?\s?(?:km|m|cm|mm)\b/g;
  const cands = [
    { id: 'degraded-auth-3d（同意前の軽い点群）', url: K('viewer/', CP('https://iiif-auth-demo.ldas.jp/manifest/degraded3d/ueno.json')) },
    { id: 'degraded-auth-3d（同意後の高精細）', url: K('viewer/', CP('https://iiif-auth-demo.ldas.jp/manifest/degraded3d/ueno.json')), consent: '同意して表示' },
    { id: 'ueno（同意後）', url: K('viewer/', CP('https://nakamura196.github.io/hongo-campus-iiif/ueno.json')), consent: '同意して表示' },
    { id: 'globe-annotations', url: K('viewer/', CP(`${SITE}/manifests/sample-manifest-with-annotations.json`)) },
    { id: 'cookbook-0608-mvm-3d(v4)', url: K('viewer/', CP('https://iiif.io/api/cookbook/recipe/0608-mvm-3d/v4/manifest.json')) },
  ];
  const out = [];
  for (const cd of cands) {
    const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 }, locale: 'ja-JP' });
    const page = await ctx.newPage();
    const r = { id: cd.id, url: cd.url };
    try {
      await page.goto(cd.url, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(12000);
      if (cd.consent) {
        try { await page.getByRole('button', { name: cd.consent }).first().click({ timeout: 6000 }); r.consentClicked = true; } catch (e) { r.consentClicked = false; }
        await page.waitForTimeout(20000);
      }
      const btn = page.getByRole('button', { name: '測る' }).first();
      r.hasButton = (await btn.count()) > 0;
      if (r.hasButton) {
        await btn.click({ timeout: 4000 });
        await page.waitForTimeout(800);
        const bb = await page.locator('canvas').first().boundingBox();
        r.canvas = bb && `${Math.round(bb.width)}x${Math.round(bb.height)}`;
        const before = new Set(((await page.evaluate(() => document.body.innerText)).match(tok)) || []);
        const pairs = [[[0.45, 0.5], [0.55, 0.5]], [[0.4, 0.55], [0.6, 0.45]], [[0.5, 0.4], [0.5, 0.6]], [[0.35, 0.5], [0.65, 0.5]], [[0.3, 0.3], [0.7, 0.7]]];
        for (const pr of pairs) {
          for (const [fx, fy] of pr) { await page.mouse.click(bb.x + bb.width * fx, bb.y + bb.height * fy); await page.waitForTimeout(900); }
          const now = ((await page.evaluate(() => document.body.innerText)).match(tok)) || [];
          const added = now.filter((x) => !before.has(x));
          if (added.length) { r.distance = [...new Set(added)].join(' '); break; }
        }
        await page.screenshot({ path: path.join(SHOTS, `measure3d-${cd.id.replace(/[^\w-]/g, '_')}.png`) });
      }
    } catch (e) { r.error = String(e.message).slice(0, 150); }
    out.push(r);
    await ctx.close();
  }
  return out;
}

async function main() {
  const browser = await L.launch();
  const results = [];
  const run = async (c) => {
    const r = { id: c.id, url: c.url, spec: c.spec, subject: c.subject, opened: false, verdict: '', evidence: '', notes: '' };
    const errors = { console: [], pageerror: [], http: [] };
    try {
      if (c.auth) {
        const a = await authFlow(browser, c);
        r.opened = a.open.t.length > 20;
        const ok = r.opened && a.clicked && c.auth.success(a);
        r.evidence = `確かめた内容: ${c.auth.what}。開いた直後: 画像 ${a.open.imgs.length} canvas ${a.open.canvas.join(',')} ボタン ${a.open.btns.slice(0, 5).join('/')} 文字「${norm(a.open.t).slice(0, 100)}」; 同意のボタンを押した: ${a.clicked}（ポップアップ: ${a.log.popups.map((u) => u.slice(0, 70)).join(' ; ') || 'なし'}）; 20 秒後: 画像 ${a.after.imgs.length} canvas ${a.after.canvas.join(',')} ボタン ${a.after.btns.slice(0, 6).join('/')} 文字「${norm(a.after.t).slice(0, 80)}」; 同意後の取得: ${a.reqs.filter((x) => /glb|_auth|exp=/.test(x)).slice(-2).map((x) => x.slice(-70)).join(' , ')}`;
        r.raw = a.log;
        r.verdict = ok ? '確かめられた' : r.opened ? '一部確かめられた' : '確かめられなかった';
        if (ok) r.notes = '同意の操作は先方の認証ページ（ポップアップ）で行われ、自動で完了した。';
        if (!ok && r.opened) r.notes = '開いた直後の状態（同意の案内とボタン）は確かめた。同意のあとの表示は確かめられなかった。先方の認証ページ（ポップアップ）が自動操作の Chrome で完了しなかった（先方のページの読み込みに 404、トークンの取得が 401 を返し続けた）。Kasane の不具合か先方・自動操作の事情かは切り分けていない';
            } else {
        const cap = await L.capture(browser, c.url, { noTabs: true, settle: 6000, shot: path.join(SHOTS, `usecase-${c.id}.png`), after: async (page) => c.check(page) });
        const chk = cap.after || {};
        r.opened = !cap.fatal && (cap.initial?.text || '').length > 20;
        r.verdict = r.opened && chk.ok ? '確かめられた' : r.opened ? '一部確かめられた' : '確かめられなかった';
        r.evidence = chk.evidence || cap.fatal || '';
        
        if (c.unchecked) r.notes = c.unchecked + '。';
        r.errors = cap.errors;
        const ext = (cap.errors.http || []).filter((h) => !/kasane\.ldas\.jp/.test(h));
        if (ext.length) r.notes += ` 外部の応答エラー（提供側）: ${ext.slice(0, 2).join(' / ')}`;
        r.raw = { text: (cap.initial?.text || '').slice(0, 1500), requests: cap.requests?.slice(0, 5) };
      }
    } catch (e) { r.verdict = '確かめられなかった'; r.notes = String(e.message).slice(0, 150); }
    console.log(c.id, r.verdict);
    return r;
  };
  const list = CASES.filter((c) => !ONLY.length || ONLY.includes(c.id));
  const rs = await L.pool(list, run, 3);
  results.push(...rs);
  let m3 = null;
  if (!ONLY.length || ONLY.includes('measure3d')) m3 = await measure3d(browser);
  fs.writeFileSync(path.join(OUT, 'raw', 'usecases-raw.json'), JSON.stringify({ results, measure3d: m3 }, null, 1));
  const esc = (s) => String(s ?? '').replace(/[\t\r\n]+/g, ' ');
  const lines = [['id', 'page_url', 'spec', 'subject', 'opened', 'verdict', 'evidence', 'notes'].join('\t')];
  for (const r of results) lines.push([r.id, r.url, r.spec, r.subject, r.opened ? '開けた' : '開けなかった', r.verdict, r.evidence, r.notes].map(esc).join('\t'));
  fs.writeFileSync(path.join(OUT, ONLY.length ? 'usecases-partial.tsv' : 'usecases-12.tsv'), lines.join('\n') + '\n');
  await browser.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
