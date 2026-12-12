#!/usr/bin/env bash
# Runs Wrapped for GitHub inside a GitHub Codespace: sign in, sync, then serve.
# devcontainer.json starts it (postAttachCommand). Run it again any time with: npm run codespace
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

if [ "${CODESPACES:-}" != "true" ]; then
  echo "This start script is for GitHub Codespaces. On your own computer, follow the README."
  exit 0
fi

# The codespace's own token reaches only this repository. The GitHub CLI login reaches all of yours.
unset GITHUB_TOKEN GH_TOKEN

# Every attach starts this script. One run at a time: a second one exits. Released before the server wait below.
exec 9>"${TMPDIR:-/tmp}/wrapped-for-github.lock"
if command -v flock >/dev/null && ! flock -n 9; then
  echo "Wrapped for GitHub is already starting in another terminal. Follow that one."
  exit 0
fi

port=4319
running=""
if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then
  running=1
  echo "Your Wrapped is already open on port $port. This run refreshes the data only."
fi

echo "Step 1 of 3: sign in to GitHub."
if ! gh auth status --hostname github.com >/dev/null 2>&1; then
  # Without a terminal on stdin, gh prints the code and URL and does not wait for Enter. We open the page ourselves.
  log="$(mktemp)"
  gh auth login --hostname github.com --git-protocol https --web </dev/null >"$log" 2>&1 &
  login=$!
  code=""
  # Wait as long as gh runs: a slow network may delay the code.
  while :; do
    code="$(grep 'one-time code' "$log" | grep -oE '[A-Z0-9]{4}-[A-Z0-9]{4}' | head -1)"
    if [ -n "$code" ] || ! kill -0 "$login" 2>/dev/null; then break; fi
    sleep 0.2
  done
  if [ -n "$code" ]; then
    echo
    echo "    Your code:  $code"
    echo
    echo "Paste it on the GitHub page that opens, then press Authorize."
    echo "To include an organisation's private repositories, press Grant next to it."
    echo "If no page opens, go to https://github.com/login/device"
    "${BROWSER:-true}" "https://github.com/login/device" >/dev/null 2>&1 || true
  fi
  if ! wait "$login"; then
    cat "$log"
    rm -f "$log"
    echo "Sign-in did not finish. Run again with: npm run codespace"
    exit 1
  fi
  rm -f "$log"
  echo "Signed in."
fi

if [ -e data/history.sqlite ]; then
  # The archive keeps the zone of its first sync. A different value would stop the sync with TIME_ZONE_MISMATCH.
  unset WRAPPED_TIME_ZONE
else
  zone="$(node -e 'console.log(new Intl.DateTimeFormat("en", { timeZone: process.argv[1] }).resolvedOptions().timeZone)' "${WRAPPED_TIME_ZONE:-UTC}" 2>/dev/null)"
  if [ -z "$zone" ]; then
    echo "The Codespaces secret WRAPPED_TIME_ZONE is not a known time zone. Fix it, then run again: npm run codespace"
    exit 1
  fi
  export WRAPPED_TIME_ZONE="$zone"
  echo "Days are counted in $zone. To use another zone, see the README before the first sync."
fi

echo "Step 2 of 3: sync your history. A large account can take ten minutes or more. Keep this tab open."
node src/cli.ts
status=$?
if [ "$status" -ne 0 ] && [ "$status" -ne 2 ]; then
  echo "The sync stopped (exit $status). Run again with: npm run codespace"
  exit 1
fi
if [ "$status" -eq 2 ]; then
  echo "The sync is partial: some sources did not finish (details: reports/coverage-manifest.json). Your Wrapped shows what is there. Run again later with: npm run codespace"
fi

server=""
if [ -z "$running" ]; then
  echo "Step 3 of 3: open your Wrapped. It opens in a new tab. If it does not, open the Ports tab and open port $port."
  # 9>&-: the server must not inherit the lock, or a later retry could never run.
  node src/server.ts --port "$port" 9>&- &
  server=$!
  trap 'kill "$server" 2>/dev/null' EXIT INT TERM
fi

# Two follow-up passes: languages and frameworks, then co-author credits. The open page reloads by itself after each.
node src/cli.ts --composition >/dev/null || echo "The languages pass did not finish. Run again later with: npm run codespace"
node src/cli.ts --coauthors >/dev/null || echo "The co-author pass did not finish. Run again later with: npm run codespace"
echo "Done. To remove your data and the GitHub CLI sign-in, delete this codespace: https://github.com/codespaces"
exec 9>&-
if [ -n "$server" ]; then wait "$server"; fi
