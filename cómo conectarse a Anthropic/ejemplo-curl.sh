#!/usr/bin/env bash
# Prueba rápida de la API de Anthropic.
# Antes: export ANTHROPIC_API_KEY="sk-ant-..."   (solo en tu terminal; no la guardes en el repo)
set -euo pipefail
: "${ANTHROPIC_API_KEY:?Falta ANTHROPIC_API_KEY}"
MODEL="${ASSISTANT_MODEL:-claude-sonnet-5-5}"

curl -sS https://api.anthropic.com/v1/messages \
  -H "x-api-key: $ANTHROPIC_API_KEY" \
  -H "anthropic-version: 2023-06-01" \
  -H "content-type: application/json" \
  -d "{
    \"model\": \"$MODEL\",
    \"max_tokens\": 300,
    \"system\": \"Responde en español sencillo y directo.\",
    \"messages\": [{\"role\": \"user\", \"content\": \"Dime en una frase qué es un pedido contra entrega.\"}]
  }"
echo
