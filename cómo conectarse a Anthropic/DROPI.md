# Cómo conectarse a Dropi por la API

Complemento de esta carpeta. Explica cómo ECOMPRO le pide los pedidos a Dropi con la API, según `api/dropi.js`.

## 1. Qué necesitas

- Una cuenta de Dropi Guatemala con acceso a **Integraciones** (ahí se genera la clave de integración).
- La **clave de integración** (token) de tu cuenta.

## 2. Ponerla en Vercel

En Vercel → **Settings** → **Environment Variables** (marca la clave como **Sensitive**) y luego **Redeploy**:

| Variable | Qué es |
|---|---|
| `DROPI_TOKEN` | Tu clave de integración de Dropi (Sensitive). Nunca sale al navegador |
| `DROPI_API_BASE` | (Opcional) dirección base de la API. Si no la pones, el tablero prueba `https://api.dropi.gt` y luego `https://api.dropi.co` |
| `DROPI_LIVE_KEY` | Solo si usas la extensión del navegador (Dropi en vivo). No es la misma que `DROPI_TOKEN` |

## 3. Cómo es el llamado

- Método: `GET`
- Rutas que prueba el tablero, en este orden: `/integrations/orders/myorders` y `/api/orders/myorders`
- Cabecera de autenticación: `dropi-integration-key: TU_TOKEN`
- Parámetros de la URL: `orderBy=id`, `orderDirection=desc`, `result_number=50` (tamaño de página), `start=0` (desde qué pedido), `from` y `until` (fechas `AAAA-MM-DD`), `textToSearch`, `status`.

Ejemplo desde la terminal (la clave solo en tu terminal, no en un archivo del repo):

```bash
export DROPI_TOKEN="tu-clave"
curl -sS "https://api.dropi.gt/integrations/orders/myorders?orderBy=id&orderDirection=desc&result_number=5&start=0&from=2026-03-01&until=2026-12-31" \
  -H "dropi-integration-key: $DROPI_TOKEN" -H "Accept: application/json"
```

La respuesta trae la lista en `objects` (o `data` / `orders`) y el total en `count`. Se pide por páginas de 50 sumando `start`.

## 4. Qué datos toma el tablero de cada pedido

| Dato en el tablero | Campos que busca en Dropi (el primero que exista) |
|---|---|
| Número de pedido | `id`, `order_id`, `orden_id` |
| Guía | `shipping_guide`, `guide`, `guia`, `tracking_number` |
| Transportadora | `distribution_company.name`, `shipping_company`, `carrier` |
| Producto | `orderdetails[].product.name` (varios se unen con " + ") |
| Cliente | `name` + `surname`, `client_name`, `customer_name` |
| Teléfono | `phone`, `client_phone`, `customer_phone`, `telefono` |

El cliente y el teléfono alimentan la **huella del cliente**.

## 5. Usarlo desde el tablero

1. Logística → Pedidos → **Traer guías, clientes y productos desde Dropi**.
2. Pulsa **Traer de Dropi (cliente, producto, guía y transportadora)**.
3. Pulsa el nombre de un cliente para ver su huella.

Con la API no necesitas importar archivos de Excel ni usar la extensión.

## 6. Límites del tablero

- Trae pedidos desde el 1 de marzo de 2026 hasta hoy.
- Hasta 3000 pedidos por vez y 40 segundos como máximo.
- Solo responde a quien tenga sesión iniciada en el tablero.

## 7. Errores comunes

| Mensaje o código | Qué hacer |
|---|---|
| "Falta la variable DROPI_TOKEN" (503) | Crea `DROPI_TOKEN` en Vercel y haz Redeploy |
| 401 o 403 de Dropi | La clave es incorrecta, venció o no tiene permiso: genera otra en Dropi |
| "Dropi no respondió con la lista de pedidos" (502) | El tablero muestra qué rutas probó. Revisa la clave, o pon `DROPI_API_BASE` con la dirección correcta |
| Los clientes salen vacíos | Dropi usa otros nombres de campo: pega la respuesta de un solo pedido (sin datos personales) para ajustarlo |

## 8. Seguridad

- `DROPI_TOKEN` solo en variables de entorno de Vercel. Nunca en el código, en el chat ni en el navegador.
- Los nombres y teléfonos de clientes son datos personales: el endpoint ya exige sesión, no los reenvíes a servicios externos (tampoco a Anthropic) si no hace falta.
