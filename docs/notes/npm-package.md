# @nakamura196/iiif-viewer を npm に公開する

## 2026-10-20 公開できる形にした（ブランチ viewer-npm）

- それまで: `exports` が TypeScript の元のファイル（`./src/react/index.ts`）を指していた。このリポジトリの中（Next.js の `transpilePackages`）でしか動かない。npm には未公開（`npm view` で 404）
- いま: `npm run build -w @nakamura196/iiif-viewer` で次を書き出す
  - `dist/iiif-viewer.js` と `style.css`: `<iiif-viewer>` タグ（これまでどおり `vite.config.ts`）
  - `dist/lib`: 入口 `.` と `./core`。元のファイル 1 つにつき 1 つ、依存する部品は import のまま残す（`vite.lib.config.ts`）。
    `src/react/` の下のファイルには `'use client'` を付ける。`core` には付けないので、サーバ側でも使える
  - `dist/types`: 型の定義（`tsc -p tsconfig.build.json`）
- サイトはこれまでどおり元のファイルを読む。`tsconfig.json` の `paths`（Next.js と tsc）と `vitest.config.ts` の別名で、
  `@nakamura196/iiif-viewer` と `/core` を `src/` に向けた。`copy-element.mjs` は `dist/lib`・`dist/types` を `out/element/` に写さない
- 推論の worker（`new Worker(new URL('./worker.ts', import.meta.url))`）の落とし穴: 既定の設定では、ライブラリのビルドが
  `"/assets/worker-….js"`（サイトの根からの絶対パス。使う側では壊れる）と書き、さらにファイルを別の場所に置いた。
  `base: './'` と `worker.rollupOptions.output.entryFileNames: 'assets/[name]-[hash].js'` で、
  `new URL("../../assets/worker-….js", import.meta.url)` とファイルの場所が合った
- 試してやめた案: three.js を入れなくても使えるようにする（入口 `./three` に分け、`peerDependenciesMeta` で optional にする）。
  3D の部分は遅れて読み込む作りだが、使う側のビルドの道具は、それでも three を探しに行く。Vite では
  `"Canvas" is not exported by "__vite-optional-peer-dep:@react-three/fiber…"` で失敗した。
  そこで three・three-stdlib・@react-three/fiber・@react-three/drei・gsap は必須のままにした。ブラウザが取りに行くのは Scene を出すときだけ
- 確かめたこと: `npm pack` で作った tgz を、リポジトリの外の空のプロジェクト 2 つに入れた
  - Vite + React 19: `skipLibCheck: false` で `tsc` が通る（`@types/three` が要る）。Cookbook 0001 の画像が出る。
    コンソールのエラーなし。3D の部分は取りに行かない
  - Next.js 16.4.0（`output: 'export'`）: サーバ側の部品で `/core` の `labelIn` を使い（HTML に出る）、`<Viewer>` を置いた。
    Chromium で画像が出る。エラーなし
  - `<Viewer>` は `className="h-full"` を渡さないと親の高さに広がらず、画像の欄の高さが 0 になる。README に書いた
- tgz: 458 ファイル、1.5 MB（展開後 5.1 MB）。テストや見本データは入っていない
- 確かめていないこと: npm 版の文字認識（推論の worker）を使う側のアプリで動かすこと。CDN（jsDelivr）の URL からタグを読むこと
- 2026-10-20 追記: npm にはログインできず（ロックアウト）、当面は GitHub Release（タグ `iiif-viewer-v<版>`）に tgz を添付して配る。README の入れ方もそれに合わせた

## 2026-10-20 v0.1.1: 外から Canvas と範囲を指定する（target・onSelect）

- 目的: awase（TEI の本文と画像を並べる）で、本文の pb@facs から画像の頁を選び、画像側の頁送りを本文に返す。
  v0.1.0 の `Viewer` は、最初の Canvas を `window.location` の `?canvas=`・`?iiif-content=` からしか選べず、頁が替わったことも知らせなかった
- `target`（canvasId・xywh・highlight）: マニフェストが読めてから、値が変わったときだけ、中の移動の頼み（`navRequestAtom`）に入れる。
  同じ値の新しいオブジェクトでは動かない（`targetKey` で比べる）。知らない canvasId は無視する
