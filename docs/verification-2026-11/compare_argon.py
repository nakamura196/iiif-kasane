#!/usr/bin/env python3
"""Argon の盲検判定（w/<recipe>-<api>/out の最終 JSON）と cookbook-75.tsv を突き合わせる。

使い方: python3 compare_argon.py <argon の w ディレクトリ> [出力 tsv]
論文の値では 0040-image-rotation-service を PARTIAL とする（summary.md）。
"""
import csv
import json
import re
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
W = Path(sys.argv[1])
OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else None
PAPER_OVERRIDE = {("0040-image-rotation-service", "v3"): "PARTIAL"}
ORDER = ["YES", "PARTIAL", "NO", "UNJUDGEABLE", "(未完)"]


def last_json(path):
    """出力の中で verdict を持つ最後の JSON を返す"""
    if not path.exists():
        return None
    found = None
    for m in re.finditer(r"\{[^{}]*\"verdict\"[^{}]*\}", path.read_text(encoding="utf8", errors="replace")):
        try:
            found = json.loads(m.group(0))
        except json.JSONDecodeError:
            continue
    return found


def api_key(s):
    """'3' や 'v3' を 'v3' にそろえる"""
    s = str(s).strip().lower()
    return s if s.startswith("v") else "v" + s


rows = list(csv.DictReader(open(HERE / "cookbook-75.tsv", encoding="utf8"), delimiter="\t"))
result = []
for r in rows:
    api = api_key(r["api_version"])
    key = (r["recipe"], api)
    mine = PAPER_OVERRIDE.get(key, r["verdict"])
    j = last_json(W / f"{r['recipe']}-{api}" / "out")
    ar = j["verdict"].upper() if j else "(未完)"
    result.append(
        {
            "recipe": r["recipe"],
            "api_version": api,
            "paper_verdict": mine,
            "argon_verdict": ar,
            "agree": "" if ar == "(未完)" else ("Y" if ar == mine else "N"),
            "subject": (j or {}).get("subject", ""),
            "observed": (j or {}).get("observed", ""),
            "missing": (j or {}).get("missing", ""),
        }
    )

done = [x for x in result if x["argon_verdict"] != "(未完)"]
print(f"判定済み {len(done)} / {len(result)}")
print("Argon の内訳:", {k: v for k, v in Counter(x["argon_verdict"] for x in done).items()})
judged = [x for x in done if x["argon_verdict"] != "UNJUDGEABLE"]
agree = [x for x in judged if x["agree"] == "Y"]
print(f"判定できた {len(judged)} 行のうち一致 {len(agree)}")
print("\n交差表（行=論文の値、列=Argon）")
head = [o for o in ORDER]
print("\t".join(["論文"] + head))
for a in ["YES", "PARTIAL", "NO"]:
    print("\t".join([a] + [str(sum(1 for x in result if x["paper_verdict"] == a and x["argon_verdict"] == b)) for b in head]))
print("\n食い違い・判定不能の行")
for x in done:
    if x["agree"] == "N":
        print(f"- {x['recipe']} {x['api_version']}: 論文 {x['paper_verdict']} / Argon {x['argon_verdict']} | {str(x['missing'])[:200]}")
if OUT:
    with open(OUT, "w", encoding="utf8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(result[0]), delimiter="\t")
        w.writeheader()
        w.writerows(result)
    print("\n保存:", OUT)
