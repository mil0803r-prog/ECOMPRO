# Cómo está conectado ECOMPRO con Dropi

El tablero recibe los pedidos de Dropi por **dos caminos**. Los dos terminan en el mismo lugar: el mapa de pedidos del tablero (cliente, teléfono, guía, producto, transportadora, estado), que alimenta la tabla de Pedidos, la huella del cliente y el semáforo.

| Camino | Cómo funciona | Qué necesita | Archivo |
|---|---|---|---|
| 1. API con token | El tablero le pide los pedidos a Dropi con tu clave de integración | `DROPI_TOKEN` en Vercel | `api/dropi.js` |
| 2. Archivo de Excel o CSV | Exportas las órdenes en Dropi y las subes al tablero | Nada en Vercel | `private/ecompro.html` (sección Pedidos) |

El camino principal es el 1: con el token no necesitas importar archivos.

Guías de esta carpeta:
- `API.md`: camino 1, paso a paso (variables, llamado, campos, errores).
- `EXCEL.md`: camino 2, importar por archivo.
- `ejemplo-curl-dropi.sh`: prueba rápida de la API de Dropi desde la terminal.

---

## Cómo viaja un pedido

```
Dropi  ──(API con token)──────────►  api/dropi.js  ─┐
Dropi  ──(Excel/CSV exportado)────►  navegador     ─┴──► tablero (Pedidos, huella del cliente, semáforo)
```

- El **número de pedido** es la llave: nunca se repite. Si el pedido ya existe, solo se completa o se actualiza; si no existe, se agrega.
- El estado de Dropi se traduce a un código del tablero: E entregado, D devolución, C cancelado, F pendiente de confirmar, P pendiente, K recolectado, G guía generada, R en ruta, I incidencia validada, J incidencia en ruta.

## Variables de entorno en Vercel

| Variable | Para qué |
|---|---|
| `DROPI_TOKEN` | Clave de integración de Dropi (Sensitive) |
| `DROPI_API_BASE` | (Opcional) dirección base de la API de Dropi |

Después de crear o cambiar una variable, haz **Redeploy**.

## Seguridad

- `DROPI_TOKEN` solo vive en Vercel. No la pegues en el chat, en el código ni en un commit.
- Los pedidos incluyen nombres y teléfonos de clientes: son datos personales. Se muestran solo a quien tenga sesión iniciada en el tablero.
- `api/dropi.js` exige sesión de Google.

## Qué mirar si algo no llega

1. ¿Existe `DROPI_TOKEN` en Vercel y se hizo Redeploy?
2. ¿El cliente o el teléfono salen vacíos? Dropi puede estar usando otro nombre de campo.
3. ¿Falta un pedido? La API trae desde el 1 de marzo de 2026, hasta 3000 pedidos.
4. Los errores más comunes están en `API.md`.
