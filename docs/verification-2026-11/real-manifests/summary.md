# 実 Manifest の検証の結果（2026-11-08 実施）

本番 5bd2572d。測定 UTC 2026-11-09 05:40〜05:55。手順は protocol.md、結果は out/result.tsv・out/raw.json。写真は作業用の一時領域にあり、代表は ../author-check.pdf。

| 区分 | 件数 |
|---|---|
| 標本 | 116 件・40 host（海外 18 件・国内 98 件） |
| 自動判定 OK | 90 |
| 写真で表示を確認（自動は FAIL） | 1（k=0 慶應、縦に細長い画像で 200px の条件に満たない） |
| 音声（判定の対象外） | 2（k=61・62 Princeton。プレーヤーは出たが再生は未確認） |
| 表示できない | 23 |

上の「写真で確認」は Claude による。著者の確認は未了。

版別（Manifest を読めた 109 件）: 第 2 版 70 件中 54 件表示、第 3 版 39 件中 37 件表示（ほかに音声 2 件）。

表示できない 23 件の内訳:

| 原因 | 件数 | 内容 |
|---|---|---|
| nonconformant-body | 12 | 第 2 版の resource の @type が oa:Annotation。URL の形が共通する 4 host（aomori、musetheque の 3 つ）。画像サービスは応答する。Kasane は「この画像はありません」と表示。仕様外の記述への対応は Kasane 側で可能（未対応） |
| manifest-http | 4 | jpsearch.go.jp 3 件（Origin ヘッダ付きの要求に CloudFront が 403 を返す。Origin なしなら 200）、textgridlab 1 件（500） |
| manifest-parse | 3 | 広島市公文書館の host。HTTP 202 で本文が空 |
| no-first-body | 2 | Canvas が 0 件の Manifest（鳥取、dh-jac）。Kasane は「表示できる内容がありません」 |
| image-http | 2 | 画像取得の失敗（ERR_HTTP2_PROTOCOL_ERROR、ERR_BLOCKED_BY_ORB） |

限界: host ごとに 3 件の機械的な抽出で、IIIF 全体の推定ではない。最初の Canvas が表示されるかだけを見ている。一覧を取得できない機関は枠から外れた（frame.tsv）。

訂正（2026-11-08）: 表の nonconformant-body の「仕様外」は言い過ぎだった。Presentation API 2.1 の本文は resource の @type について「should have an @type of dctypes:Image」（推奨）と書く。原因の名前は `nonconformant-body` のまま残すが、論文では「仕様が推奨する dctypes:Image と異なる」と書き、対処できる側をビューアと提供機関の両方とする。判定（表示できない）は変わらない。
