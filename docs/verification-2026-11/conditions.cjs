// レシピごとの主題と、主題の機能が画面に現れるかの条件。判定の基準は criteria.md。
// 条件は base（資料が表示される）と core（主題が現れる）の 2 種類。
// ここに書いた条件は、本測定の前に固定した。測定のあとで変えない（変えた場合は summary.md に前後の判定を書く）。

const B = (name, pass, detail = '') => ({ level: 'base', name, pass: !!pass, detail: String(detail ?? '') });
const C = (name, pass, detail = '') => ({ level: 'core', name, pass: !!pass, detail: String(detail ?? '') });

const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const vals = (lm) => Object.values(lm || {}).flat().map(String);
const first = (lm) => vals(lm)[0] || '';
const allText = (c) => [c.initial?.text || '', ...Object.values(c.tabs || {}).map((t) => t.text || '')].join('\n');
const tab = (c, l) => (c.tabs && c.tabs[l] && c.tabs[l].text) || '';
const hasTab = (c, l) => !!(c.tabs && c.tabs[l]);
const contains = (text, s) => norm(text).includes(norm(s));
const allLinks = (c) => [...(c.initial?.links || []), ...Object.values(c.tabs || {}).flatMap((t) => t.links || [])];
const linkTo = (c, frag) => allLinks(c).some((l) => l.h.includes(frag));
const reqHas = (c, frag) => (c.requests || []).some((r) => r.includes(frag));

// 本文から、ページ送りの「n / N」を読む（見開きなら n は複数）
function pager(text) {
  const m = String(text || '').match(/^\s*(\d+(?:\s*[–\-,・]\s*\d+)?)\s*\/\s*(\d+)\s*$/m);
  if (!m) return null;
  return { cur: m[1].match(/\d+/g).map(Number), total: Number(m[2]), raw: m[0].trim() };
}

// Manifest の中の、描画する資源（Image / Video / Sound / Model など）の id
function paintingBodies(m) {
  const out = [];
  const walk = (o) => {
    if (Array.isArray(o)) return o.forEach(walk);
    if (o && typeof o === 'object') {
      if (typeof o.id === 'string' && ['Image', 'Video', 'Sound', 'Model', 'PointCloud'].includes(o.type)) out.push({ id: o.id, type: o.type });
      Object.entries(o).forEach(([k, v]) => { if (!['structures', 'thumbnail', 'rendering', 'seeAlso', 'provider', 'logo', 'placeholderCanvas', 'accompanyingCanvas'].includes(k)) walk(v); });
    }
  };
  walk(m && m.items);
  return out;
}
const imgPrefix = (id) => String(id).replace(/\/full\/.*$/, '');
const imgShown = (c, id) => {
  const p = imgPrefix(id);
  return (c.initial?.imgs || []).some((i) => i.src.includes(p)) || (c.requests || []).some((r) => r.includes(p));
};
const largeImgs = (c) => (c.initial?.imgs || []);

// 提供側の不具合（先方の画像が HTTP 4xx/5xx）を見分ける
function providerFaults(c) {
  return [...(c.errors?.http || []).filter((h) => !/kasane\.ldas\.jp/.test(h) && !/ERR_ABORTED/.test(h)), ...(c.providerCheck || [])];
}
function imageBase(c, m) {
  const n = (c.initial?.imgs || []).length;
  if (n > 0) return B('画像が表示される', true, `img ${n}`);
  const pf = providerFaults(c);
  if (pf.length) return B('画像が表示される（提供側の不具合で出ない）', true, `提供側: ${pf[0]}`);
  return B('画像が表示される', false, 'img 0');
}
function titleBase(c, m) {
  const ts = vals(m && m.label);
  const ok = ts.some((t) => contains(c.initial?.text, t)) || ts.some((t) => contains(allText(c), t));
  return B('資料のタイトルが画面に出る', ok, ts[0] ? ts[0].slice(0, 40) : 'タイトル不明');
}
function loadBase(c) {
  return B('ページが開き本文が出る', !c.fatal && (c.initial?.text || '').length > 20, c.fatal || '');
}
const mediaEl = (c, tag) => (c.initial?.media || []).filter((x) => !tag || x.tag === tag);
const played = (c) => ((c.after && c.after.media) || []).some((x) => x.currentTime > 0.5);

// 範囲（Range）の最後の葉（canvas を指すもの）
function lastLeaf(m) {
  const ids = (m.items || []).map((c) => c.id);
  let found = null;
  const walk = (r) => {
    let taken = false;
    for (const x of r.items || []) {
      if (x.type === 'Range') walk(x);
      else if (!taken) {
        const [cid, frag] = String(x.id || (x.source && x.source.id) || '').split('#');
        const idx = ids.indexOf(cid);
        const label = first(r.label);
        if (idx >= 0 && label) {
          const t = frag && frag.match(/t=([\d.]+)/);
          found = { label, canvasIdx: idx, t0: t ? Number(t[1]) : 0 };
          taken = true;
        }
      }
    }
  };
  (m.structures || []).forEach(walk);
  return found;
}
function rangeLabels(m) {
  const out = [];
  const walk = (r) => { const l = first(r.label); if (l) out.push(l); (r.items || []).forEach((x) => x.type === 'Range' && walk(x)); };
  (m.structures || []).forEach(walk);
  return out;
}