- `onSelect`（canvasId・index）: 表示中の Canvas が替わったときに呼ぶ。最初の頁、頁送り、`target` への移動のあと
- 落とし穴: マニフェストを読んだ直後、中は先に `start`（なければ 1 頁目）を開く。それをそのまま知らせると、
  知らせを `target` に書き戻す使い方（いちばんありそうな使い方）では、指定した頁に着かず `start` に戻ってしまう。
  そこで `target` の頁に着くまでは、途中の頁を知らせない
- 確かめたこと: tgz をリポジトリの外の Vite + React 19 に入れ、Cookbook 0009（5 頁の本）で、知らせを target に書き戻す作りにして Playwright で操作した。
  最初に p3 を指定 → p3 が出て、知らせは「2:p3」の 1 回だけ。矢印キーで p4 → 「3:p4」。外から p1・p4 → それぞれ 1 回ずつ。
  同じ値・知らない id では何も起きない。範囲の指定は、見開きの表示では拡大せず黄色い枠で示される（もとからの動き）。コンソールのエラーなし
- 版を上げると、配信中の `<iiif-viewer>` の `element/v0.1.0/` が次の配布で消えるところだった（`out/` を毎回作り直すため）。
  共有のページの埋め込みコードは版付きの URL を出すので、よそのページが壊れる。`copy-element.mjs` が、前の版を GitHub Release の tgz から取り出して残すようにした（`PREVIOUS` に版を足す）

## 2026-10-20 v0.1.2: 資料情報の欄を閉じて始める（panelOpen）

- 目的: awase の画像ペインでは、右の資料情報の欄が画像の半分近くを取る。閉じられるが、最初から閉じる指定が無かった
- `panelOpen`（true / false）: 始めの開閉を使う側が決める。ブラウザに保存した前回の開閉より優先する（保存は書き換えない。開け閉めすれば保存される）。
  省くとこれまでどおり（保存した値、無ければ広い画面で開く）。`<iiif-viewer>` タグでは `options='{"panelOpen":false}'`
- 確かめたこと: tgz をリポジトリの外の Vite + React 19 に入れ、Playwright で 5 通り。指定なし → 開く／false → 閉じ、押すと開く／
  false で保存が「開」→ 閉じる／指定なしで保存が「閉」→ 閉じる／true で保存が「閉」→ 開く。コンソールのエラーなし
- 確かめていないこと: タグの options 経由の動き（読み取りの処理は単純）

## 2026-10-20 v0.1.3: 見開きのマニフェストで、範囲（xywh）へ寄せて枠を合わせる

- 症状（awase の異文の箇所の画像で見つけた）: 国文研 200003803（`viewingHint: paged`）を Canvas 3・範囲 2371,2100,117,532 で開くと、
  見開きの 2 枚のまま出て範囲へ寄らず、枠は範囲より下に、縦に伸びて描かれた
- 原因は 2 つ。(1) 見開きの表示はただの `<img>` を並べるだけで、拡大できない。(2) その `<img>` は object-contain で、
  要素（490×817）の中に絵（490×327）が上下の余白つきで描かれる。枠と画像の上の層は、要素の矩形を基準に置いていた
- 直し方: (1) 範囲を指して開いたとき（focus に xywh があり、その Canvas が選ばれているとき）は、見開きでもそのページ 1 枚を
  拡大できる表示で出す。ページを送ると focus が消えるので見開きに戻る。(2) 見開きの層と枠は、要素の中で絵が描かれた矩形
  （`pageBox.ts` の `containedBox`）に合わせる
- 確かめたこと: e2e 2 件（`e2e/pagedRegion.spec.ts`。直す前の版で 2 件とも落ちることも確かめた）、vitest 832 件、
  実データ（国文研）で範囲へ寄って枠が範囲の縦横比（117:532）になること
- 確かめていないこと: 実データの画像が表示された状態での目視。作業中に kokusho.nijl.ac.jp が接続を拒否していた
  （kotenseki.nijl.ac.jp の画像は kokusho へ 301 で転送される）

