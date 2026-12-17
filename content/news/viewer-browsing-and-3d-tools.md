---
date: 2026-12-17
title.ja: ビューアの閲覧機能（画像調整・回転・ギャラリー・ショートカット等）と 3D パーツ色分けを追加しました
title.en: Added viewer browsing tools (image adjustments, rotation, gallery, shortcuts) and 3D attribute coloring
action.viewer: https://dl.ndl.go.jp/api/iiif/1288371/manifest.json
action.params: tab=imageTools&canvas=5
usecases: meizukushi-ocr
---

## ja

2D 画像の「表示調整」タブに明るさ・コントラスト・彩度・グレースケール・白黒反転、自由回転・左右反転、単頁／見開き／連続スクロールや開き方向の手動切替を追加しました。あわせて、複数ページ資料向けのメイン領域ギャラリー表示、画面下部のサムネイル帯、全画面表示、キーボードショートカットと `?` 操作一覧、さらに 3D モデルの glTF `extras` 属性による色分け・パーツ ON/OFF 切替にも対応しています。ヘッダーにあったマニフェストへのリンクは「資料情報」タブ末尾に整理しました。

## en

The viewer now includes a Display Adjustments tab for 2D images with brightness, contrast, saturation, grayscale, invert, free rotation, horizontal flip, and manual overrides for viewing mode (single, paged, continuous) and reading direction. Multi-page materials also gain a main-area gallery grid, a toggleable bottom thumbnail strip, fullscreen mode, and keyboard shortcuts with a `?` help dialog, while 3D models support automatic color-coding by glTF `extras` attributes and per-part visibility toggles. The IIIF manifest link previously in the header has been moved to the bottom of the Resource Information tab.
