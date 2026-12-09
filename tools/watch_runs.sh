#!/usr/bin/env bash
# Usage: watch_runs.sh RUN_ID [RUN_ID...]  -- waits (no output, checks every minute) until every run is completed, then prints conclusions.
R=bingsubandit/p3c-recolor
while :; do
  pending=0
  for id in "$@"; do
    s=$(gh api repos/$R/actions/runs/$id --jq .status 2>/dev/null || echo unknown)
    [ "$s" = completed ] || pending=1
  done
  [ $pending = 0 ] && break
  sleep 60
done
for id in "$@"; do gh api repos/$R/actions/runs/$id --jq '"\(.id) \(.name) \(.conclusion) \(.html_url)"'; done
