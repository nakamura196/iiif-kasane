import { contentParam } from 'iiif-kasane/core';
import { withBasePath } from '@/lib/basePath';
import type { ViewerTab } from '@/lib/viewerTabs';

export interface Sample {
  id: string;
  media: 'image' | 'audio' | 'video' | '3d' | 'mixed';
  title: { ja: string; en: string };
  note: { ja: string; en: string };
  manifest: string;
  // 開いたあとに選ぶタブ
  tab?: ViewerTab;
}

// このサイトの検査用マニフェスト（/samples/kasane）。
// IIIF Cookbook のレシピは cookbookRecipes.ts にあり、/samples に一覧で出す。
export const SAMPLES: Sample[] = [
  // 3D モデルへのアノテーションが Kasane の中心の機能なので、一覧の先頭に置く
  {
    id: 'globe-annotations', media: '3d',
    title: { ja: '地球儀とアノテーション', en: 'Globe with annotations' },
    note: {
      ja: '『石淵家地球儀』（菊池市立図書館所蔵）の 3D モデルの地名に、アノテーションを付けた例。一覧の地名を押すと、その場所へ視点が移ります',
      en: 'Annotations on place names of a 3D model of the Ishibuchi family globe (Kikuchi City Library). Click a place in the list to move the view there',
    },
    manifest: withBasePath('/manifests/sample-manifest-with-annotations.json'), tab: 'annotations',
  },
  {
    id: 'globe-viewpoints', media: '3d',
    title: { ja: '地球儀と視点', en: 'Globe with viewpoints' },
    note: {
      ja: '同じ地球儀の Scene に、3 つの視点（PerspectiveCamera）を書いた例。最初の視点「日本」で開き、右上のボタンで「ヨーロッパ」「真上」に切り替えられます',
      en: 'The same globe with three viewpoints (PerspectiveCamera) in its Scene. It opens at the first one, Japan; the buttons at the top right switch to Europe and From above',
    },
    manifest: withBasePath('/manifests/sample-manifest-viewpoints.json'),
  },
  {
    id: 'spacesuit-story', media: '3d',
    title: { ja: '宇宙服の 3D ツアー', en: '3D tour of a spacesuit' },
    note: {
      ja: 'IIIF 3D 作業部会の例の宇宙服に、隠した視点（Camera）と順に進む注釈の頁（behavior: sequence）でツアーを書いた検証用の例。「次へ」で視点が全体・手袋・ヘルメット・背中と移ります。段の本文は仮のものです',
      en: 'A test of a tour on the spacesuit from the IIIF 3D TSG examples, written with hidden Cameras and an annotation page with behavior "sequence". "Next" moves the view through the whole suit, the glove, the helmet and the back. The step texts are placeholders',
    },
    manifest: withBasePath('/manifests/sample-manifest-story-3d.json'), tab: 'story',
  },
  {
    id: 'smithsonian-triceratops', media: '3d',
    title: { ja: 'スミソニアンのトリケラトプス（Voyager のツアー）', en: 'Smithsonian Triceratops (Voyager tour)' },
    note: {
      ja: 'スミソニアン（国立自然史博物館）の Voyager のシーンを、scripts/svx-to-iiif.mjs で IIIF に変換した例。8 段のツアーと 9 件の注釈が、視点ごと移ります。模型はスミソニアンの配信元から直接読みます（CC0）',
      en: 'A Smithsonian Voyager scene (National Museum of Natural History) converted to IIIF with scripts/svx-to-iiif.mjs. The 8-step tour and 9 annotations keep their viewpoints. The model is loaded straight from the Smithsonian (CC0)',
    },
    manifest: withBasePath('/manifests/si-triceratops.json'), tab: 'story',
  },
  {
    id: 'uthina-3d-parts', media: '3d',
    title: { ja: '3D モデルの属性色分け・パーツ切替（ウティナ）', en: '3D attribute coloring and part toggles (Uthina)' },
    note: {
      ja: 'Roman West 3D Atlas（小川潤氏）のウティナ・ラベリイ家の邸宅モデル。glTF の extras 属性を自動検出して色分けし、屋根や柱などパーツ単位の表示切替と、軽量版・詳細版の Choice 切替ができます',
      en: 'Domus Laberiorum (Uthina) from Roman West 3D Atlas by Jun Ogawa. Automatically color-codes meshes by glTF extras attributes, toggles parts such as roofs and columns, and switches between light and detailed models via Choice',
    },
    manifest: withBasePath('/manifests/uthina-laberii-demo.json'), tab: 'modelParts',
  },
  {
    id: 'rotunde-3d-tiles', media: '3d',
    title: { ja: 'ロトゥンデの噴水（3D Tiles）', en: 'Rotunde fountain (3D Tiles)' },
    note: {
      ja: '1873 年のウィーン万国博覧会で会場のロトゥンデに置かれ、現在はグラーツの市立公園にある噴水の 3D モデル（noe-3d.at、CC BY-NC 4.0）。3D Tiles に分割してあり、近づくと細かい段階のタイルに替わります',
      en: 'A 3D model of the fountain that stood in the Rotunde at the 1873 World’s Fair in Vienna, now in the Graz City Park (noe-3d.at, CC BY-NC 4.0). It is split into 3D Tiles, and finer tiles load as you move closer',
    },
    manifest: 'https://kasane-samples.ldas.jp/rotunde/manifest.json',
  },
  {
    id: 'gardos-tower-splats', media: '3d',
    title: { ja: 'ガルドシュ塔（3D ガウシアンスプラット）', en: 'Gardoš tower (3D Gaussian splats)' },
    note: {
      ja: 'ベオグラードの塔を、ドローンの写真 206 枚から約 65 万個のガウシアンで表した例（Mladen Milić、CC BY-NC 4.0）。ファイルは上下が逆なので、マニフェストの RotateTransform で向きを直しています',
      en: 'A tower in Belgrade, shown as about 650,000 Gaussians made from 206 drone photos (Mladen Milić, CC BY-NC 4.0). The file is upside down, so the manifest turns it with a RotateTransform',
    },
    manifest: 'https://kasane-samples.ldas.jp/gardos-tower/manifest.json',
  },
  {
    id: 'utah-capitol-points', media: '3d',
    title: { ja: 'ユタ州議事堂（点群）', en: 'Utah State Capitol (point cloud)' },
    note: {
      ja: '航空レーザー測量の点群、約 348 万点（ユタ州と協力機関、OpenTopography 配布、CC BY 4.0）。Potree 形式に分割してあり、見ている範囲に必要な点を読み込みます',
      en: 'An airborne lidar point cloud of about 3.48 million points (State of Utah and partners, distributed by OpenTopography, CC BY 4.0). It is split into the Potree format, and the points needed for the view are loaded',
    },
    manifest: 'https://kasane-samples.ldas.jp/utah-capitol/manifest.json',
  },
  {
    id: 'uthina-panorama-360', media: 'image',
    title: { ja: '360° パノラマ写真（ウティナ 4 地点）', en: '360° equirectangular panoramas (Uthina, 4 viewpoints)' },
    note: {
      ja: 'Roman West 3D Atlas（小川潤氏）のウティナ・ラベリイ家の邸宅 写実版 360° パノラマ 4 地点を 1 つのマニフェストにまとめた例。behavior: ["equirectangular"] で自動判定し、ドラッグで見渡し・平面 (2D) 切替・ギャラリー移動ができます',
      en: 'Four 360° equirectangular panoramas of Domus Laberiorum (Uthina) from Roman West 3D Atlas by Jun Ogawa in one manifest. Auto-detected via behavior: ["equirectangular"] with interactive drag-to-look, flat 2D toggle, and gallery navigation',
    },
    manifest: withBasePath('/manifests/uthina-laberii-photo-demo.json'),
  },
  {
    id: 'video-transcript', media: 'video',
    title: { ja: '動画と時刻つき文字起こし', en: 'Video with timed transcript' },
    note: {
      ja: '字幕と同じ VTT を文字起こしにも指定。行を押すと再生位置が移り、再生に合わせて強調されます',
      en: 'The same VTT as captions and as transcript. Click a line to seek; the current line is highlighted',
    },
    manifest: withBasePath('/manifests/sample-manifest-video-transcript.json'), tab: 'transcript',
  },
  {
    id: 'video-objects', media: 'video',
    title: { ja: '動画の中の人の枠', en: 'Boxes on people in a video' },
    note: {
      ja: '動画の時間と範囲を指す注釈（#t=…&xywh=…）の例。ArchiveBase の Video Search が AI で見つけた人の枠（目で確かめて、確かに人のものだけを残した）が、その時間だけ動画の上に出ます。一覧を押すと、その時刻へ移ります',
      en: 'Annotations on a time and a region of a video (#t=…&xywh=…). Boxes on people that ArchiveBase Video Search found with AI (checked by eye, keeping only those that really show a person) appear over the video at their time. Click one in the list to go there',
    },
    manifest: withBasePath('/manifests/sample-manifest-video-objects.json'), tab: 'canvasAnnotations',
  },
  {
    id: 'vimeo-video', media: 'video',
    title: { ja: 'Vimeo の動画をマニフェストから再生', en: 'Play a Vimeo video from a manifest' },
    note: {
      ja: 'Vimeo に置いた動画（沖縄アーカイブ研究所、CC BY 4.0）の URL を body に書くだけで、映像ファイルを複製せずに Vimeo の埋め込みプレーヤーで再生できます。時刻つき注釈や動画上の枠の重ね描きにも対応しています',
      en: 'Put a Vimeo URL as the painting body to play the video in Vimeo\'s embedded player without copying the file (Okinawa Archives Laboratory, CC BY 4.0). Timed annotations and spatial boxes over the video stay synchronized',
    },
    manifest: withBasePath('/manifests/sample-manifest-vimeo.json'),
  },
  {
    id: 'physdim-hyakki', media: 'image',
    title: { ja: '実寸の物差し: 百鬼夜行図', en: 'Physical ruler: Hyakki Yagyo scroll' },
    note: {
      ja: '横長の絵巻（約 7.9 m）の例。キャンバスに実寸（physdim）が書いてあるので、画像の上端と左端に物差しが出ます。拡大すると目盛りが細かくなります。左上の歯車で単位（mm・cm・in）や色を変えられます',
      en: 'A long handscroll (about 7.9 m). The Canvas carries its physical size (physdim), so a ruler appears along the top and left edges and its ticks get finer as you zoom. The gear at the top left changes the unit (mm, cm, in) and colours',
    },
    manifest: withBasePath('/manifests/physdim-hyakki.json'),
  },
  {
    id: 'mixed-containers', media: 'mixed',
    title: { ja: '画像・3D・動画・音声を 1 つに', en: 'Image, 3D, video and audio in one manifest' },
    note: {
      ja: 'IIIF Presentation 4 では、1 つのマニフェストに Canvas（画像・動画）、Scene（3D）、Timeline（音声）を並べられます。IIIF Cookbook の 4 つのレシピのコンテンツを組み合わせた見本です。次へ送ると、件ごとに表示が切り替わります',
      en: 'In IIIF Presentation 4, one manifest can hold Canvases (image, video), a Scene (3D) and a Timeline (audio). A sample combining the content of four IIIF Cookbook recipes. Step through it and the display switches with each item',
    },
    manifest: withBasePath('/manifests/sample-manifest-mixed.json'), tab: 'pages',
  },
  {
    id: 'multi-target', media: 'image',
    title: { ja: '複数の場所を指す注釈:『黄金虫』', en: 'Annotations with several targets: Le Scarabée d’or' },
    note: {
      ja: '1 件の注釈が複数の場所を指す例です。蔵書印の注釈は 3 つのページを指し、「ほかの対象」のリンクで相手のページの印へ移れます。ランタンの注釈は同じページの 2 か所を指し、枠が 2 つ出ます。画像は IIIF Cookbook から（Gallica / フランス国立図書館）',
      en: 'One annotation can point at several places. The one on the library stamps has targets on three pages, and its “Also on” links go to the stamp on the other page. The one on the lanterns has two places on one page, with a box on each. Images from the IIIF Cookbook (Gallica / BnF)',
    },
    manifest: withBasePath('/manifests/sample-manifest-multi-target.json'), tab: 'canvasAnnotations',
  },
];

// 「開く」の行き先（/viewer）。一覧の画面と、サムネイルを撮るスクリプトの両方で使う
export const sampleHref = (s: Sample): string =>
  `/viewer?${contentParam(s.manifest)}${s.tab ? `&tab=${s.tab}` : ''}`;

// サムネイル（scripts/capture-thumbnails.mjs で撮った画面）。public/ からのパス
// sampleThumbnailPath は basePath なし（og:image など metadataBase からの URL 用）、sampleThumbnail は画面の <img> 用
export const sampleThumbnailPath = (s: Sample): string => `/thumbnails/samples/${s.id}.webp`;
export const sampleThumbnail = (s: Sample): string => withBasePath(sampleThumbnailPath(s));

export const sampleById = (id: string): Sample | undefined => SAMPLES.find((s) => s.id === id);
