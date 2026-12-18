#!/usr/bin/env zsh
# 修正版（91ead38）の本番で測り直す。前提: Playwright 1.64.0、実の Chrome。結果はこのフォルダに出す。
set -uo pipefail
HERE=${0:A:h}
V=${HERE:h}
SHOTS=${1:?shots dir}
export PLAYWRIGHT_PATH=$HOME/git/iiif/iiif-kasane.worktrees/fix-v2-and-partials/node_modules/playwright
cd $V
echo "start $(date -u +%FT%TZ)"
node measure.cjs --out $HERE/cookbook --shots $SHOTS/cookbook; echo "cookbook exit $? $(date -u +%FT%TZ)"
node usecases.cjs --out $HERE/usecases --shots $SHOTS/usecases; echo "usecases exit $? $(date -u +%FT%TZ)"
node real-manifests/real.cjs --in real-manifests/sample.tsv --out $HERE/real-116 --shots $SHOTS/real-116; echo "real-116 exit $? $(date -u +%FT%TZ)"
node real-manifests/real.cjs --in real-manifests/followup/followup.tsv --out $HERE/followup-92 --shots $SHOTS/followup-92; echo "followup exit $? $(date -u +%FT%TZ)"
