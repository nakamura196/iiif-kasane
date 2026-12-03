# Kasane 本番の検証（IIIF Cookbook 75 行・ユースケース 12 件）

## 測定の条件

| 項目 | 内容 |
|---|---|
| 測定日時 | 2026-11-08 20:36〜21:40（米国太平洋標準時）。UTC では 2026-11-09 04:36〜05:40。Cookbook の 75 行は 20:36 台の 1 回（run-info.json）。ユースケースは同じ日の夜に実行 |
| 対象 | https://kasane.ldas.jp/（本番） |
| 本番の版 | GitHub Pages の配信は、nakamura196/iiif-kasane のコミット 5bd2572d90cbf842ee03b779bf13ac88aa580ed1（「Link to Musubi from the footer's related sites (ja/en) (#307)」）。配信の作成は 2026-11-02 23:43:11 UTC、ページの Last-Modified は 2026-11-02 23:43:20 GMT。測定の前後で変わっていない。ページ自身には版の表示がなく、この版は GitHub の deployments API（環境 github-pages の最新）から取った |
| ブラウザ | Google Chrome 157.0.8103.38（実の Chrome、headless） |
| 自動操作 | Playwright 1.64.0、Node.js v25.6.0、macOS（Darwin 27.2.0） |
| 画面 | 1500×900、言語は ja-JP、同時に開くのは最大 4 ページ |
| Cookbook | IIIF/cookbook-recipes のクローン（コミット 2fa1ec1、2026-11-06）。Manifest は https://iiif.io/api/cookbook/recipe/<フォルダ>/ 以下の公開版 |
| 行の数 | v3 の行 69 ＋ v4 の行 6 ＝ 75（`viewers:` に値のある 69 件、v4 の Manifest が実在する 6 件。一致した）。Manifest・Collection・content state の URL は計 93 本を開いた |

判定の基準と測り方は criteria.md。レシピごとの条件は conditions.cjs。実行は `node measure.cjs`（Cookbook）と `node usecases.cjs`（ユースケース）。

## 集計（Cookbook 75 行）

### 自動測定の結果（cookbook-75.tsv のとおり）

| API | YES | PARTIAL | NO | 計 |
|---|---|---|---|---|
| v3 の行 | 66 | 3 | 0 | 69 |
| v4 の行 | 6 | 0 | 0 | 6 |
| 合計 | 72 | 3 | 0 | 75 |

### 論文に書く値（0040 を基準に合わせて PARTIAL とした）

| API | YES | PARTIAL | NO | 計 |
|---|---|---|---|---|
| v3 の行 | 65 | 4 | 0 | 69 |
| v4 の行 | 6 | 0 | 0 | 6 |
| 合計 | 71 | 4 | 0 | 75 |

0040 の service 版は Image API の回転（/90/）を要求せず、CSS で 90 度回している。見た目は正しいが、criteria.md の「別の方法で代用している場合は PARTIAL」「迷ったら低い方に判定する」に従い、論文では PARTIAL とする（2026-11-08 決定）。自動測定の条件は「結果の向き」で見ているため、cookbook-75.tsv の値は YES のままである。

### PARTIAL の 4 件

- 0040-image-rotation-service: 上記のとおり。Image API の回転の代わりに CSS で回している。
- 0045-css: レシピが指定した外部スタイルシート（https://iiif.io/api/cookbook/recipe/0045-css/style.css）が CORS で読めない（console に 4 件のエラー。先方が CORS のヘッダを付けていない）。2 つの注釈は出るが、作者ごとの文字の色（#f00・#1a1）にならない。備考に「提供側」と書いたが、主題の機能がこのファイルに依存するので YES にはしない。
- 0064-opera-one-canvas: 目次（Range）は時刻つきで出るが、「Atto Secondo」（3971 秒）や「Remainder of Atto Primo」（302 秒）を押しても再生位置が動かない（再生中でも停止中でも）。1 つの Canvas に複数のファイルを並べる作りで、Range への移動が効いていない。単一ファイルの 0026 では同じ操作で移動できる。
- 0309-annotation-collection: 4 件の注釈は出て、まとまりとしても出るが、まとまりの名前が、コレクションのラベル（Newspaper layout markup）ではなく URL（anno_coll.json）で出る。

NO は 0 件。

### 条件の見直しで変わった判定（試運転 → 本測定）

本測定の前に全行を 2 回試運転し、条件の書き方の誤りを直した（criteria.md）。条件を直して YES になったのは次のとおり。Kasane が変わったのではない。

| 行 | 1 回目 | 2 回目 | 本測定 | 直した点 |
|---|---|---|---|---|
| 0011 | NO | YES | YES | 同じ画像のタイルを別の画像と数えていた |
| 0040 | NO | YES | YES | 回転の方法でなく結果で見る。service 版は /90/ を要求せず CSS で代用（備考） |
| 0118 | NO | YES | YES | 複数値は表示言語の配列で判定。画像が出ないのは先方（Wikimedia）の HTTP 400 |
| 0230 | PARTIAL | YES | YES | 日付は年でまとめて出るので、年と「年代順」を見る |
| 0377 | PARTIAL | YES | YES | 画像は「関連資料」を開くと出る |
| 0485 | NO | PARTIAL | YES | ページ送り「2・3 / 5」を読めず、黄色の枠の色の読み取りが誤っていた |
| 0540 | YES | NO | YES | 先方が遅く「読み込み中」のまま測っていた |
| 0599 | NO | PARTIAL | YES | manifest.json は content state の注釈。ドロップ先は画面中央の要素 |
| 0608 | PARTIAL | YES | YES | 主題でない条件（3D 用ボタン）を外した |