## 2026-10-20 v0.1.4: 頁送りを隠す（pager）

- 目的: awase の画像ペインに頁送りが 2 組あった（awase の「前の頁・次の頁」と、ビューアの「‹ 22/218 ›」）。
  awase の組は本文の頁の順に、別のマニフェストや画像にもまたがって移れる。ビューアの組は 1 つのマニフェストの中だけ。そこで awase の組だけを残す
- `pager`（false）: 画像の上の頁送り（前へ・次へ・何枚目か）を出さない。ContainerList は隠さずに置いたまま
  （目次の移動の依頼、Content State の開く頁、target をそこで受けているため）。矢印キー・PageDown でめくれて、onSelect も知らせる。
  `<iiif-viewer>` タグでは `options='{"pager":false}'`
- 確かめたこと: vitest 693 件。tgz を awase に入れ、頁送りが 1 組になること、PageDown でめくると本文が付いてくることを e2e で
- 確かめていないこと: タグの options 経由の動き

## 2026-11-12 v0.2.0: 名前を iiif-kasane に改め、npm に出す

- 名前: `@nakamura196/iiif-viewer` → `iiif-kasane`（頭に何も付けない）。表示名「IIIF Kasane」・リポジトリ名と揃えるため
- 却下した案:
  - `kasane` … npm で別のパッケージ（2022 年から更新なし）が使っている
  - `@nakamura196/kasane`・`@nakamura196/iiif-kasane` … 個人のアカウントに結び付き、研究室・団体に移すと名前ごと変わる。頭なしなら管理者を足すだけで済む（Mirador は `mirador`、Universal Viewer は `universalviewer`）
  - リポジトリ名を `kasane` に変える … `nakamura196.github.io/iiif-kasane/` の転送が止まる（前回 iiif-3d-viewer から変えたときに起きた）。表示名とも合っているので据え置き
- 版は 0.2.0。import の名前が変わるので、0.x の中の数字を上げた。0.1.6 のままにすると、同じ番号で中身（名前）の違うものが 2 つになる
- 置き場所 `packages/iiif-viewer/` とタグ `<iiif-viewer>`・`/element/v<版>/` は変えない（よそのページの埋め込みを壊さないため）
- 発行は npm の Trusted Publishing（GitHub Actions の OIDC。トークンを持たない、provenance が自動で付く）。`.github/workflows/publish-npm.yml` が、タグ `iiif-kasane-v<版>` の Release で動く
- 自明でなかった事実（docs.npmjs.com/trusted-publishers、2026-10-06 版）: trusted publisher は、npm にある既存のパッケージにしか設定できない。最初の 1 回は手元から `npm publish` する。設定してから 2 日以内に、workflow から 1 回出す必要がある。npm 11.5.1 以上・Node 22.14.0 以上。package.json の `repository.url` が GitHub のリポジトリと一致していること
- `copy-element.mjs` は、0.1.x を GitHub Release の tgz から、0.2.0 以降を npm の tgz から取る
- 確かめたこと: tsc、vitest 971 件、Astro の例のビルド、サイト全体のビルド（`out/element/` に v0.1.0〜v0.2.0）、`npm pack --dry-run`（名前 iiif-kasane、478 ファイル）
- 落とし穴: Astro の例で `npm ci` すると、`node_modules/iiif-kasane` が `../..`（パッケージ自身）を指す。そのまま `next build` すると、Turbopack がファイルを探してこの輪を回り、止まる。例のフォルダの `node_modules` を消せば通る

## 2026-11-12 v0.3.0: タグを <iiif-kasane> に、配布ファイルを iiif-kasane.js に

