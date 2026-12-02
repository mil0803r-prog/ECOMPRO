#!/usr/bin/env bash
# Prueba rápida de la API de Dropi Perú: trae los 5 pedidos más recientes.
# Antes: export DROPI_TOKEN="tu-token-de-peru"   (solo en tu terminal; no lo guardes en el repo)
# La dirección de Perú no está confirmada: prueba primero api.dropi.pe y, si falla, api.dropi.co.
set -euo pipefail
: "${DROPI_TOKEN:?Falta DROPI_TOKEN}"
BASE="${DROPI_API_BASE:-https://api.dropi.pe}"
HASTA="$(date +%F)"

echo "Probando $BASE ..."
curl -sS -w '\nHTTP %{http_code}\n' "$BASE/integrations/orders/myorders?orderBy=id&orderDirection=desc&result_number=5&start=0&from=2026-03-01&until=$HASTA" \
  -H "dropi-integration-key: $DROPI_TOKEN" \
  -H "Accept: application/json" | head -c 3000
echo
echo "Aviso: la respuesta trae datos personales de clientes. No la pegues en chats."
