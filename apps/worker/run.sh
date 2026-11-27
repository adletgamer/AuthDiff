#!/usr/bin/env bash
# Un fork nuevo por verificación: reinicia Surfpool, espera el RPC y simula.
# Uso: ./run.sh <devnet|mainnet> <multisig> <transactionIndex>
set -euo pipefail
NETWORK="$1"; shift
pkill -f "surfpool start" 2>/dev/null || true
sleep 1
nohup surfpool start --network "$NETWORK" --no-tui > /tmp/surfpool.log 2>&1 &
for _ in $(seq 1 60); do
  curl -sf localhost:8899 -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' >/dev/null && break
  sleep 0.5
done
exec node "$(dirname "$0")/simulate.mjs" "$@"