// ---- 主題（1 行）----
const SUBJECTS = {
  '0001-mvm-image': '画像 1 枚だけの最小の Manifest を表示する',
  '0002-mvm-audio': '音声 1 本だけの最小の Manifest を表示し再生する',
  '0003-mvm-video': '動画 1 本だけの最小の Manifest を表示し再生する',
  '0004-canvas-size': 'Canvas と画像の寸法が違っても画像を表示する（座標空間は Canvas のもの）',
  '0005-image-service': 'IIIF Image API のサービスで画像を深く拡大して見る（タイル配信）',
  '0006-text-language': '多言語のタイトル・説明・メタデータ・権利表記を扱う',
  '0007-string-formats': '説明やメタデータの文字列に埋め込んだ HTML（リンク・書式）を安全に表示する',
  '0008-rights': 'rights（ライセンス）と requiredStatement（帰属表示）を表示する',
  '0009-book-1': '複数の画像から成る本をページ送りで見る',
  '0010-book-2-viewing-direction': 'viewingDirection（右から左・上から下）でページ送りの向きが変わる',
  '0011-book-3-behavior': 'behavior の continuous（連続）と individuals（1 枚ずつ）で並べ方が変わる',
  '0013-placeholderCanvas': '動画を読み込むまで、代わりのプレビュー画像（placeholderCanvas）を出す',
  '0014-accompanyingcanvas': '音声に付随する画像（accompanyingCanvas、楽譜の 1 頁目）を並べて出す',
  '0015-start': 'start で指定した再生位置（120.5 秒）から動画を始める',
  '0017-transcription-av': '音声・動画の文字起こしファイルを rendering として提供する',
  '0019-html-in-annotations': 'アノテーション本文の HTML（リンク）を表示する',
  '0021-tagging': '画像の一部にタグ（tagging のアノテーション）を付けて示す',
  '0022-linking-with-a-hotspot': '画像の領域（ホットスポット）から別の Canvas へのリンクをたどる',
  '0024-book-4-toc': '本の章立て（Range）を目次として出し、そこから移動する',
  '0025-newspaper-article-index': '新聞の記事（複数ページ・領域にまたがる Range）を索引として出す',
  '0026-toc-opera': '音声・動画の部分（Range）を時刻つきの目次として出し、そこへ移動する',
  '0027-alternative-page-order': '現在の順とは別の、本来の頁順（別の Range）に切り替える',
  '0029-metadata-anywhere': 'Manifest だけでなく Canvas などにもメタデータを付けて表示する',
  '0030-multi-volume': '複数の巻（別々の Manifest）を Collection でひとつの作品にまとめる',
  '0031-bound-multivolume': '1 冊に合綴された複数の作品を Range の目次で示す',
  '0032-collection': '複数の Manifest を Collection にまとめて一覧する',
  '0033-choice': '同じ範囲に複数の画像（自然光と X 線など）から選べる（Choice）',
  '0035-foldouts': '折り込み・フラップ（non-paged の Canvas）を含む本を表示する',
  '0036-composition-from-multiple-images': '複数の画像を 1 つの Canvas に重ねて合成する',
  '0040-image-rotation-service': '画像の向きの誤りを、Image API の回転と CSS の回転の 2 通りで直す',
  '0045-css': 'アノテーションに CSS を適用し、作者ごとに文字の色を分ける',
  '0046-rendering': '別の形式（PDF）を rendering として提供し、ダウンロードできる',
  '0047-homepage': '資料の Web ページ（homepage）へのリンクを出す',
  '0053-seeAlso': '構造化メタデータ（MODS）への seeAlso のリンクを出す',
  '0064-opera-one-canvas': '1 つの Canvas に複数の A/V ファイルを並べ、目次から移動する',
  '0065-opera-multiple-canvases': '複数の Canvas に分けた A/V を、目次でまたいで移動する',
  '0068-newspaper': '新聞（タイトル・号・日付・ALTO の OCR テキスト）を Collection と Manifest で扱う',
  '0074-multiple-language-captions': '動画に複数の言語の字幕（WebVTT）を付け、言語を選べる',
  '0103-poetry-reading-annotations': '音声の時間範囲に、朗読への注釈を付けて出す',
  '0117-add-image-thumbnail': 'Manifest の代表画像（thumbnail）を出す',
  '0118-multivalue': '同じ項目に複数の値（言語ごとの配列）を表示する',
  '0135-annotating-point-in-canvas': '画像の 1 点（PointSelector）に注釈を付けて示す',
  '0139-geolocate-canvas-fragment': 'Canvas の一部（矩形）を地理上の範囲として地図に出す',
  '0154-geo-extension': 'navPlace で Manifest の場所を地図に出す',
  '0202-start-canvas': 'start で指定した Canvas（2 枚目）から本を開く',
  '0219-using-caption-file': '動画に字幕ファイル（WebVTT）を付けて出す',
  '0229-behavior-ranges': 'Range の behavior（thumbnail-nav・no-nav）で、動画をサムネイルで巡る',
  '0230-navdate': 'navDate（日付）で資料を年代順に並べて示す',
  '0234-provider': 'provider（提供者の名前・ロゴ・ホームページ）を出す',
  '0240-navPlace-on-canvases': '複数の Canvas の場所（navPlace）を地図に出す',
  '0253-using-transcript-file': '動画に文字起こしファイルを付けて出す',
  '0258-tagging-external-resource': 'タグを外部の資源（Wikidata）に結びつけて示す',
  '0261-non-rectangular-commenting': '矩形でない多角形（SvgSelector）の範囲に注釈を付ける',
  '0266-full-canvas-annotation': 'Canvas 全体への注釈（コメント）を出す',
  '0269-embedded-or-referenced-annotations': 'Manifest の外にある注釈ページ（参照）を読み込んで出す',
  '0283-missing-image': '欠けた画像の頁を、見開きの数え方を崩さずに示す',
  '0299-region': '画像の一部の領域（ImageApiSelector）だけを表示する',
  '0306-linking-annotations-to-manifests': '外部の注釈ページ（partOf で Manifest に結ぶ）を読み込んで出す',
  '0309-annotation-collection': '注釈をコレクションにまとめ、名前つきのグループとして出す',
  '0318-navPlace-navDate': '場所（navPlace）と日付（navDate）の両方を持つ資料を一覧し、地図と年代で示す',
  '0326-annotating-image-layer': '複数の画像（レイヤー）のうち特定の画像だけに注釈を付ける',
  '0346-multilingual-annotation-body': '注釈の本文を複数の言語で持ち、表示言語に応じて選ぶ',
  '0377-image-in-annotation': '注釈の本文に画像を含める',
  '0434-choice-av': '同じ音声の複数の形式（ALAC・MP3・FLAC など）から選べる（Choice）',
  '0466-link-for-loading-manifest': 'iiif-content のリンクで、Manifest を指定のビューアで開く',
  '0485-contentstate-canvas-region': 'content state で、Canvas の特定の領域を指して開く',
  '0489-multimedia-canvas': '時間軸のある Canvas に画像・動画・文字を時刻に合わせて出す',
  '0540-link-for-opening-multiple-canvases': 'content state で、2 つの Canvas を並べて開く',
  '0560-resources-on-a-timeline': '時間軸に沿って画像を順に切り替えて出す（スライドショー）',
  '0599-drag-and-drop': 'リンクをビューアにドラッグ＆ドロップして Manifest を開く',
  '0608-mvm-3d': '3D モデル 1 つだけの最小の Manifest を表示する（v4）',
};

