#!/usr/bin/env bash
# Prueba rápida de la API de Dropi: trae los 5 pedidos más recientes.
# Antes: export DROPI_TOKEN="tu-clave"   (solo en tu terminal; no la guardes en el repo)
set -euo pipefail
: "${DROPI_TOKEN:?Falta DROPI_TOKEN}"
BASE="${DROPI_API_BASE:-https://api.dropi.gt}"
HASTA="$(date +%F)"

curl -sS "$BASE/integrations/orders/myorders?orderBy=id&orderDirection=desc&result_number=5&start=0&from=2026-03-01&until=$HASTA" \
  -H "dropi-integration-key: $DROPI_TOKEN" \
  -H "Accept: application/json" | head -c 3000
echo
echo "Aviso: la respuesta trae datos personales de clientes. No la pegues en chats."