- 0.2.0 の節で「タグ `<iiif-viewer>` は変えない」としたのを改めた。理由: タグの名前は 1 つのページで 1 回しか登録できない。`iiif-viewer` はありふれた名前なので、別の IIIF のライブラリが同じ名前を使うと、同じページで片方が動かなくなる。パッケージ名・表示名とも揃う
- 古い名前は残す: `<iiif-viewer>` も登録する（同じクラスは 2 つの名前で登録できないので、中身の無いサブクラスで）。`dist/iiif-viewer.js` は `iiif-kasane.js` を読み込むだけの 1 行のファイルとして出す。Mahnke 氏のサイト（0.1.4、`<iiif-viewer>`）などの既存の埋め込みは、そのまま動く
- CSS は `iiif-kasane` と `iiif-viewer` の両方に効くようにした。`--iiif-viewer-*` の変数、`.iiif-viewer` の class、`data-iiif-viewer-style` は変えていない（変えると、色を指定しているよそのページが崩れる）
- `/element/v<版>/` のパスは変えない。`element` は決まった慣習ではないが、変えると既存の埋め込みが壊れる。案内の先頭は npm 経由の jsDelivr（`https://cdn.jsdelivr.net/npm/iiif-kasane@<版>/dist/iiif-kasane.js`）にした。0.2.0 の jsDelivr の URL で、ブラウザで表示できることを確かめた（後から読む部品も含めて）
- 確かめたこと: 組み立て（`dist/` に iiif-kasane.js・iiif-viewer.js・style.css）、Playwright で 4 通り（新しいタグ／古いファイルと古いタグ／両方を同じページに／jsDelivr の 0.2.0）とも表示され、エラー 0。tsc、vitest 971 件

## 2026-12-19 Prototype: 3D Gaussian splats in a Scene (branch feat/gaussian-splats)

- Added `@sparkjsdev/spark` 2.4.0 (MIT, pinned). Only `three/SplatScene.tsx` imports it, and it is loaded lazily when a splat is shown. Camera, grid, measuring and annotations come from `ModelStage`
- Size, before -> after (same machine, `npm pack --dry-run`): tarball 2,335,475 -> 3,291,053 bytes (+0.96 MB, +41%), unpacked 8,077,065 -> 10,847,829 (+2.77 MB), 600 -> 609 files. Almost all of it is the tag's splat chunk (2.75 MB, gzip 0.95 MB; spark embeds its WASM and workers). An app that installs the package also gets about 17 MB more in node_modules
- What a page with the tag loads first (static imports of iiif-kasane.js): gzip 654,953 -> 656,666 bytes (+1.7 KB). In the built tag, a GLB page did not fetch the splat chunk
- Test data: one compressed PLY from SuperSplat (139,410 splats, 8.5 MB), not published (its rights are not evaluated). It is drawn in the file's own coordinates, so it appears upside down unless the manifest has a RotateTransform. No automatic turn: nothing in the file says which way is up
- Checked in the browser: display, RotateTransform, measuring, one annotation in front, progressive GLB -> splat, a missing detailed splat keeps the GLB, GLB beside a splat, a splat as an extra model is skipped with a warning, errors for a plain PLY and a 404. Switching GLB/splat 4 times did not grow the texture and geometry counts. Turning the canvas's ACES tone mapping off did not change a pixel of the splat. GLB and 3D Tiles pictures matched the version before this change (6 manifests, 0 to 4 differing pixels)
- Annotation occlusion: 174 surface points, seen from 10 degrees aside. A tolerance of 1% of the radius wrongly hid 22%, 2% hid 14%; seen from behind, 10% and 11% stayed visible. Chose 2%
- Limits: spark's raycast visits every splat (6.2 ms median per ray at 139k splats, so about 45 ms at 1M if it scales linearly; not measured), and the marks are checked one ray each when the camera stops. spark needs three >= 0.180, while this package still allows 0.178: there a Vite build of spark passes with a warning (`THREE.Timer` is missing) and creating the renderer throws, so only splats fail. The README says that splats need 0.180. Dropping 0.178 was rejected: it would force an update on people who show no splats. .spz, .splat, .ksplat and .sog are accepted but were not tested, nor were large files or phones

### 2026-12-19, after the code review (8 findings, all fixed)