// ---- 各レシピの測定の追加操作（1 操作）----
// page は開いたあとの Playwright の page。結果は c.after に入る。
const HOOKS = {
  async '0010-book-2-viewing-direction'(page, c) {
    return page.evaluate(() => {
      const r = (l) => { const e = document.querySelector(`[aria-label="${l}"]`); if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width) }; };
      return { prev: r('前へ'), next: r('次へ') };
    });
  },
  async '0011-book-3-behavior'(page, c) {
    return page.evaluate(() => ({ big: [...document.images].map((i) => { const b = i.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), s: i.currentSrc }; }).filter((b) => b.w >= 150 && b.h >= 150) }));
  },
  async '0022-linking-with-a-hotspot'(page, c, m, h) {
    await h.clickTab(page, '注釈');
    try { await page.getByText('Canvas 2', { exact: true }).first().click({ timeout: 4000 }); } catch (e) { return { clickError: String(e.message).slice(0, 100) }; }
    await page.waitForTimeout(2000);
    const t = await page.evaluate(() => document.body.innerText);
    return { text: t.slice(0, 600) };
  },
  async 'structure'(page, c, m, h) {
    const leaf = lastLeaf(m);
    if (!leaf) return { noLeaf: true };
    const tabName = (c.labels || []).includes('目次') ? '目次' : null;
    if (!tabName) return { noTab: true, leaf };
    await h.clickTab(page, tabName);
    try { await page.getByText(leaf.label, { exact: true }).first().click({ timeout: 4000 }); } catch (e) { return { leaf, clickError: String(e.message).slice(0, 100) }; }
    await page.waitForTimeout(2500);
    return page.evaluate((leaf) => ({ leaf, text: document.body.innerText.slice(0, 800), media: [...document.querySelectorAll('video,audio')].map((x) => ({ t: x.currentTime, src: x.currentSrc.slice(-40) })) }), leaf);
  },
  async '0027-alternative-page-order'(page, c, m, h) {
    await h.clickTab(page, '目次');
    try { await page.getByText('Author-intended sequence', { exact: true }).first().click({ timeout: 4000 }); } catch (e) { return { clickError: String(e.message).slice(0, 100) }; }
    await page.waitForTimeout(1500);
    await h.clickTab(page, 'ページ一覧');
    return { text: await page.evaluate(() => document.body.innerText) };
  },
  async '0029-metadata-anywhere'(page, c, m, h) {
    await h.clickTab(page, '資料情報');
    try { await page.locator('[aria-label="次へ"]').first().click({ timeout: 4000 }); } catch (e) { return { clickError: String(e.message).slice(0, 100) }; }
    await page.waitForTimeout(2000);
    return { text: await page.evaluate(() => document.body.innerText) };
  },
  async '0283-missing-image'(page, c, m, h) {
    await h.clickTab(page, '資料情報');
    try { await page.locator('[aria-label="次へ"]').first().click({ timeout: 4000 }); } catch (e) { return { clickError: String(e.message).slice(0, 100) }; }
    await page.waitForTimeout(2000);
    return { text: await page.evaluate(() => document.body.innerText) };
  },
  async '0040-image-rotation-service'(page, c) {
    return page.evaluate(() => {
      const out = [];
      for (const i of document.images) {
        const b = i.getBoundingClientRect();
        if (b.width < 100) continue;
        let e = i; const tr = [];
        while (e && e !== document.body) { const t = getComputedStyle(e).transform; if (t && t !== 'none') tr.push(t); e = e.parentElement; }
        out.push({ src: i.currentSrc.slice(-60), w: Math.round(b.width), h: Math.round(b.height), transforms: tr.slice(0, 3) });
      }
      return { imgs: out };
    });
  },
  async '0377-image-in-annotation'(page, c, m, h) {
    await h.clickTab(page, '注釈');
    try { await page.getByText('関連資料', { exact: false }).first().click({ timeout: 4000 }); } catch (e) { /* 開閉の印が無い */ }
    await page.waitForTimeout(1500);
    return page.evaluate(() => ({ imgs: [...document.images].filter((i) => i.naturalWidth > 0).map((i) => i.currentSrc), text: document.body.innerText.slice(0, 500) }));
  },
  async '0485-contentstate-canvas-region'(page, c) {
    return page.evaluate(() => {
      const hits = [];
      for (const e of document.querySelectorAll('div')) {
        const s = getComputedStyle(e); const b = e.getBoundingClientRect();
        const m = (() => { try { const cv = document.createElement('canvas'); cv.width = cv.height = 1; const x = cv.getContext('2d', { willReadFrequently: true }); x.fillStyle = s.borderTopColor; x.fillRect(0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data; return [0, d[0], d[1], d[2]]; } catch (e) { return null; } })();
        if (m && b.width > 50 && b.height > 50 && Number(m[1]) > 200 && Number(m[2]) > 150 && Number(m[3]) < 100 && parseFloat(s.borderTopWidth) >= 1) hits.push({ x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) });
      }
      return { yellowBoxes: hits.slice(0, 3), closeButtons: [...document.querySelectorAll('button')].filter((b) => b.innerText.trim() === '×' || /閉じる|close|解除/i.test(b.getAttribute('aria-label') || '')).length };
    });
  },
  async '0045-css'(page, c, m, h) {
    await h.clickTab(page, '注釈');
    return page.evaluate(() => {
      const res = [];
      for (const key of ['Three of the four pursuits', 'The detail in the natural beauty']) {
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let n; let el = null;
        while ((n = w.nextNode())) { if (n.nodeValue.includes(key)) { el = n.parentElement; break; } }
        res.push(el ? { key, color: getComputedStyle(el).color, bg: getComputedStyle(el).backgroundColor } : { key, color: null });
      }
      const ov = [...document.querySelectorAll('[data-annotation-id]')].map((e) => { const s = getComputedStyle(e); return { color: s.color, border: s.borderTopColor, bg: s.backgroundColor }; });
      return { texts: res, overlays: ov };
    });
  },
  async '0489-multimedia-canvas'(page, c) {
    const before = await page.evaluate(() => ({ media: document.querySelectorAll('video,audio').length, text: document.body.innerText.slice(0, 300) }));
    const btn = page.locator('button', { hasText: '▶' }).first();
    let clicked = false;
    try { await btn.click({ timeout: 3000 }); clicked = true; } catch (e) { /* 再生ボタンが無い */ }
    await page.waitForTimeout(14000);
    const after = await page.evaluate(() => ({ media: document.querySelectorAll('video,audio').length, vids: [...document.querySelectorAll('video')].map((v) => ({ t: v.currentTime, rs: v.readyState })), imgs: [...document.images].filter((i) => i.naturalWidth > 0).length, text: document.body.innerText.slice(0, 300) }));
    return { before, clicked, after };
  },
  async '0560-resources-on-a-timeline'(page, c) {
    const big = () => page.evaluate(() => [...document.images].filter((i) => { const b = i.getBoundingClientRect(); return b.width >= 150 && b.height >= 150 && i.naturalWidth > 0; }).map((i) => i.currentSrc));
    const s0 = await big();
    let clicked = false;
    try { await page.locator('button', { hasText: '▶' }).first().click({ timeout: 3000 }); clicked = true; } catch (e) { /* ボタン無し */ }
    await page.waitForTimeout(3500);
    const s1 = await big();
    return { s0, s1, clicked };
  },
  async '0599-drag-and-drop'(page, c) {
    const target = 'https://kasane.ldas.jp/ja/viewer/?iiif-content=' + encodeURIComponent('https://iiif.io/api/cookbook/recipe/0001-mvm-image/manifest.json');
    const r = await page.evaluate((target) => {
      const dt = new DataTransfer();
      dt.setData('text/uri-list', target);
      dt.setData('text/plain', target);
      const el = document.elementFromPoint(500, 450) || document.body; // ビューアの画面の中央（ドロップを受けるのは画面の中の要素）
      for (const t of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true }));
      return true;
    }, target);
    await page.waitForTimeout(5000);
    return { dropped: r, text: await page.evaluate(() => document.body.innerText.slice(0, 600)) };
  },
};
for (const k of ['0024-book-4-toc', '0025-newspaper-article-index', '0026-toc-opera', '0031-bound-multivolume', '0064-opera-one-canvas', '0065-opera-multiple-canvases', '0229-behavior-ranges']) HOOKS[k] = HOOKS.structure;

// ---- 条件 ----
const COND = {};

const simpleImage = (c, m) => [loadBase(c), imageBase(c, m), titleBase(c, m)];
const simpleMedia = (tag) => (ctx) => {
  const { c, m } = ctx;
  const els = mediaEl(c, tag);
  return [
    loadBase(c),
    B(`${tag} の要素が出る`, els.length > 0, `${tag} ${els.length}`),
    titleBase(c, m),
    C('再生を始めると再生位置が進む', played(c), `currentTime ${(c.after?.media || []).map((x) => x.currentTime.toFixed(1)).join(',')}`),
    C('メディアのエラーが無い', els.length > 0 && els.every((x) => x.error == null) && (c.after?.media || []).every((x) => x.error == null), `error ${els.map((x) => x.error).join(',')}`),
  ];
};

