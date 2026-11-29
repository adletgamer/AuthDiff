#!/usr/bin/env bash
# Prueba de humo de un despliegue de AuthDiff contra devnet real.
# Uso: scripts/smoke.sh https://authdiff.vercel.app
# Sale con código 1 si algún caso falla.
set -uo pipefail
B="${1:-https://authdiff.vercel.app}"
GYMY=GyMyA4cXMDnLvwv88vXhvF76uCbm5ewd7u3V7f56BbWw
BIMQ=BiMq8cEfYuEHVuoeiAGbyxgbGHCBhJeCYUwtdyVoZVDH
MEMBER=PH9jNhR7Xddjq8WuKMwpeU8U25k3bjLdznezqWHrVqr
fails=0
check() { # nombre, condición (texto), obtenido
  if [[ "$3" == *"$2"* ]]; then echo "OK    $1"; else echo "FALLA $1 (esperaba '$2')"; fails=$((fails + 1)); fi
}
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 120 "$@"; }
page() { curl -s --max-time 280 "$@"; }

check "inicio 200" 200 "$(code "$B/")"
check "agentes muestra el MCP" "verify_proposal" "$(page "$B/agentes")"
check "guard: estado en devnet" "Estado en devnet" "$(page "$B/guard")"
check "demo: escenario marcado" "Escenario de demostración" "$(page "$B/propuestas/rep_demo_council")"

V=$(page "$B/verificar?cluster=devnet&multisig=$GYMY&tx=1")
check "verificar GyMy: veredicto" "Incumple 3 reglas" "$V"
check "verificar GyMy: leído de devnet" "Leído de" "$V"
check "verificar GyMy: botón de simulación" "Simular en un fork" "$V"

S=$(page "$B/verificar?cluster=devnet&multisig=$GYMY&tx=1&sim=1")
check "simulación completada" "Simulación completada" "$S"
check "simulación: rechazo con causa" "SpendingLimitExceeded" "$S"

R=$(page "$B/verificar?cluster=devnet&multisig=$BIMQ&tx=1")
check "BiMq activa: botón de rechazo habilitado" "Acción de gobernanza en devnet" "$R"

post() { curl -s --max-time 60 -X POST "$B/api/v1/rejections" -H 'content-type: application/json' -d "$1" -w ' %{http_code}'; }
check "rechazo: propuesta ejecutada → 409" "409" "$(post "{\"cluster\":\"devnet\",\"multisigAddress\":\"$GYMY\",\"transactionIndex\":\"1\",\"member\":\"$MEMBER\"}")"
check "rechazo: miembro real → transacción" '"transaction"' "$(post "{\"cluster\":\"devnet\",\"multisigAddress\":\"$BIMQ\",\"transactionIndex\":\"1\",\"member\":\"$MEMBER\"}")"
check "rechazo: mainnet → 422" "422" "$(post "{\"cluster\":\"mainnet-beta\",\"multisigAddress\":\"$BIMQ\",\"transactionIndex\":\"1\",\"member\":\"$MEMBER\"}")"

mcp() { curl -s --max-time 280 "$B/api/mcp" -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -H 'mcp-protocol-version: 2025-06-18' -d "$1"; }
check "mcp: tools/list" "verify_proposal" "$(mcp '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}')"
check "mcp: verify_proposal" "POLICY_VIOLATION" "$(mcp "{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"tools/call\",\"params\":{\"name\":\"verify_proposal\",\"arguments\":{\"cluster\":\"devnet\",\"multisig_address\":\"$BIMQ\",\"transaction_index\":\"1\"}}}")"

A=$(curl -s --max-time 60 -X POST "$B/api/v1/verifications" -H 'content-type: application/json' -H "Idempotency-Key: smoke-$(date +%s)" -d "{\"cluster\":\"devnet\",\"multisigAddress\":\"$BIMQ\",\"transactionIndex\":\"1\"}" -w ' %{http_code}')
check "API v1: crear verificación → 201" " 201" "$A"

echo "---"; [[ $fails -eq 0 ]] && echo "Todo OK" || echo "$fails fallas"
exit $(( fails > 0 ))
