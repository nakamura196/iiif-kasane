#!/usr/bin/env python3
"""Wikidata P6108 から、これまでの標本に無いホストの Manifest を抽出する（protocol.md 2026-11-30）。
使い方: python3 newhosts/pick.py  （real-manifests/ で実行）"""
import gzip, hashlib, urllib.parse, glob
from pathlib import Path
SEED = "kasane-infosta-2026-11-30-newhosts"
PER_HOST = 3
EXCLUDE = {x.strip().lower() for x in Path("exclude-hosts.txt").read_text().split() if x.strip()}
SUFFIX = ("u-tokyo.ac.jp", "ldas.jp", "nijl.ac.jp", "ndl.go.jp", "biblissima.fr", "github.io", "githubusercontent.com")
def host(u): return (urllib.parse.urlsplit(u).hostname or "").lower()
def reg(x):
    p = x.split(".")
    n = 3 if len(p) >= 3 and len(p[-1]) == 2 and p[-2] in ("ac", "co", "go", "or", "ne", "ed", "lg", "gr") else 2
    return ".".join(p[-n:])
used = set()
for f in ["sample.tsv", "shakedown.tsv"] + glob.glob("followup/*.tsv"):
    for l in Path(f).read_text().splitlines()[1:]:
        if l.strip(): used.add(l.split("\t")[0].lower())
used_reg = {reg(x) for x in used}
h = lambda s: hashlib.sha256((SEED + ":" + s).encode()).hexdigest()
pool = {}
for l in gzip.open("newhosts/p6108.tsv.gz", "rt").read().splitlines()[1:]:
    p = l.split("\t")
    if len(p) < 2: continue
    item, m = p[0].strip("<>"), p[1].strip('"<>')
    if not m.startswith("http"): continue
    x = host(m)
    if x in EXCLUDE or x.endswith(SUFFIX) or x in used or reg(x) in used_reg: continue
    pool.setdefault(x, {})[m] = item
n = 0
with open("newhosts/newhosts.tsv", "w") as t:
    t.write("host\tsource\tmanifest\n")
    for x in sorted(pool):
        for m in sorted(pool[x], key=h)[:PER_HOST]:
            t.write(f"{x}\tWD:{pool[x][m]}\t{m}\n"); n += 1
print("hosts", len(pool), "rows", n, "excluded-used", len(used))