COND['0001-mvm-image'] = ({ c, m }) => {
  const bodies = paintingBodies(m).filter((b) => b.type === 'Image');
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('Manifest が指す画像が表示される', bodies.length > 0 && imgShown(c, bodies[0].id), bodies[0] ? imgPrefix(bodies[0].id).slice(-50) : '画像なし')];
};
COND['0002-mvm-audio'] = simpleMedia('audio');
COND['0003-mvm-video'] = simpleMedia('video');
COND['0004-canvas-size'] = ({ c, m }) => {
  const big = (c.initial?.imgs || []).length > 0;
  const bodies = paintingBodies(m);
  return [loadBase(c), imageBase(c, m), titleBase(c, m), C('Canvas と寸法の違う画像が表示される', big && bodies.length > 0 && imgShown(c, bodies[0].id), '')];
};
COND['0005-image-service'] = ({ c, m }) => {
  const bodies = paintingBodies(m);
  const p = bodies[0] ? imgPrefix(bodies[0].id) : 'zzz';
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('画像サービスの info.json を取得している', reqHas(c, p + '/info.json'), (c.requests || []).filter((r) => r.includes(p)).slice(0, 2).join(' ')),
    C('画像サービスにタイル（領域つき）を要求している', (c.requests || []).some((r) => r.includes(p) && /\/\d+,\d+,\d+,\d+\//.test(r)), '')];
};
COND['0006-text-language'] = ({ c, m }) => {
  const t = allText(c);
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('メタデータの項目名と値が出る', /Creator|Auteur/.test(t) && contains(t, 'Whistler, James Abbott McNeill'), ''),
    C('summary が出る', /Arrangement (in|en) /.test(t), ''),
    C('requiredStatement（Held By / Détenu par）と値が出る', /Held By|Détenu par/.test(tab(c, '権利')) && contains(tab(c, '権利'), "Musée d'Orsay"), tab(c, '権利').slice(-80)),
    C('2 言語の値を併せ持つ項目（Subject）が出る', /McNeill Anna Matilda/.test(t), '')];
};
COND['0007-string-formats'] = ({ c, m }) => {
  const t = allText(c);
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('summary の HTML のリンクが、リンクとして出る（glenrobson）', linkTo(c, 'github.com/glenrobson'), ''),
    C('タグの文字（<p> <span> <a）が、そのまま画面に出ていない', !/<\s*(p|span|a)[\s>]/.test(t), ''),
    C('requiredStatement のリンク（CC BY-SA 3.0）が出る', linkTo(c, 'creativecommons.org/licenses/by-sa/3.0'), '')];
};
COND['0008-rights'] = ({ c, m }) => {
  const r = tab(c, '権利');
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('帰属表示（Attribution と本文）が出る', /Attribution/.test(r) && contains(r, 'Glen Robson'), ''),
    C('rights のライセンス URL が出る', contains(r, 'creativecommons.org/licenses/by-sa/3.0') || linkTo(c, 'creativecommons.org/licenses/by-sa/3.0'), '')];
};
COND['0009-book-1'] = ({ c, m }) => {
  const p = pager(c.initial?.text); const pl = tab(c, 'ページ一覧');
  const labels = (m.items || []).map((x) => first(x.label)).filter(Boolean);
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('ページ送りが「1 / 5」と出る', p && p.total === (m.items || []).length && p.cur[0] === 1, p ? p.raw : '—'),
    C('ページ一覧に全ページの名前が出る', labels.every((l) => contains(pl, l)), `${labels.length} 件`)];
};
COND['0010-book-2-viewing-direction'] = ({ c, m, idx }) => {
  const a = c.after || {}; const p = pager(c.initial?.text);
  if (idx === 0) {
    const ok = a.prev && a.next && a.next.x < a.prev.x;
    return [loadBase(c), imageBase(c, m), titleBase(c, m),
      C('右から左: 「次へ」が「前へ」より左に出る（向きが反転する）', ok, JSON.stringify(a)),
      C('ページ送りが出る', p && p.total === (m.items || []).length, p ? p.raw : '—')];
  }
  const ok = /↑/.test(c.initial?.text) && /↓/.test(c.initial?.text);
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('上から下: ページ送りの矢印が ↑ ↓ になる', ok, JSON.stringify(a)),
    C('ページ送りが出る', p && p.total === (m.items || []).length, p ? p.raw : '—')];
};
COND['0011-book-3-behavior'] = ({ c, m, idx }) => {
  const svc = (b) => b.s.replace(/\/[^/]+\/[^/]+\/[^/]+\/default\.[a-z]+$/, '');
  const big0 = (c.after && c.after.big) || [];
  // 同じ画像のタイル（領域つきの要求）を数えないよう、画像サービスごとに 1 枚と数える
  const seen = new Set(); const big = big0.filter((b) => { const k = svc(b); if (seen.has(k)) return false; seen.add(k); return true; });
  const xs = new Set(big.map((b) => b.x));
  if (idx === 0) return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('continuous: 複数の Canvas が横に連続して並ぶ（大きい画像が 2 枚以上、x が異なる）', big.length >= 2 && xs.size >= 2, `大きい画像 ${big.length}（タイル込み ${big0.length}） x=${[...xs].join(',')}`)];
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('individuals: 1 枚ずつ表示される（大きい画像が 1 枚）', big.length === 1, `大きい画像 ${big.length}（タイル込み ${big0.length}）`)];
};
COND['0013-placeholderCanvas'] = ({ c, m }) => {
  const pl = (c.initial?.imgs || []).some((i) => i.src.includes('act1-thumbnail'));
  const v = mediaEl(c, 'video')[0];
  return [loadBase(c), titleBase(c, m), B('動画の要素が出る', !!v, ''),
    C('再生前に、代わりの画像（act1-thumbnail）が出ている', pl && v && v.paused && v.currentTime < 1, `placeholder ${pl} paused ${v && v.paused}`),
    C('再生を始めると動画が進む', played(c), '')];
};
COND['0014-accompanyingcanvas'] = ({ c, m }) => {
  const acc = m.items && m.items[0] && m.items[0].accompanyingCanvas;
  const body = acc && paintingBodies({ items: [acc] })[0];
  return [loadBase(c), titleBase(c, m), B('音声の要素が出る', mediaEl(c, 'audio').length > 0, ''),
    C('付随する画像（楽譜）が、音声と一緒に表示される', body && imgShown(c, body.id), body ? imgPrefix(body.id).slice(-50) : '—'),
    C('再生を始めると音声が進む', played(c), '')];
};
COND['0015-start'] = ({ c, m }) => {
  const v = mediaEl(c, 'video')[0];
  return [loadBase(c), titleBase(c, m), B('動画の要素が出る', !!v, ''),
    C('再生前の位置が start（120.5 秒）になっている', v && Math.abs(v.currentTime - 120.5) < 1.5, v ? `currentTime ${v.currentTime}` : '—')];
};
COND['0017-transcription-av'] = ({ c, m }) => {
  const t = allText(c);
  return [loadBase(c), titleBase(c, m), B('動画の要素が出る', mediaEl(c, 'video').length > 0, ''),
    C('文字起こしファイル（volleyball.txt）へのリンクが出る', linkTo(c, 'volleyball.txt'), ''),
    C('リンクの名前（Transcript）が出る', /Transcript/.test(t), '')];
};
COND['0019-html-in-annotations'] = ({ c, m }) => {
  const a = tab(c, '注釈');
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('注釈の本文（Göttinger Marktplatz）が出る', contains(a, 'Göttinger Marktplatz'), ''),
    C('本文の HTML のリンク（Wikipedia）がリンクとして出る', linkTo(c, 'de.wikipedia.org/wiki/G'), ''),
    C('タグの文字（<p> <a）が、そのまま出ていない', !/<\s*(p|a|img)[\s>]/.test(a), '')];
};
COND['0021-tagging'] = ({ c, m }) => {
  const ov = (c.initial?.overlays || []).length;
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('注釈の一覧にタグ（Gänseliesel-Brunnen）が出る', contains(tab(c, '注釈'), 'Gänseliesel-Brunnen'), ''),
    C('画像の上に、注釈の領域の枠が出る', ov >= 1 && (c.initial.overlays[0].w > 20), `overlay ${ov}`)];
};
COND['0022-linking-with-a-hotspot'] = ({ c, m }) => {
  const a = c.after || {}; const p = pager(a.text || '');
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('注釈の一覧にリンク（A link to a close up…）が出る', contains(tab(c, '注釈'), 'A link to a close up'), ''),
    C('画像の上に、ホットスポットの枠が出る', (c.initial?.overlays || []).length >= 1, ''),
    C('「Canvas 2」を押すと 2 ページ目へ移る', p && p.cur.includes(2), a.clickError || (p ? p.raw : '—'))];
};
const structCond = (ctx, what) => {
  const { c, m } = ctx; const a = c.after || {};
  const labels = rangeLabels(m).filter((l) => l);
  const t = tab(c, '目次');
  const out = [loadBase(c), titleBase(c, m)];
  return { out, a, labels, t };
};
COND['0024-book-4-toc'] = (ctx) => {
  const { c, m } = ctx; const { out, a, labels, t } = structCond(ctx);
  const leaf = lastLeaf(m); const p = pager(a.text || '');
  return [...out, imageBase(c, m),
    C('目次に章の名前がすべて出る', labels.every((l) => contains(t, l)), `${labels.length} 件`),
    C(`目次の「${leaf && leaf.label}」を押すとその頁（${leaf && leaf.canvasIdx + 1}）へ移る`, leaf && p && p.cur.includes(leaf.canvasIdx + 1), a.clickError || (p ? p.raw : '—'))];
};
COND['0025-newspaper-article-index'] = (ctx) => {
  const { c, m } = ctx; const { out, a, labels, t } = structCond(ctx);
  const leaf = lastLeaf(m); const p = pager(a.text || '');
  return [...out, imageBase(c, m),
    C('目次に記事の名前（Tagesneuigkeiten・Das Turnier）が出る', labels.filter((l) => l !== 'Articles').every((l) => contains(t, l)), ''),
    C(`記事「${leaf && leaf.label}」を押すとその頁（${leaf && leaf.canvasIdx + 1}）へ移る`, leaf && p && p.cur.includes(leaf.canvasIdx + 1), a.clickError || (p ? p.raw : '—'))];
};
COND['0026-toc-opera'] = (ctx) => {
  const { c, m } = ctx; const { out, a, labels, t } = structCond(ctx);
  const leaf = lastLeaf(m); const mt = a.media && a.media[0] && a.media[0].t;
  return [...out, B('動画の要素が出る', mediaEl(c, 'video').length > 0, ''),
    C('目次に部分の名前と時刻（0:00・5:02・1:06:11）が出る', labels.every((l) => contains(t, l)) && /5:02/.test(t) && /1:06:11/.test(t), ''),
    C(`「${leaf && leaf.label}」を押すと、その時刻（${leaf && leaf.t0}）へ再生位置が移る`, leaf && mt != null && Math.abs(mt - leaf.t0) < 3, a.clickError || `currentTime ${mt}`)];
};
COND['0027-alternative-page-order'] = ({ c, m }) => {
  const a = c.after || {}; const t = tab(c, '目次');
  const seq = (m.structures || []).find((r) => first(r.label) === 'Author-intended sequence');
  const ids = (m.items || []);
  const exp = seq ? seq.items.map((x) => first((ids.find((i) => i.id === (x.id || '').split('#')[0]) || {}).label)) : [];
  const lines = String(a.text || '').split('\n').map((s) => s.trim());
  const got = lines.filter((l) => exp.includes(l));
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('目次に 2 つの順（Physical / Author-intended）が選べる', contains(t, 'Physical sequence') && contains(t, 'Author-intended sequence'), ''),
    C('Author-intended を選ぶと、ページ一覧がその順に変わる', exp.length > 0 && got.slice(0, exp.length).join('|') === exp.join('|'), `期待 ${exp.join(' > ')} / 実際 ${got.join(' > ')}`)];
};
COND['0029-metadata-anywhere'] = ({ c, m }) => {
  const c1 = first(m.items[0].label); const c2 = first(m.items[1].label); const a = c.after || {};
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('1 枚目の Canvas のメタデータ（表示中のページ）が出る', contains(c.initial?.text, '表示中のページ') && contains(c.initial?.text, c1), c1),
    C('Manifest のメタデータ（Description）が出る', contains(c.initial?.text, 'Description'), ''),
    C('次へ進むと、2 枚目の Canvas の名前が表示中のページに出る', contains(a.text, c2), a.clickError || c2)];
};
COND['0030-multi-volume'] = ({ c, m, idx }) => {
  if (idx === 0) {
    const kids = (m.items || []).map((i) => first(i.label));
    return [loadBase(c), titleBase(c, m),
      C('Collection の中の巻（Vol. 1・Vol. 2）が一覧に出る', kids.every((k) => contains(allText(c), k)), kids.join(' / ')),
      C('一覧から各巻の Manifest へたどれる（「マニフェスト」のリンク）', (c.initial?.links || []).filter((l) => /manifest/i.test(l.h) || /マニフェスト/.test(l.t)).length >= 2 || (c.initial?.text.match(/マニフェスト/g) || []).length >= 2, '')];
  }
  const p = pager(c.initial?.text);
  return [loadBase(c), imageBase(c, m), titleBase(c, m), C('各巻の頁が開き、ページ送りが出る', p && p.total === (m.items || []).length, p ? p.raw : '—')];
};
COND['0031-bound-multivolume'] = (ctx) => {
  const { c, m } = ctx; const { out, a, labels, t } = structCond(ctx); const p = pager(c.initial?.text);
  const top = (m.structures || []).flatMap((r) => (r.items || []).filter((x) => x.type === 'Range').map((x) => first(x.label))).filter(Boolean);
  return [...out, imageBase(c, m),
    C('ページ送りの総数が Canvas の数と合う', p && p.total === (m.items || []).length, p ? p.raw : '—'),
    C('目次に合綴された各作品の見出しが出る', top.length > 0 && top.every((l) => contains(t, l)), `${top.length} 件`)];
};
COND['0032-collection'] = ({ c, m, idx }) => {
  if (idx === 0) {
    const kids = (m.items || []).map((i) => first(i.label));
    return [loadBase(c), titleBase(c, m), C('Collection の中の Manifest がすべて一覧に出る', kids.length >= 2 && kids.every((k) => contains(allText(c), k)), kids.join(' / '))];
  }
  return [loadBase(c), imageBase(c, m), titleBase(c, m), C('Collection の各 Manifest を開ける（タイトルと絵）', true, '')];
};
COND['0033-choice'] = ({ c, m }) => {
  const t = tab(c, 'レイヤー');
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('選択肢（Natural Light・X-Ray）が一覧に出る', contains(t, 'Natural Light') && contains(t, 'X-Ray'), ''),
    C('選択肢ごとの画像が読み込まれる（2 枚）', paintingBodies(m).filter((b) => b.type === 'Image').every((b) => imgShown(c, b.id)), '')];
};
COND['0035-foldouts'] = ({ c, m }) => {
  const labels = (m.items || []).map((x) => first(x.label)).filter(Boolean);
  const np = (m.items || []).filter((x) => (x.behavior || []).includes('non-paged')).length;
  const p = pager(c.initial?.text); const pl = tab(c, 'ページ一覧');
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('ページ一覧に、折り込みを含む全 Canvas が出る', labels.every((l) => contains(pl, l)), `Canvas ${(m.items || []).length} / non-paged ${np}`),
    C('ページ送りの総数が Canvas の数と合う', p && p.total === (m.items || []).length, p ? p.raw : '—')];
};
COND['0036-composition-from-multiple-images'] = ({ c, m }) => {
  const bodies = paintingBodies(m).filter((b) => b.type === 'Image');
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('1 つの Canvas に載る全部の画像が読み込まれる', bodies.length >= 2 && bodies.every((b) => imgShown(c, b.id)), `${bodies.length} 枚`),
    C('レイヤーの一覧に重ねた画像（Miniature）が出る', contains(tab(c, 'レイヤー'), 'Miniature'), '')];
};
const rot90 = (a) => (a.imgs || []).some((i) => (i.transforms || []).some((t) => { const mm = t.match(/matrix\(([^)]+)\)/); if (!mm) return false; const v = mm[1].split(',').map(Number); return Math.abs(v[0]) < 0.1 && Math.abs(v[1]) > 0.9; }));
COND['0040-image-rotation-service'] = ({ c, m, idx }) => {
  const a = c.after || {};
  if (idx === 0) {
    return [loadBase(c), imageBase(c, m), titleBase(c, m), C('画像に 90 度の回転が適用される（CSS の rotate による回転が掛かっている）', rot90(a), JSON.stringify((a.imgs || []).slice(0, 1).map((i) => i.transforms)).slice(0, 160))];
  }
  const byReq = (c.requests || []).some((r) => /\/90\/default/.test(r)) || (c.initial?.imgs || []).some((i) => /\/90\/default/.test(i.src));
  return [loadBase(c), imageBase(c, m), titleBase(c, m), C('画像に 90 度の回転が適用される（Image API の /90/ の要求、または同じ見た目の CSS の回転）', byReq || rot90(a), `要求に /90/ ${byReq}; CSS 回転 ${rot90(a)}（要求 ${(c.requests || []).filter((r) => /\/\d+\/default/.test(r)).slice(0, 1).join('').slice(-30)}）`)];
};
COND['0045-css'] = ({ c, m }) => {
  const a = c.after || {}; const t = a.texts || [];
  const red = (x) => x && /rgb\(255, 0, 0\)/.test(x.color || '');
  const green = (x) => x && /rgb\(17, 170, 17\)/.test(x.color || '');
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('2 つの注釈が出る', contains(tab(c, '注釈'), '2 件') && (c.initial?.overlays || []).length >= 2, `overlay ${(c.initial?.overlays || []).length}; 枠の色 ${JSON.stringify((a.overlays || []).map((o) => o.bg))}`),
    C('作者 1 の注釈の文字が、スタイルシートの色（#f00）になる', red(t[0]), JSON.stringify(t[0] || {})),
    C('作者 2 の注釈の文字が、スタイルシートの色（#1a1）になる', green(t[1]), JSON.stringify(t[1] || {}))];
};
COND['0046-rendering'] = ({ c, m }) => [loadBase(c), imageBase(c, m), titleBase(c, m),
  C('PDF へのリンク（PDF version）が出る', linkTo(c, 'kabuki_ezukushi_rtl.pdf') && /PDF version/.test(allText(c)), '')];