## 判定に自信がないもの

- 0040: service 版は Kasane が /0/ を要求して CSS で 90 度回している。見た目は正しい（画面写真）。論文では PARTIAL とする（上記）。
- 0045: 先方の設定が原因だが、色が出ないという結果で PARTIAL とした。
- 0599: 合成のドロップイベントでの確認。実際のブラウザのリンクのドラッグは未確認。
- 0010: 矢印と前へ・次への位置で見た。ページを送ったときの動きは見ていない。
- 0064: 3 回同じ結果。Kasane の不具合と考えているが、先方の mp4 の作りの影響は切り分けていない。
- 0309: グループとしては出ているので、YES とする見方もある。

## 画面写真で人が見て確かめたもの

0035（折り込みは単独 4 / 9 で全面に出る）、0040（css・service とも正しい向き）、0036（本文の上に挿絵が重なる）、0299（領域だけが出る）、0485（黄色の枠と消すボタン、見開き 2・3 / 5）、0540（2 つの Manifest の画像が左右に並ぶ）、0608（3D モデルが描かれる）、ユースケースのうち iiif-geo・globe-georef・curation・browse-edonohanami・genji-hyakunin-diff・bodleian-change-discovery。写真はスクラッチパッドの verify-shots/ にある。

## ユースケース 12 件

詳細は usecases-12.tsv。11 件は「確かめられた」、1 件（wellcome-auth）は「一部確かめられた」。

| id | 対応する仕様 | 結果 |
|---|---|---|
| iiif-geo | IIIF Georeference Extension | 確かめられた（地図・重ねた図・対応点・図が並ぶ） |
| globe-georef | Georeference Extension と 3D | 確かめられた（3D の地球儀と地図が並ぶ）。地名選択での連動は未確認 |
| wellcome-auth | IIIF Auth Flow API 2.0（active） | 一部。開いた直後の注意書きと同意ボタンは確認。同意後は確かめられなかった |
| degraded-auth | Auth Flow API 2.0（substitute） | 確かめられた（hyakki17-degraded から hyakki17/full?_auth=1 へ。ボタンが Withdraw agreement に） |
| degraded-auth-3d | Auth Flow API 2.0（substitute、3D） | 確かめられた（ueno-degraded/model.glb から ueno/model.glb?exp=… へ。ボタンが「同意を取り消す」に） |
| mdz-content-search | IIIF Content Search API | 確かめられた（「petrus」7 件を一覧と画像上の枠で表示）。一覧を押してページへ移る操作は未確認 |
| hyakki-ruler | IIIF physdim | 確かめられた（物差し 50〜750 と「0 cm」）。拡大での細分化は未確認 |
| curation | IIIF Curation | 確かめられた（2 冊 8 か所の目次、4 番目で開き、領域に黄色の枠） |
| curation-search | Curation と検索ページ | 確かめられた（121 件中 121 件、「男性」で 10 件）。NDL が 429 を返し画像は出なかった（提供側） |
| genji-hyakunin-diff | Curation と比較ページ | 確かめられた（重ねる・色分けで 2 つの版が重なる） |
| browse-edonohanami | Curation と一覧ページ（3D の空間） | 確かめられた（121 点、カード 151 要素、「球」で位置が変わる）。NDL の 429 でカードの絵は出なかった（提供側） |
| bodleian-change-discovery | IIIF Change Discovery API | 確かめられた（100 件中 100 件、絞り込みの項目、画像 42）。読み込みに 1〜3 分 |

### 確かめられなかったもの

- wellcome-auth の同意後: 「Accept Terms and Open」を押すと先方（Wellcome）の認証ページがポップアップで開き（https://iiif.wellcomecollection.org/auth/v2/access/clickthrough）、「Confirm authentication with DLCS」と出るだけで完了しない。ポップアップは 404 を 1 件返し、Kasane のトークン取得（auth/v2/access/token）は 401 を返し続け、30 秒待っても「認証しています...」のまま。Kasane の不具合か先方・自動操作の事情かは切り分けていない。

### 3D の 2 点間の測定

「測る」ボタン、2 点のクリック、距離の表示まで確かめられた例は 3 つ（raw/usecases-raw.json の measure3d）。

- degraded-auth-3d（https://iiif-auth-demo.ldas.jp/manifest/degraded3d/ueno.json）: 同意前の軽い点群で 43.4 m、同意後の高精細でも 43.4 m。ボタンは最初から出る。
- ueno（https://nakamura196.github.io/hongo-campus-iiif/ueno.json、ユースケース id は ueno）: 「同意して表示」を押してから 65.2 m。
- ボタンが出なかったもの: globe-annotations、Cookbook 0608（実寸が無い）。実寸（spatialScale）のある 3D だけに出る。

測った 2 点は任意の点で、距離が実寸と合うかは確かめていない。12 件のうち該当するのは degraded-auth-3d。

## このフォルダのファイル

- criteria.md: 判定の基準・測り方・試運転で直した条件
- recipes.json: 75 行と開いた URL（93 本）
- lib.cjs・conditions.cjs・measure.cjs: Cookbook の測定
- usecases.cjs: ユースケース
- cookbook-75.tsv・usecases-12.tsv・run-info.json: 結果と環境
- raw/: 生データと試運転の表

再現には Node.js、Playwright（環境変数 PLAYWRIGHT_PATH で場所を指定）、実の Google Chrome が要る。本番の版は gh が使えるときだけ記録される。
