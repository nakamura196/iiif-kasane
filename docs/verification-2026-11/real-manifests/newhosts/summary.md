# Sample 2 (new hosts): summary

Measured 2026-11-30 20:30–22:55 UTC on the current site (055797b) and on the Mirador embed page, 380 manifests from 173 hosts (`newhosts.tsv`). Conditions in `../protocol.md` (2026-11-30 entries).

## Verdicts after checking the screenshots

The automatic verdicts were checked against every Kasane screenshot (380) and the Mirador screenshots of the rows where the two viewers or the photos could differ (28). The check was done by Claude subagents (`photo-check/result-*.tsv`); row 34 was judged by the coordinating Claude session. The author has not yet checked them.

| | Kasane | Mirador |
|---|---|---|
| Automatic verdict OK | 167 | 165 |
| After the photo check | 188 (85 hosts) | 176 |

- Automatic FAIL but displayed (Kasane, 22 rows): mostly an image host different from the service host, or a probe (Node fetch) refused while the browser was served (dams.llgc.org.uk, 403 to the probe).
- Automatic OK but not displayed: Kasane 1 (row 34, the image is drawn above the viewport); Mirador 2 (Courtauld 177, 178, blank).
- Both viewers displayed 168; only Kasane 20; only Mirador 8; neither 184.
- Kasane by version: Presentation 2 117/171, 3 56/74, other 15/135 (includes 6 URLs of an Image API service rather than a manifest; Kasane displayed all 6 directly).
- Only one row is from a .jp host.

## The 192 rows Kasane did not display

| Group | Rows | Hosts |
|---|---|---|
| The headless browser refused by the provider (403 or reset for `HeadlessChrome`, 2xx for `Chrome`; `out/ua-check.tsv`) | 34 | 18 |
| Manifest not retrieved (4xx, 5xx, connection failure) | 79 | 37 |
| URL is not JSON (HTML pages etc.) | 28 | 21 |
| Manifest without CORS | 9 | 4 |
| Image request failed (CORS 12, HTTP 2) | 14 | 7 |
| No body on the first Canvas, or no Canvas | 13 | 9 |
| Not displayed by either viewer, cause not separated (genovefa 3, polona 2, Courtauld 2) | 7 | 3 |
| Displayed by Mirador but not by Kasane | 8 | 4 |

The 34 refused rows were not re-measured with a different user agent, because that would bypass the providers' controls on automated access (protocol entry of 2026-11-30, after the results).

## Kasane-side issues (Mirador displays, Kasane does not)

- api.fitz.ms (3): image service declared with the Image API 1 context; Kasane does not request info.json.
- content.staatsbibliothek-berlin.de (3): Presentation 2; Kasane shows 「この画像はありません」. Not yet diagnosed.
- iiif-collection.lib.uchicago.edu (1): Presentation 3 with motivation "Painting" (the specification uses "painting").
- apicollections.parismusees.paris.fr (1, row 34): the image is placed above the viewport.

Per-row groups: `out/final.tsv`.