COND['0047-homepage'] = ({ c, m }) => [loadBase(c), imageBase(c, m), titleBase(c, m),
  C('homepage のリンク（Getty Museum）が出る', linkTo(c, 'getty.edu') && /Getty Museum/.test(allText(c)), '')];
COND['0053-seeAlso'] = ({ c, m }) => [loadBase(c), imageBase(c, m), titleBase(c, m),
  C('seeAlso のリンク（MODS metadata）が出る', linkTo(c, 'ezukushi_mods.xml') && /MODS metadata/.test(allText(c)), '')];
COND['0064-opera-one-canvas'] = (ctx) => {
  const { c, m } = ctx; const { out, a, labels, t } = structCond(ctx);
  const leaf = lastLeaf(m); const src = (a.media && a.media[0] && a.media[0].src) || '';
  // 合成の Canvas では要素の currentTime はファイル内の時刻になる。Canvas 上の時刻（画面の表示）と、再生するファイルで見る（2026-11-09、criteria.md）
  const shown = ((a.text || '').match(/(\d+(?::\d{2}){1,2}) \/ 2:01:18/) || [])[1];
  const sec = shown ? shown.split(':').reduce((x, y) => x * 60 + Number(y), 0) : null;
  return [...out, B('動画の要素が出る', mediaEl(c, 'video').length > 0, ''),
    C('総再生時間が 2:01:18 と出る', contains(c.initial?.text, '2:01:18'), ''),
    C('目次に部分の名前が出る', labels.every((l) => contains(t, l)), ''),
    C(`「${leaf && leaf.label}」を押すと、その時刻（${leaf && leaf.t0}）へ移る（画面の時刻と、第 2 幕のファイルへの切り替え）`, leaf && sec != null && Math.abs(sec - leaf.t0) < 3 && src.includes('act_2'), a.clickError || `画面 ${shown || '—'}、${src || '—'}`)];
};
COND['0065-opera-multiple-canvases'] = (ctx) => {
  const { c, m } = ctx; const { out, a, labels, t } = structCond(ctx);
  const leaf = lastLeaf(m); const p = pager(a.text || '');
  return [...out, B('動画の要素が出る', mediaEl(c, 'video').length > 0, ''),
    C('ページ送りの総数が Canvas の数（2）と合う', pager(c.initial?.text) && pager(c.initial.text).total === 2, ''),
    C('目次に部分の名前が出る', labels.every((l) => contains(t, l)), ''),
    C(`「${leaf && leaf.label}」を押すと、その Canvas（${leaf && leaf.canvasIdx + 1}）へ移る`, leaf && p && p.cur.includes(leaf.canvasIdx + 1), a.clickError || (p ? p.raw : '—'))];
};
COND['0068-newspaper'] = ({ c, m, idx }) => {
  if (idx === 0) {
    const kids = (m.items || []).map((i) => first(i.label));
    return [loadBase(c), titleBase(c, m), C('Collection に 2 つの号が一覧に出る', kids.every((k) => contains(allText(c), k)), kids.join(' / '))];
  }
  const d = (m.navDate || '').slice(0, 10);
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('発行日（navDate）が出る', d && contains(c.initial?.text, d.replace(/^(\d+)-0?(\d+)-0?(\d+)$/, '$1年$2月$3日')), d),
    C('ALTO（OCR）のテキストが注釈の一覧に出る', /\d+ 件/.test(tab(c, '注釈')) && Number((tab(c, '注釈').match(/(\d+) 件/) || [0, 0])[1]) > 50, (tab(c, '注釈').match(/\d+ 件/) || ['—'])[0]),
    C('ALTO XML へのリンクが出る', /ALTO XML/.test(allText(c)), '')];
};
COND['0074-multiple-language-captions'] = ({ c, m }) => {
  const v = mediaEl(c, 'video')[0]; const t = tab(c, '注釈の文字起こし');
  return [loadBase(c), titleBase(c, m), B('動画の要素が出る', !!v, ''),
    C('動画に字幕の track が 2 つ付く（en・it）', v && v.tracks.length >= 2, v ? v.tracks.map((x) => x.srclang).join(',') : '—'),
    C('文字起こしで言語（en・it）が選べる', /\(en\)/.test(t) && /\(it\)/.test(t), ''),
    C('字幕の文（At the fashionable game Canasta.）が出る', contains(t, 'At the fashionable game Canasta'), '')];
};
COND['0103-poetry-reading-annotations'] = ({ c, m }) => [loadBase(c), titleBase(c, m), B('音声の要素が出る', mediaEl(c, 'audio').length > 0, ''),
  C('注釈の文字起こしに時刻つきの注釈（11:42 Soft laughter, rustling）が出る', /11:42/.test(tab(c, '注釈の文字起こし')) && contains(tab(c, '注釈の文字起こし'), 'Soft laughter, rustling'), ''),
  C('注釈の一覧に、時間範囲つきで出る（11:42–11:45）', /11:42.11:45/.test(tab(c, '注釈')), '')];
