# Cómo conectarse a Anthropic (API de Claude)

Esta carpeta explica, paso a paso, cómo conectar ECOMPRO (o cualquier programa) con Claude por la API de Anthropic. Todo está basado en cómo ya funciona el asistente del tablero (`api/asistente.js`).

Archivos de esta carpeta:
- `README.md`: esta guía.
- `ejemplo-curl.sh`: prueba rápida desde la terminal.
- `ejemplo-node.js`: el mismo llamado en Node.js, sin librerías (igual que el tablero).
- `ejemplo-sdk.js`: el mismo llamado con la librería oficial `@anthropic-ai/sdk`.
- `DROPI.md`: cómo se conecta el tablero con la API de Dropi.

---

## 1. Qué necesitas

1. Una cuenta en la consola de Anthropic: https://console.anthropic.com
2. Saldo o método de pago cargado (la API se cobra por uso, aparte de cualquier plan de chat).
3. Una **clave de API** (empieza con `sk-ant-`).

## 2. Crear la clave de API

1. Entra a https://console.anthropic.com → **Settings** → **API Keys**.
2. Pulsa **Create Key**, ponle un nombre (por ejemplo `ecompro-tablero`) y cópiala.
3. La clave solo se muestra una vez. Guárdala en un gestor de contraseñas.

**Regla de oro:** la clave es como una contraseña de tarjeta.
- No la pegues en el chat, en el código, en un commit ni en el navegador.
- Solo vive en variables de entorno del servidor (Vercel).
- Si se filtra, bórrala en la consola y crea otra.

## 3. Ponerla en Vercel (así lo usa el tablero)

En Vercel: tu proyecto → **Settings** → **Environment Variables**. Crea estas, marcadas como **Sensitive** donde diga clave:

| Variable | Qué es | Ejemplo |
|---|---|---|
| `ANTHROPIC_API_KEY` | Tu clave de API (Sensitive) | `sk-ant-...` |
| `ASSISTANT_MODEL` | Modelo que usará el asistente | `claude-sonnet-5-5` |
| `ASSISTANT_LIMIT` | (Opcional) preguntas por correo al día. Por defecto 80 | `80` |

Después haz **Redeploy** (las variables nuevas solo se aplican a un despliegue nuevo).

**Ojo con esto:** en `api/asistente.js`, si existe `GEMINI_API_KEY` (o `GOOGLE_API_KEY`), el asistente usa Gemini y **ignora Anthropic**. Para que use Claude, esas variables no deben existir en Vercel.

## 4. Modelos disponibles

Usa siempre el nombre exacto del modelo (el campo `model`):

| Modelo | ID | Cuándo usarlo |
|---|---|---|
| Fable 5.2 | `claude-fable-5-2` | La capacidad más alta, tareas difíciles |
| Opus 5.5 | `claude-opus-5-5` | Razonamiento fuerte |
| Sonnet 5.5 | `claude-sonnet-5-5` | Equilibrio calidad, velocidad y precio (recomendado para el asistente) |
| Haiku 5.5 | `claude-haiku-5-5` | El más rápido y barato, tareas simples |

Los modelos cambian con el tiempo. Revisa la lista vigente en https://docs.anthropic.com antes de fijar uno.

## 5. El llamado básico (HTTP)

Un solo endpoint: `POST https://api.anthropic.com/v1/messages`

Cabeceras obligatorias:
- `x-api-key: TU_CLAVE`
- `anthropic-version: 2023-06-01`
- `content-type: application/json`

Cuerpo mínimo:

```json
{
  "model": "claude-sonnet-5-5",
  "max_tokens": 1200,
  "messages": [{ "role": "user", "content": "Hola, ¿cómo estás?" }]
}
```

Respuesta (resumida):

```json
{
  "id": "msg_...",
  "type": "message",
  "role": "assistant",
  "content": [{ "type": "text", "text": "¡Hola! ..." }],
  "stop_reason": "end_turn",
  "usage": { "input_tokens": 12, "output_tokens": 30 }
}
```

El texto está en `content[0].text`. `usage` dice cuántos tokens gastaste (así se calcula el costo).

