#!/usr/bin/env bash
# Despliega authdiff-guard en devnet y corre la demo on-chain (casos A–F).
# Corre en la máquina que tiene el keypair del pagador y la llave del programa
# (el sandbox authdiff-spikes). Nunca imprime ni copia llaves.
#
# Uso: scripts/deploy-guard-devnet.sh [ruta-al-.so] [ruta-a-la-llave-del-programa]
set -euo pipefail
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$HOME/.local/bin:$PATH"

SO="${1:-/vercel/guard/target/deploy/authdiff_guard.so}"
PROGRAM_KEY="${2:-/vercel/guard/target/deploy/authdiff_guard-keypair.json}"
PAYER="${PAYER:-$HOME/.config/solana/id.json}"
URL=devnet
NEEDED_SOL=3

PROGRAM_ID=$(solana-keygen pubkey "$PROGRAM_KEY")
PAYER_ADDR=$(solana-keygen pubkey "$PAYER")
echo "Programa: $PROGRAM_ID"
echo "Pagador:  $PAYER_ADDR"

BALANCE=$(solana balance "$PAYER_ADDR" -u "$URL" | awk '{print $1}')
echo "Saldo:    $BALANCE SOL"
if ! awk -v b="$BALANCE" -v n="$NEEDED_SOL" 'BEGIN{exit !(b>=n)}'; then
  echo "Faltan fondos: se necesitan al menos $NEEDED_SOL SOL de devnet en $PAYER_ADDR." >&2
  echo "Pídelos en https://faucet.solana.com (con GitHub) o envíalos desde tu wallet." >&2
  exit 2
fi

if solana program show "$PROGRAM_ID" -u "$URL" >/dev/null 2>&1; then
  echo "El programa ya está desplegado; se actualiza con el binario actual."
fi
solana program deploy "$SO" --program-id "$PROGRAM_KEY" --keypair "$PAYER" -u "$URL" --with-compute-unit-price 1000

echo "Corriendo la demo on-chain..."
cd "$(dirname "$0")/../apps/worker" 2>/dev/null || cd /vercel/worker
PROGRAM_ID="$PROGRAM_ID" PAYER="$PAYER" node guard-demo.mjs > guard-devnet.json
echo "Resultado público en $(pwd)/guard-devnet.json"
