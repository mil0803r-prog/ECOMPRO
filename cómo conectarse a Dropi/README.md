# Cómo está conectado ECOMPRO con Dropi

El tablero recibe los pedidos de Dropi por **tres caminos**. Los tres terminan en el mismo lugar: el mapa de pedidos del tablero (cliente, teléfono, guía, producto, transportadora, estado), que alimenta la tabla de Pedidos, la huella del cliente y el semáforo.

| Camino | Cómo funciona | Qué necesita | Archivo |
|---|---|---|---|
| 1. API con token | El tablero le pide los pedidos a Dropi con tu clave de integración | `DROPI_TOKEN` en Vercel | `api/dropi.js` |
| 2. Extensión del navegador (Dropi en vivo) | La extensión lee los pedidos que Dropi muestra en tu pantalla y los manda al tablero. No usa la API de Dropi | `DROPI_LIVE_KEY` en Vercel y Upstash Redis | `extension/ecompro-dropi/` y `api/dropi-live.js` |
| 3. Archivo de Excel o CSV | Exportas las órdenes en Dropi y las subes al tablero | Nada en Vercel | `private/ecompro.html` (sección Pedidos) |

Si ya tienes el token de la API, el camino 1 es el más simple: no necesitas la extensión ni archivos.

Guías de esta carpeta:
- `API.md`: camino 1, paso a paso (variables, llamado, campos, errores).
- `EXTENSION.md`: camino 2, instalación y uso de la extensión.
- `EXCEL.md`: camino 3, importar por archivo.
- `ejemplo-curl-dropi.sh`: prueba rápida de la API de Dropi desde la terminal.

---

## Cómo viaja un pedido

```
Dropi  ──(API con token)──────────────►  api/dropi.js       ─┐
Dropi  ──(extensión lee la pantalla)──►  api/dropi-live.js  ─┤──► tablero (Pedidos, huella del cliente, semáforo)
Dropi  ──(Excel/CSV exportado)────────►  navegador          ─┘
```

- El **número de pedido** es la llave: nunca se repite. Si el pedido ya existe, solo se completa o se actualiza; si no existe, se agrega.
- El estado de Dropi se traduce a un código del tablero: E entregado, D devolución, C cancelado, F pendiente de confirmar, P pendiente, K recolectado, G guía generada, R en ruta, I incidencia validada, J incidencia en ruta.

## Variables de entorno en Vercel

| Variable | Para qué | Camino |
|---|---|---|
| `DROPI_TOKEN` | Clave de integración de Dropi (Sensitive) | 1 |
| `DROPI_API_BASE` | (Opcional) dirección base de la API de Dropi | 1 |
| `DROPI_LIVE_KEY` | Clave inventada por ti para que solo tu extensión pueda escribir (Sensitive) | 2 |
| `KV_REST_API_URL` y `KV_REST_API_TOKEN` | Base de datos Upstash Redis donde se guardan los pedidos | 2 |

Después de crear o cambiar una variable, haz **Redeploy**.

## Seguridad

- Las claves (`DROPI_TOKEN`, `DROPI_LIVE_KEY`) solo viven en Vercel y en el campo de la extensión. No las pegues en el chat, en el código ni en un commit.
- Los pedidos incluyen nombres y teléfonos de clientes: son datos personales. Se muestran solo a quien tenga sesión iniciada en el tablero.
- `api/dropi.js` exige sesión de Google. `api/dropi-live.js` exige la clave `x-ec-key` y solo acepta peticiones desde páginas de Dropi (`*.dropi.gt` y `*.dropi.co`).
- Se limpian los textos que llegan (se quitan caracteres de control y `<` `>`) y se recortan a un largo máximo.

## Qué mirar si algo no llega

1. ¿Existe la variable correspondiente en Vercel y se hizo Redeploy?
2. ¿El cliente o el teléfono salen vacíos? Dropi puede estar usando otro nombre de campo.
3. ¿Falta un pedido? Revisa el rango de fechas: la API trae desde el 1 de marzo de 2026; la extensión, el rango que pongas.
4. Los errores más comunes están en `API.md` y `EXTENSION.md`.