Campos importantes:
- `model`: el ID del modelo.
- `max_tokens`: tope de la respuesta (obligatorio).
- `messages`: la conversación. Alterna `user` y `assistant`, y debe empezar y terminar en `user`.
- `system`: instrucciones fijas (quién es el asistente, reglas, tono). Va aparte, no dentro de `messages`.
- `temperature`: 0 a 1. Más bajo = más estable.
- `stream: true`: la respuesta llega por partes, como en el chat.

## 6. Probar desde la terminal

Ver `ejemplo-curl.sh`. En resumen:

```bash
export ANTHROPIC_API_KEY="sk-ant-..."   # solo en tu terminal, nunca en un archivo del repo
bash "cómo conectarse a Anthropic/ejemplo-curl.sh"
```

Si responde con texto, la clave y el saldo funcionan.

## 7. Cómo lo hace ECOMPRO

En `api/asistente.js`:

1. Revisa que la persona tenga sesión iniciada (Google) y que su correo esté en `ALLOWED_EMAILS`.
2. Limita las preguntas por día y por correo (`ASSISTANT_LIMIT`, se cuenta en Upstash Redis).
3. Arma el llamado:
   - `system`: las reglas del asistente, más un resumen de los datos del tablero (el CONTEXTO) con `cache_control: { type: "ephemeral" }` para que Anthropic lo reutilice y salga más barato en preguntas seguidas.
   - `messages`: las últimas 12 del chat, cada una recortada a 4000 caracteres.
4. Llama a `https://api.anthropic.com/v1/messages` con `fetch`, sin librerías.
5. Devuelve solo el texto al navegador. **La clave nunca llega al navegador.**

Para llamar a Anthropic desde otra parte del tablero, copia ese mismo patrón: el navegador le habla a tu endpoint `/api/...` y tu endpoint le habla a Anthropic.

## 8. Usar la librería oficial (opcional)

Node.js:

```bash
npm install @anthropic-ai/sdk
```

Python:

```bash
pip install anthropic
```

La librería lee `ANTHROPIC_API_KEY` sola. Ver `ejemplo-sdk.js`. El tablero usa `fetch` directo para no sumar dependencias, y ambas formas hacen lo mismo.

## 9. Errores comunes

| Código | Qué significa | Qué hacer |
|---|---|---|
| 400 | Petición mal armada (por ejemplo `messages` vacío, no empieza en `user`, falta `max_tokens`) | Revisa el cuerpo del JSON |
| 401 | Clave inválida o ausente | Revisa `ANTHROPIC_API_KEY` y que hiciste Redeploy |
| 403 | La clave no tiene permiso para eso | Revisa el proyecto y los permisos de la clave |
| 404 | Modelo que no existe o URL mal escrita | Revisa el nombre exacto del modelo |
| 413 | Petición demasiado grande | Manda menos contexto |
| 429 | Demasiadas peticiones o límite de uso | Espera y reintenta con pausas crecientes (2 s, 4 s, 8 s) |
| 500 / 529 | Error o sobrecarga de Anthropic | Reintenta en unos segundos |

En el tablero, un `503` con "Falta conectar el asistente" significa que no hay `ANTHROPIC_API_KEY` y `ASSISTANT_MODEL` (o están sin Redeploy).

## 10. Controlar el gasto

- Pon un límite de gasto mensual en la consola (Settings → Limits).
- Usa `ASSISTANT_LIMIT` para limitar preguntas por persona al día.
- Usa `max_tokens` bajo (el tablero usa 1200).
- Manda solo el contexto necesario y usa `cache_control` para lo que se repite.
- Elige el modelo más pequeño que resuelva la tarea (Haiku para lo simple).
- Revisa el consumo en https://console.anthropic.com → Usage.

## 11. Seguridad (resumen)

- La clave solo en variables de entorno del servidor.
- Nunca llamar a Anthropic directo desde el navegador (se vería la clave).
- Tu endpoint debe pedir sesión antes de gastar (como hace `/api/asistente`).
- No mandes a Claude datos que no hagan falta (por ejemplo teléfonos o direcciones de clientes).
- `.gitignore` debe cubrir cualquier archivo `.env` local.

## 12. Enlaces útiles

- Consola y claves: https://console.anthropic.com
- Documentación: https://docs.anthropic.com
- Referencia de la API de Mensajes: https://docs.anthropic.com/en/api/messages