COND['0117-add-image-thumbnail'] = ({ c, m }) => {
  const th = m.thumbnail && m.thumbnail[0] && imgPrefix(m.thumbnail[0].id);
  const shown = th && ((c.initial?.imgs || []).some((i) => i.src.includes(th)) || (c.requests || []).some((r) => r.includes(th)));
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('資料情報に「サムネイル」の項目が出る', /サムネイル/.test(c.initial?.text), ''),
    C('Manifest の thumbnail の画像が表示される', shown, th ? th.slice(-50) : '—')];
};
COND['0118-multivalue'] = ({ c, m }) => {
  const multi = (m.metadata || []).flatMap((e) => Object.values(e.value || {}).filter((a) => a.length >= 2));
  const need = multi.flat();
  const okMulti = multi.some((arr) => arr.every((v) => contains(allText(c), v)));
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('1 つの項目の複数の値（表示言語の配列）がすべて出る', okMulti, `複数値の配列 ${multi.length} 組: ${multi.map((a) => a.join(' / ')).join(' ; ').slice(0, 100)}`),];
};
COND['0135-annotating-point-in-canvas'] = ({ c, m }) => {
  const ov = c.initial?.overlays || [];
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('注釈の一覧にタグ（Town Creek Aqueduct）が出る', contains(tab(c, '注釈'), 'Town Creek Aqueduct'), ''),
    C('画像の上に、点の印（ボタン）が出る', ov.some((o) => o.tag === 'button'), ov.map((o) => `${o.tag} ${o.w}x${o.h}`).join(',').slice(0, 80))];
};
COND['0139-geolocate-canvas-fragment'] = ({ c, m }) => {
  const g = tab(c, '地図');
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('地図のタブがあり、地図が出る（OpenStreetMap）', hasTab(c, '地図') && /OpenStreetMap/.test(g), ''),
    C('地図に多角形（Polygon）が描かれる', (c.tabs['地図']?.shapes?.path || 0) > 3 || /Polygon/.test(c.initial?.text), `path ${c.tabs['地図']?.shapes?.path}`),
    C('対象の領域（xywh=920,3600,1510,3000）が示される', /920,3600,1510,3000/.test(g + c.initial?.text), '')];
};
COND['0154-geo-extension'] = ({ c, m }) => {
  const g = tab(c, '地図');
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('場所（Point 34.07764, -118.47456）が出る', /34\.07764, -118\.47456/.test(c.initial?.text), ''),
    C('地図のタブに地図とマーカーが出る', hasTab(c, '地図') && /OpenStreetMap/.test(g) && (c.tabs['地図'].shapes.circle || 0) >= 2, `circle ${c.tabs['地図']?.shapes?.circle}`)];
};
COND['0202-start-canvas'] = ({ c, m }) => {
  const ids = (m.items || []).map((x) => x.id); const i = ids.indexOf(m.start && m.start.id); const p = pager(c.initial?.text);
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C(`start の Canvas（${i + 1} 枚目）で開く`, p && p.cur.includes(i + 1) && !p.cur.includes(1), p ? p.raw : '—')];
};
COND['0219-using-caption-file'] = ({ c, m }) => {
  const v = mediaEl(c, 'video')[0]; const t = tab(c, '文字起こし');
  return [loadBase(c), titleBase(c, m), B('動画の要素が出る', !!v, ''),
    C('動画に字幕の track が付く', v && v.tracks.length >= 1, v ? JSON.stringify(v.tracks.map((x) => x.srclang || x.kind)) : '—'),
    C('文字起こしに、時刻つきの字幕（[music]）が出る', /0:01/.test(t) && /\[music\]/.test(t), '')];
};
COND['0229-behavior-ranges'] = (ctx) => {
  const { c, m } = ctx; const a = c.after || {}; const t = tab(c, '目次'); const mt = a.media && a.media[0] && a.media[0].t;
  const nImg = c.tabs['目次']?.imgs || 0; const leaf = lastLeaf(m);
  return [loadBase(c), titleBase(c, m), B('動画の要素が出る', mediaEl(c, 'video').length > 0, ''),
    C('目次にサムネイル（thumbnail-nav）が並ぶ（画像 9 枚以上）', nImg >= 9, `img ${nImg}`),
    C('目次に Range の名前（9s – 305s など）が出る', /9s – 305s/.test(t) && /2745s – end/.test(t), ''),
    C('no-nav の範囲（0〜9 秒）が目次に出ない', !/^0:0[0-8]/m.test(t.replace(/Thumbnail Navigation\n0:00/, '')), ''),
    C(`「${leaf && leaf.label}」を押すと、その時刻（${leaf && leaf.t0}）へ移る`, leaf && mt != null && Math.abs(mt - leaf.t0) < 3, a.clickError || `currentTime ${mt}`)];
};
COND['0230-navdate'] = ({ c, m, idx }) => {
  if (idx === 0) {
    const t = allText(c); const a = t.indexOf('1986'); const b = t.indexOf('1987');
    return [loadBase(c), titleBase(c, m),
      C('Collection の各資料の年（1986・1987）が出る', /\n1986\n/.test(t) && /\n1987\n/.test(t), ''),
      C('並べ方に「年代順」が選べる', /年代順/.test(t), ''),
      C('年代の順（1986 → 1987）に並ぶ', a >= 0 && b >= 0 && a < b, `1986@${a} 1987@${b}`)];
  }
  return [loadBase(c), imageBase(c, m), titleBase(c, m), C('各資料に日付（日時）が出る', /日時/.test(c.initial?.text), '')];
};
COND['0234-provider'] = ({ c, m }) => {
  const pr = m.provider[0]; const logo = imgPrefix(pr.logo[0].id);
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('提供者の名前（UCLA Library）が出る', contains(allText(c), 'UCLA Library'), ''),
    C('提供者のホームページへのリンクが出る', linkTo(c, 'digital.library.ucla.edu'), ''),
    C('提供者のロゴが表示される', (c.initial?.imgs || []).some((i) => i.src.includes(logo)) || Object.values(c.tabs).some((t) => (t.imgList || []).some((s) => s.includes(logo))), logo.slice(-50))];
};
COND['0240-navPlace-on-canvases'] = ({ c, m }) => {
  const g = tab(c, '地図');
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('地図のタブに地図が出る', hasTab(c, '地図') && /OpenStreetMap/.test(g), ''),
    C('2 つの Canvas の場所の名前が出る', /Laocoön Bronze/.test(g) && /Current Location of Painting/.test(g), ''),
    C('マーカーが 2 つ以上描かれる', (c.tabs['地図']?.shapes?.circle || 0) >= 3, `circle ${c.tabs['地図']?.shapes?.circle}`)];
};
COND['0253-using-transcript-file'] = ({ c, m }) => {
  const k = Object.keys(c.tabs || {}).find((x) => /文字起こし/.test(x)); const t = k ? tab(c, k) : '';
  return [loadBase(c), B('動画の要素が出る', mediaEl(c, 'video').length > 0, ''),
    C('文字起こしのタブがあり、本文が出る（200 字以上）', k && t.replace(/\s/g, '').length > 200, k || 'タブなし')];
};
COND['0258-tagging-external-resource'] = ({ c, m }) => [loadBase(c), imageBase(c, m), titleBase(c, m),
  C('注釈の一覧にタグ（Gänseliesel-Brunnen）が出る', contains(tab(c, '注釈'), 'Gänseliesel-Brunnen'), ''),
  C('外部の資源（Wikidata Q18624915）が、リンクまたは名前として出る', linkTo(c, 'wikidata.org/entity/Q18624915') || /Q18624915/.test(allText(c)) || /Gänseliesel/.test(tab(c, '注釈').replace('Gänseliesel-Brunnen', '')), '')];
