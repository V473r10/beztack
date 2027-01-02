#!/usr/bin/env bash
# Runs the API's *.db.test.ts files on a temporary Postgres, removed afterwards.
# Arguments replace the default file filter:
#   pnpm test:db server/tests/health.get.db.test.ts
# Needs the Postgres server binaries; no running server and no Docker.
set -euo pipefail

find_bin() {
  if command -v initdb >/dev/null; then
    dirname "$(command -v initdb)"
    return
  fi
  # Debian and Ubuntu keep them out of PATH, one folder per version.
  local newest
  newest=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)
  if [ -n "$newest" ] && [ -x "$newest/initdb" ]; then
    echo "$newest"
    return
  fi
  echo "test:db needs the Postgres server binaries (initdb, pg_ctl). Install Postgres and try again." >&2
  return 1
}

bin=$(find_bin)
root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)

cleanup() {
  "$bin/pg_ctl" -D "$work/data" -m immediate -w stop >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

port=$(node -e 'const s = require("node:net").createServer().listen(0, "127.0.0.1", () => { console.log(s.address().port); s.close(); })')

"$bin/initdb" -D "$work/data" -U postgres -A trust -E UTF8 --no-locale >/dev/null
if ! "$bin/pg_ctl" -D "$work/data" -l "$work/log" -w \
  -o "-p $port -c listen_addresses=127.0.0.1 -c unix_socket_directories='' -c fsync=off" start >/dev/null; then
  cat "$work/log" >&2
  exit 1
fi
"$bin/createdb" -h 127.0.0.1 -p "$port" -U postgres beztack_test

if [ $# -eq 0 ]; then
  set -- .db.test.ts
fi
cd "$root/apps/api"
TEST_DATABASE_URL="postgres://postgres@127.0.0.1:$port/beztack_test" pnpm exec vp test run "$@"
