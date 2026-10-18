#!/bin/sh
# vitest's main process hangs after the tests finish in this container (the pool workers'
# exit messages are lost over IPC) — the suite itself completes in a few seconds. So: run it
# detached, poll its output for the result, kill the tree if it outlives 90 s, parse the file.
tmp=$(mktemp)
npx vitest run --pool=forks --no-color > "$tmp" 2>&1 &
vpid=$!
i=0
while [ "$i" -lt 90 ]; do
  i=$((i + 1))
  sleep 1
  grep -qE "Test Files +[0-9]+ (passed|failed)" "$tmp" 2>/dev/null && break
  kill -0 "$vpid" 2>/dev/null || break
done
# kill the whole suite if it is still running (the teardown hang): match its exact cmdline,
# bracketed so this script's own cmdline never matches itself
ps -ef | grep "[v]itest run --pool=forks" | awk '{print $2}' | xargs -r kill -9 2>/dev/null
tail -12 "$tmp"
if grep -qE "× |[0-9]+ failed|AssertionError" "$tmp"; then
  exit 1
fi
if grep -qE "✓ src/" "$tmp"; then
  exit 0
fi
exit 1