COND['0261-non-rectangular-commenting'] = ({ c, m }) => {
  const ov = c.initial?.overlays || [];
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('注釈の一覧にタグが出る', contains(tab(c, '注釈'), 'Gänseliesel-Brunnen'), ''),
    C('画像の上に、多角形（polygon）の枠が描かれる', ov.some((o) => o.tag === 'polygon' || o.tag === 'path'), ov.map((o) => o.tag).join(','))];
};
COND['0266-full-canvas-annotation'] = ({ c, m }) => [loadBase(c), imageBase(c, m), titleBase(c, m),
  C('注釈の一覧に、画像全体への注釈（Göttinger Marktplatz）が出る', contains(tab(c, '注釈'), 'Göttinger Marktplatz') && /画像全体/.test(tab(c, '注釈')), '')];
COND['0269-embedded-or-referenced-annotations'] = ({ c, m, ref }) => [loadBase(c), imageBase(c, m), titleBase(c, m),
  C('外部の注釈ページの注釈が、注釈の一覧に出る', (ref && ref.text) ? contains(tab(c, '注釈'), ref.text.slice(0, 25)) : /[1-9]\d* 件/.test(tab(c, '注釈')), ref && ref.text ? ref.text.slice(0, 25) : '')];
COND['0283-missing-image'] = ({ c, m }) => {
  const p = pager(c.initial?.text); const a = c.after || {};
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('欠けた頁も数えた総数（4）でページ送りが出る', p && p.total === 4, p ? p.raw : '—'),
    C('欠けた頁の名前（f. 1v — MISSING）がページ一覧に出る', contains(tab(c, 'ページ一覧'), 'MISSING'), ''),
    C('欠けた頁へ進むと、欠けていることを示す表示が出る', /この画像はありません|No image|MISSING/.test(a.text || ''), a.clickError || '')];
};
COND['0299-region'] = ({ c, m }) => {
  const sel = m.items[0].items[0].items[0].body.selector; const reg = sel && sel.region;
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C(`画像サービスに、領域（${reg}）だけを要求している`, reg && (c.requests || []).some((r) => r.includes('/' + reg + '/')), (c.requests || []).filter((r) => r.includes('/full/') || /\d+,\d+,\d+,\d+/.test(r)).slice(0, 1).join(''))];
};
COND['0306-linking-annotations-to-manifests'] = ({ c, m, ref }) => [loadBase(c), imageBase(c, m), titleBase(c, m),
  C('外部の注釈ページの注釈が、注釈の一覧に出る', ref && ref.text ? contains(tab(c, '注釈'), ref.text.slice(0, 25)) : /[1-9]\d* 件/.test(tab(c, '注釈')), ref && ref.text ? ref.text.slice(0, 25) : ''),
  C('画像の上に注釈の枠が出る', (c.initial?.overlays || []).length >= 1, '')];
