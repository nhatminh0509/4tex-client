#!/usr/bin/env bash
# Runs the end-to-end swap tests against an anvil fork of Base.
# Needs FORK_RPC_URL (a Base RPC with historical state) in the environment or in .env.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT=8546
PID_FILE="$ROOT/test-fork/cache/anvil.pid"
LOG_FILE="$ROOT/test-fork/cache/anvil.log"
cd "$ROOT"

if [[ -z "${FORK_RPC_URL:-}" && -f .env ]]; then
  FORK_RPC_URL="$(grep -E '^FORK_RPC_URL=' .env | tail -n1 | cut -d= -f2- | tr -d '\r' || true)"
  # Accept a value written with surrounding quotes.
  FORK_RPC_URL="${FORK_RPC_URL#\"}"; FORK_RPC_URL="${FORK_RPC_URL%\"}"
  FORK_RPC_URL="${FORK_RPC_URL#\'}"; FORK_RPC_URL="${FORK_RPC_URL%\'}"
fi
if [[ -z "${FORK_RPC_URL:-}" ]]; then
  echo "FORK_RPC_URL is not set (add it to .env)" >&2
  exit 1
fi

mkdir -p test-fork/cache

# Stop an anvil left over from a previous run of this script; refuse to touch anything else on the port.
stop_recorded_anvil() {
  if [[ -f "$PID_FILE" ]]; then
    local pid
    pid="$(cat "$PID_FILE")"
    # Only kill the PID if it still belongs to anvil (PIDs get reused).
    if ps -p "$pid" -o comm= 2>/dev/null | grep -q anvil; then
      kill "$pid" 2>/dev/null || true
    fi
    rm -f "$PID_FILE"
  fi
}
stop_recorded_anvil
sleep 1
if lsof -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Port $PORT is in use by another process; stop it and retry." >&2
  exit 1
fi

if [[ ! -d test-fork/lib/v4-core ]]; then
  (cd test-fork && forge install --no-git uniswap/v4-core)
fi
(cd test-fork && forge build --silent)

# The RPC URL carries an access token: never echo it; anvil output goes to a git-ignored log. anvil has
# no environment-variable form of --fork-url, so the URL is visible to local `ps` while the tests run.
anvil --fork-url "$FORK_RPC_URL" --chain-id 8453 --port "$PORT" --silent >"$LOG_FILE" 2>&1 &
echo $! >"$PID_FILE"
trap stop_recorded_anvil EXIT INT TERM

ready=false
for _ in $(seq 1 60); do
  if curl -sf -X POST -H 'content-type: application/json' --data '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' "http://127.0.0.1:$PORT" >/dev/null 2>&1; then
    ready=true
    break
  fi
  if ! ps -p "$(cat "$PID_FILE")" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
if [[ "$ready" != true ]]; then
  echo "anvil did not start. Last log lines (URLs redacted):" >&2
  sed -E 's#https?://[^ "]+#<redacted-url>#g' "$LOG_FILE" | tail -n 5 >&2
  exit 1
fi

FORK_ANVIL_URL="http://127.0.0.1:$PORT" npx vitest run --config vitest.fork.config.ts "$@"