- Correction to the size above: spark is now bundled into the npm entries (`dist/lib/vendor/spark.js`, with its license) and is no longer a dependency. Reason: spark declares three.js as a required peer, so npm installed three.js for every app, also for those that show only images. Checked by installing the packed file with react, react-dom and jotai only: neither three nor spark is installed. Cost: the tarball holds spark twice (tag and npm entries), 4,251,125 bytes instead of 3,291,053 (2,335,475 before splats); unpacked 13,677,817; 619 files. In exchange, the 17 MB more in node_modules are gone
- Rejected: spark as an optional peer. An existing 3D app would then have a missing import in its build after an update, even if it shows no splat
- Progressive GLB -> splat: the splat is now downloaded and decoded while the GLB stays, and checked (file type, renderer) before the switch. The first version only asked with HEAD, so the GLB vanished during the download, a plain PLY replaced it with an error, and hosts that allow only GET never switched
- `extSplats` (32-bit centres) instead of spark's default 16-bit floats. With the default, a splat at x = 139700 did not show at all. Costs 32 instead of 16 bytes per splat
- spark averages the three scales of a matrix. Mirrored or stretched splats now use its covariance mode (`covSplats`); the others keep the normal mode
- Occlusion measured again with the new storage, same 174 points, 10 degrees aside: 1% hid 22%, 2% hid 15%; from behind 11% and 12% stayed visible. Median ray 4.6 ms (139k splats)
- three 0.178: a direct splat shows an error; a progressive one keeps the GLB and downloads nothing
- Levels of detail: checked by letting spark build them while loading (139,410 -> 185,939 splats), not with a file from its build-lod tool
- `e2e/splatScene.spec.ts` makes its own small splats. All 6 tests failed on the build before these fixes

## 2026-12-19: Potree point clouds (prototype, on top of #417)

- Question: can potree-core 2.0.17 read the old `cloud.js` format with three.js 0.187? Yes. Test data: an
  aerial scan, version 1.7, 3,481,512 points, `.bin` nodes, 54 MB, not in this repository. A view of the
  whole scan at 1000 x 700 loaded 128 nodes (744,568 points) without an error.
- potree-core is put inside the package like spark. npm tarball 4,251,125 -> 4,466,373 bytes.
- Gaps in potree-core handled in `potreeAsset.ts`: it reads an error page (404) as points; it skips unknown
  attributes, which shifts the bytes after them; it drops the promise of the points of a node that also has
  a hierarchy file, so a failure left "loading" on screen; it leaves the geometry of the root node.
- Marks hidden behind points: a point is hit within the gap to its neighbours (spacing / 2^level of the
  finest node shown there). 100 marks on the ground and 100 placed 30 m below, seen from above / at 45 degrees:
  half the gap showed 32 / 46 buried marks, the whole gap 0 / 11, twice the gap 0 / 5. Ground marks seen:
  99 / 86, 99 / 83, 98 / 82. Chosen: the whole gap.
- The file's own coordinates are kept (4,514,272 m here), so that notes can use survey coordinates. The line
  of the measuring tool was drawn in 32-bit floats from the origin; it now starts at its first point.
- Speed: median 16.7 ms per frame while rotating with 40 marks (1280 x 800, headless Chromium on a Mac).
- Not checked: PotreeConverter 2 (`metadata.json`) is not recognized; version 1.8 and LAS/LAZ nodes are refused
  or untested; clouds without colour (drawn by height); three.js 0.178; phones; real GPU memory use.

### 2026-12-20, after the code review (6 findings, all fixed)

- Correction to "drawn by height" above: potree-core's height mode takes the z of the scene, which is not up
  after the turn to y up, so a cloud without colours had one flat colour. The colours are now computed from
  the z of the file when a node arrives.
- Colours were too bright: potree-core's default treats the sRGB colours of the file as linear. A grey of 90
  was drawn about 70 levels brighter. Both encodings are now set to the same value.
- Correction to the marks above: the gap is now taken from the finest node shown around each point, not from
  anywhere below its node. Same data, the whole gap: buried marks seen 0 from above, 7 at 45 degrees (was 11);
  ground marks 99 and 82.
- A page or a cut file sent with status 200 left "loading" on screen; now it is an error. A progressive model
  keeps its light version when the cloud is LAS/LAZ or has unknown attributes. The Fit button works when the
  first view misses the cloud.
- `e2e/potreeScene.spec.ts` makes its own small cloud. 6 of its 14 tests failed before these fixes.
