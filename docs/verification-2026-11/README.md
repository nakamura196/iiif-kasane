# Verification of IIIF Kasane, November 2026

This folder holds the criteria, tools, samples and results behind the verification reported in
Nakamura and Ogawa, "Development of a IIIF viewer supporting multiple specification versions and content types,
and its verification using the IIIF Cookbook and manifests published by other institutions" (submitted to
*Joho no Kagaku to Gijutsu*). Most notes are in Japanese because the paper is in Japanese.

All dates in the paper are Pacific Standard Time. Timestamps inside the files are UTC.

## Deployed versions measured

| Label in the paper | Commit | Deployed (UTC) | Measured |
|---|---|---|---|
| Before the fix | 5bd2572 | 2026-11-02 23:43 | Sample 1 (116 manifests) |
| After the fix | 91ead38, then 43fdce2 (font loading only) | 2026-11-09 06:51 / 06:57 | Cookbook 75 rows, the 92 manifests |
| Current site | 055797b | 2026-11-29 15:03 | Sample 2 (new hosts) |

`rerun-17d919f/` is an intermediate measurement (a fallback to lower image sizes, PR #314) that the paper no longer reports.

## Cookbook (Section 4.2 of the paper)

- `criteria.md`: the criteria for YES / PARTIAL / NO, written before measurement; the note on recipe 0064 was added after measurement.
- `conditions.cjs`, `measure.cjs`, `lib.cjs`, `recipes.json`: the checks for each row and the runner (Playwright with headless Chrome, 1500×900, locale ja-JP, four pages at a time).
- `raw/shakedown*-cookbook-75.tsv`: the two trial runs on the same 75 rows that were used to correct the conditions; `summary.md` lists the nine rows whose verdict went up.
- `rerun-91ead38/cookbook/cookbook-75.tsv`: the verdicts reported in Table 2. `rerun-91ead38/cookbook-0064/`: the re-run of 0064 under the corrected condition.
- `repeats/`: four runs on 5bd2572 with identical verdicts (`stability.tsv`).
- `argon-75.tsv`, `argon-adjudication.tsv`, `compare_argon.py`: the reference verdicts by a generative AI model (gemini-4-argon-high), given each row's criterion and still screenshots but not our verdict, and the review of the 17 rows that disagreed. The per-row prompts and images were not preserved.

## Related specifications (Section 4.4)

- `usecases.cjs`, `usecases-12.tsv`: the 12 public examples, what was checked and what was not.

## Manifests not used in development (Section 4.3)

- `real-manifests/protocol.md`: the protocol, with every change dated and written before the measurement it applies to.
- `real-manifests/real.cjs`: the runner and the display check (an image response from the image host, and a luminance standard deviation of at least 3 in the largest drawing element over 200×200 pixels).
- Sample 1: `harvest.py`, `exclude-hosts.txt`, `frame.tsv`, `sample.tsv` (116 manifests, 40 hosts), `shakedown.tsv` (trial sample), `out/result.tsv` (before the fix), `followup/followup.tsv` and `rerun-91ead38/followup-92/result.tsv` (the 92 manifests from the same hosts, after the fix).
- Sample 1 source A, `iiif-universe.json`, is not copied here; it is the file of the same name in github.com/ryanfb/iiif-universe (see `protocol.md`).
- Sample 2: `newhosts/pick.py`, `newhosts/p6108.tsv.gz` (all IIIF manifest URLs on Wikidata, property P6108, retrieved 2026-11-30), `newhosts/newhosts.tsv`, `newhosts/out/result.tsv` (Kasane, automatic verdicts), `newhosts/mirador/result.tsv` (Mirador embed page with default settings, used only to locate the cause of failures), `newhosts/ua_check.py` and `newhosts/out/ua-check.tsv` (which hosts refuse a headless browser), `newhosts/out/category.json` (cause of each failure), `newhosts/photo-check/` (the screenshot check), `newhosts/out/final.tsv` (final verdict per row), and `newhosts/summary.md` (the numbers in the paper).
- Screenshots of sample 2 (1,197 files, Kasane and Mirador) are deposited at Zenodo, https://doi.org/10.5281/zenodo.24795887. They show collection images under each institution's own terms, so the files are shared on request rather than redistributed here.
- `rerun-91ead38/real-116/`, `rerun-91ead38/mirador-116/`: intermediate measurements of sample 1 after the fix, not reported in the paper.

The screenshots of the earlier measurements were kept in a temporary directory and were not preserved.