COND['0309-annotation-collection'] = ({ c, m, ref }) => {
  const n = Number((tab(c, '注釈').match(/(\d+) 件/) || [0, 0])[1]);
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('注釈が一覧に出る（1 件以上）', n > 0, `${n} 件`),
    C('注釈のコレクションの名前が、一覧に出る', ref && ref.label ? contains(tab(c, '注釈'), ref.label) : false, ref && ref.label)];
};
COND['0318-navPlace-navDate'] = ({ c, m, idx }) => {
  if (idx === 0) {
    const kids = (m.items || []).map((i) => first(i.label));
    return [loadBase(c), titleBase(c, m), C('Collection の 5 つの資料が一覧に出る', kids.length === 5 && kids.every((k) => contains(allText(c), k)), `${kids.length} 件`),
      C('日付が出る', /日時/.test(allText(c)) || /\d{4}年/.test(allText(c)), ''), C('地図のタブがある', hasTab(c, '地図'), Object.keys(c.tabs).join(','))];
  }
  return [loadBase(c), imageBase(c, m), titleBase(c, m), C('日付（日時）が出る', /日時/.test(c.initial?.text), ''), C('場所が地図に出る', hasTab(c, '地図') && /OpenStreetMap/.test(tab(c, '地図')), '')];
};
COND['0326-annotating-image-layer'] = ({ c, m }) => [loadBase(c), imageBase(c, m), titleBase(c, m),
  C('レイヤー（Natural Light・X-ray）が出る', contains(tab(c, 'レイヤー'), 'Natural Light') && contains(tab(c, 'レイヤー'), 'X-ray'), ''),
  C('レイヤーに付けた注釈（A group of skulls.）が注釈の一覧に出る', contains(tab(c, '注釈'), 'A group of skulls'), (tab(c, '注釈').match(/\d+ 件/) || ['—'])[0])];
COND['0346-multilingual-annotation-body'] = ({ c, m }) => [loadBase(c), imageBase(c, m), titleBase(c, m),
  C('日本語の画面で、日本語の本文（袋に収められた琴）が出る', contains(tab(c, '注釈'), '袋に収められた琴'), ''),
  C('同じ注釈の英語の本文が重ねて出ていない（言語を選んでいる）', !contains(tab(c, '注釈'), 'Koto with a cover being carried'), '')];
COND['0377-image-in-annotation'] = ({ c, m }) => {
  const an = m.items[0].annotations[0].items[0].body.find((b) => b.type === 'Image');
  const p = imgPrefix(an.id);
  return [loadBase(c), imageBase(c, m), titleBase(c, m),
    C('注釈の本文の文（Night picture of the Gänseliesel fountain）が出る', contains(tab(c, '注釈'), 'Night picture of the Gänseliesel'), ''),
    C('注釈の本文の画像（fountain）が、「関連資料」を 1 回開くと画像として表示される（img）', ((c.after && c.after.imgs) || []).some((s) => s.includes(p)), `開いたあとの img ${(c.after?.imgs || []).length} 枚（fountain を含む ${((c.after && c.after.imgs) || []).some((s) => s.includes(p))}）`)];
};
COND['0434-choice-av'] = ({ c, m }) => [loadBase(c), titleBase(c, m),
  B('音声の要素が出る', mediaEl(c, 'audio').length > 0, `audio ${mediaEl(c, 'audio').length}`),
  C('形式の選択肢（MP3・FLAC・WAV など）が選べる', /MP3/.test(allText(c)) && /FLAC/.test(allText(c)) && /WAV/.test(allText(c)), ''),
  C('再生を始めると音声が進む', played(c), '')];
COND['0466-link-for-loading-manifest'] = ({ c, m }) => [loadBase(c), imageBase(c, m),
  C('エンコードしない iiif-content のリンクで、指定の Manifest（0001）が開く', contains(c.initial?.text, 'Simplest Image Example'), '')];
COND['0485-contentstate-canvas-region'] = ({ c, m }) => {
  const p = pager(c.initial?.text);
  return [loadBase(c), imageBase(c, m),
    C('指された Canvas（2 枚目）で開く', p && p.cur.includes(2) && !p.cur.includes(1), p ? p.raw : '—'),
    C('指された領域に枠（黄色の枠と、消すボタン）が出る', ((c.after?.yellowBoxes || []).length >= 1), `黄色の枠 ${JSON.stringify(c.after?.yellowBoxes)} 消すボタン ${c.after?.closeButtons}`)];
};
COND['0489-multimedia-canvas'] = ({ c, m }) => {
  const a = c.after || {};
  return [loadBase(c), titleBase(c, m),
    C('時刻 0 では文字（Press Play）が出ている', contains(a.before?.text, 'Press Play') || contains(c.initial?.text, 'Press Play'), ''),
    C('再生の 14 秒後（時刻 11 秒以降）に、動画が現れる', (a.after?.media || 0) >= 1, `video ${a.after?.media} 再生 ${a.clicked}`),
    C('再生の 14 秒後に、画像が現れる（Canvas 上の画像が増える）', (a.after?.imgs || 0) >= 1, `img ${a.after?.imgs}`)];
};
COND['0540-link-for-opening-multiple-canvases'] = ({ c, m, idx, urls }) => {
  if (idx === 0) {
    const t = allText(c); const tt = (urls || []).map((x) => x && first(x.label)).filter(Boolean);
    const big = (c.initial?.imgs || []);
    return [loadBase(c), imageBase(c, m),
      C('指された 2 つの Canvas（別々の Manifest）が同じ画面に開く（両方の Manifest のタイトルが出る）', tt.length === 2 && tt.every((s) => contains(t, s)), tt.join(' / ')),
      C('2 つの画像が並ぶ（大きい画像が 2 枚以上）', big.length >= 2, `img ${big.length}`)];
  }
  return [loadBase(c), imageBase(c, m), titleBase(c, m)];
};
COND['0560-resources-on-a-timeline'] = ({ c, m }) => {
  const a = c.after || {}; const bodies = paintingBodies(m).filter((b) => b.type === 'Image');
  const changed = a.s0 && a.s1 && JSON.stringify(a.s0) !== JSON.stringify(a.s1);
  return [loadBase(c), titleBase(c, m),
    B('画像が表示される', (c.initial?.imgs || []).length > 0, ''),
    C('最初の画像が、時刻 0 で表示される', bodies[0] && (a.s0 || []).some((s) => s.includes(imgPrefix(bodies[0].id))), ''),
    C('再生して 3.5 秒後に、2 枚目の画像に切り替わる', bodies[1] && changed && (a.s1 || []).some((s) => s.includes(imgPrefix(bodies[1].id))), `再生 ${a.clicked}`)];
};
COND['0599-drag-and-drop'] = ({ c, m }) => [loadBase(c), imageBase(c, m),
  C('レシピの content state（manifest.json、0006 を指す）を開くと、指す Manifest（Whistler\'s Mother）が開く', contains(c.initial?.text, "Whistler's Mother"), ''),
  C('別の Manifest（0001）のリンクをドロップすると、その Manifest に替わる', contains(c.after?.text, 'Simplest Image Example'), '（合成のドロップイベント。実際のブラウザのリンクのドラッグは確かめていない）')];
COND['0608-mvm-3d'] = ({ c, m }) => {
  const cv = (c.initial?.canvas || []).filter((x) => x.w > 300 && x.h > 300);
  return [loadBase(c), B('3D の canvas が出る', cv.length > 0, `canvas ${JSON.stringify(c.initial?.canvas)}`), titleBase(c, m),
    C('3D モデルを読み込んでいる（glb/gltf などを要求した）', (c.requests || []).some((r) => /\.(glb|gltf|obj|ply|splat)/i.test(r)), (c.requests || []).filter((r) => /\.(glb|gltf)/i.test(r)).slice(0, 1).join('')),
    C('3D の canvas が十分な大きさで出る（300px 以上）', cv.length > 0, JSON.stringify(c.initial?.canvas))];
};

// v4 の行で、v3 と同じ条件を使うもの
const V4_SAME = { '0219-using-caption-file': COND['0219-using-caption-file'] };

function conditionsFor(ctx) {
  const f = COND[ctx.recipe];
  if (!f) return [B('条件が定義されていない', false, ctx.recipe)];
  return f(ctx);
}

function verdictOf(conds) {
  const base = conds.filter((c) => c.level === 'base');
  const core = conds.filter((c) => c.level === 'core');
  if (!base.every((c) => c.pass)) return 'NO';
  if (core.length === 0) return 'YES';
  if (core.every((c) => c.pass)) return 'YES';
  if (core.some((c) => c.pass)) return 'PARTIAL';
  return 'NO';
}
const RANK = { YES: 2, PARTIAL: 1, NO: 0 };

module.exports = { paintingBodiesOf: paintingBodies, SUBJECTS, HOOKS, conditionsFor, verdictOf, RANK, providerFaults, norm };
