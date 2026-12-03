#!/usr/bin/env python3
"""開発に使っていない機関の実 Manifest を、公開の一覧から機械的に抽出する（protocol.md）。

使い方: python3 harvest.py <universe.json> <除外する host の一覧> <出力先>

抽出元:
  A. iiif-universe.json（ryanfb/iiif-universe、海外の機関の Collection の一覧）
  B. ジャパンサーチの横断検索 API（f-contents=iiif、データベースごと）
除外: Kasane のリポジトリに現れる host、東京大学（u-tokyo.ac.jp）、著者のサイト（ldas.jp）、
      集約サイトの Biblissima。
抽出: seed と URL の SHA-256 の順に並べ、host ごとに先頭 PER_HOST 件を本測定、続く TRY 件を試運転に使う。
"""
import concurrent.futures as cf
import hashlib
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

SEED = "kasane-infosta-2026-11-08"
PER_HOST = 3
TRY = 1
MAX_FETCH = 40      # 1 機関で開く Collection の上限
ENOUGH = 300        # 1 機関でこの数の Manifest が集まれば打ち切る
JS_SAMPLES = 24     # ジャパンサーチの 1 データベースから取る候補の数
JS_MAX_OFFSET = 9999
UA = {"User-Agent": "iiif-viewer-evaluation/1.0 (research; contact via github.com/nakamura196/iiif-kasane)", "Accept": "application/json, application/ld+json"}

universe_path, exclude_path, out_dir = map(Path, sys.argv[1:4])
out_dir.mkdir(parents=True, exist_ok=True)
EXCLUDE = {x.strip().lower() for x in exclude_path.read_text(encoding="utf8").split() if x.strip()}
EXCLUDE_SUFFIX = ("u-tokyo.ac.jp", "ldas.jp", "nijl.ac.jp", "ndl.go.jp", "biblissima.fr", "github.io", "githubusercontent.com")


def h(s):
    return hashlib.sha256((SEED + ":" + s).encode()).hexdigest()


def host(u):
    return (urllib.parse.urlsplit(u).hostname or "").lower()


def excluded(u):
    x = host(u)
    return x in EXCLUDE or x.endswith(EXCLUDE_SUFFIX)


def get(u, timeout=40):
    req = urllib.request.Request(u, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf8", "replace"))


def uid(o):
    if isinstance(o, str):
        return o
    return o.get("@id") or o.get("id") or ""


def kind(o):
    if isinstance(o, str):
        return ""
    t = o.get("@type") or o.get("type") or ""
    return t.split(":")[-1].lower()


def walk(name, top):
    """Collection をたどって Manifest の URL を集める"""
    seen, todo, found, fetched, err = set(), [top], set(), 0, ""
    while todo and fetched < MAX_FETCH and len(found) < ENOUGH:
        todo.sort(key=h)
        u = todo.pop(0)
        if u in seen:
            continue
        seen.add(u)
        try:
            d = get(u)
        except Exception as e:  # 一覧が取れない機関は標本に入らない。件数は frame.tsv に残す
            err = f"{type(e).__name__}: {e}"[:120]
            fetched += 1
            continue
        fetched += 1
        err = ""
        for m in d.get("manifests", []) or []:
            found.add(uid(m))
        for c in (d.get("collections", []) or []):
            todo.append(uid(c))
        for x in (d.get("members", []) or []) + (d.get("items", []) or []):
            k = kind(x)
            if k == "manifest":
                found.add(uid(x))
            elif k == "collection":
                todo.append(uid(x))
        time.sleep(0.3)
    return name, top, sorted(x for x in found if x.startswith("http")), err


def js_pick(db, hit):
    urls, err = {}, ""
    lim = min(hit, JS_MAX_OFFSET)
    offs = sorted({int(h(f"{db}:{k}"), 16) % lim for k in range(JS_SAMPLES)})
    for o in offs:
        q = f"https://jpsearch.go.jp/api/item/search/jps-cross?f-contents=iiif&f-db={urllib.parse.quote(db)}&size=1&from={o}"
        try:
            lst = get(q).get("list") or []
        except Exception as e:
            err = f"{type(e).__name__}: {e}"[:120]
            continue
        for it in lst:
            c = it.get("common", {})
            u = c.get("iiifUrl")
            if u:
                urls[u] = it.get("id", "")
        time.sleep(0.25)
    return db, urls, err


frame, pool = [], {}  # pool: host -> {url: source}

# A. iiif-universe
tops = [(uid(c) and (c.get("label") or c.get("@id")), uid(c)) for c in json.load(open(universe_path, encoding="utf8"))["collections"]]
targets = []
for name, u in tops:
    if excluded(u) or "wellcome" in u or "stanford" in u:
        frame.append(["A", name, u, "除外（開発で使用または著者関係）", 0, ""])
    else:
        targets.append((name, u))
with cf.ThreadPoolExecutor(6) as ex:
    for name, top, found, err in ex.map(lambda t: walk(*t), targets):
        use = [m for m in found if not excluded(m)]
        frame.append(["A", name, top, "取得不可" if not found else "対象", len(use), err])
        for m in use:
            pool.setdefault(host(m), {})[m] = "A:" + str(name)

# B. ジャパンサーチ
facets = get("https://jpsearch.go.jp/api/item/search/jps-cross?f-contents=iiif&size=0")["facets"]
dbs = next(f["counts"] for f in facets if f["key"] == "db")
with cf.ThreadPoolExecutor(4) as ex:
    for db, urls, err in ex.map(lambda t: js_pick(*t), sorted(dbs.items())):
        use = [u for u in urls if not excluded(u)]
        status = "取得不可" if not urls else ("対象" if use else "除外（開発で使用または著者関係）")
        hosts = ",".join(sorted({host(u) for u in urls}))
        frame.append(["B", db, hosts, status, len(use), err])
        for u in use:
            pool.setdefault(host(u), {})[u] = "B:" + db

with open(out_dir / "frame.tsv", "w", encoding="utf8") as f:
    f.write("source\tname\ttop_or_hosts\tstatus\tcandidates\tlast_error\n")
    for r in frame:
        f.write("\t".join(str(x) for x in r) + "\n")

with open(out_dir / "sample.tsv", "w", encoding="utf8") as t, open(out_dir / "shakedown.tsv", "w", encoding="utf8") as s:
    head = "host\tsource\tmanifest\n"
    t.write(head)
    s.write(head)
    for x in sorted(pool):
        ms = sorted(pool[x], key=h)
        for m in ms[:PER_HOST]:
            t.write(f"{x}\t{pool[x][m]}\t{m}\n")
        for m in ms[PER_HOST:PER_HOST + TRY]:
            s.write(f"{x}\t{pool[x][m]}\t{m}\n")
# 修正版の測定用（protocol.md の記録 2026-11-08）: 本測定にも試運転にも使っていない、host ごとの 5〜7 件目
with open(out_dir / "followup.tsv", "w", encoding="utf8") as t:
    t.write("host\tsource\tmanifest\n")
    for x in sorted(pool):
        for m in sorted(pool[x], key=h)[PER_HOST + TRY:PER_HOST + TRY + PER_HOST]:
            t.write(f"{x}\t{pool[x][m]}\t{m}\n")
print("hosts", len(pool), "frame", len(frame))
