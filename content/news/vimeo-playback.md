---
date: 2026-12-16
title.ja: Vimeo の動画をマニフェストからそのまま再生できるようになりました
title.en: Play Vimeo videos directly from a IIIF manifest
action.viewer: https://kasane.ldas.jp/manifests/sample-manifest-vimeo.json
---

## ja

IIIF マニフェストの Video 本体に Vimeo の URL を書くだけで、映像ファイルを複製せずに Vimeo の埋め込みプレーヤーで再生できるようになりました（限定公開のハッシュ付き URL にも対応しています）。右パネルの注釈や文字起こしとの時刻同期、WebVTT 字幕の重ね表示、動画上への被写体枠の重ね描きも、通常の動画ファイルと同じように動きます。npm パッケージ iiif-kasane v0.6.0 にも含まれています。

## en

IIIF Kasane can now play videos hosted on Vimeo when a Vimeo URL (including unlisted hash URLs) is given as the Video painting body, without copying the video file. Timed annotations, transcripts, WebVTT caption overlays, and spatial boxes drawn over the video stay synchronized just like file-based videos. This support is also included in the iiif-kasane v0.6.0 npm package.
