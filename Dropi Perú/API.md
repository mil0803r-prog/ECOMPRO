# Dropi Perú: conexión por API con token

## 1. Sacar el token de integración

Según la guía pública de Lumy sobre la API de Dropi (revisada el 27 de noviembre de 2026), el token se genera dentro de tu cuenta:

1. Entra a tu cuenta de Dropi Perú (`app.dropi.pe`).
2. Abre **Configuración**.
3. Abre **Integraciones** (en algunas cuentas se llama **Mis Integraciones**).
4. En la integración que vayas a usar, pulsa **Generar token** y copia el token completo.

Reglas del token:
- Es una llave, no tu contraseña. Nunca des tu usuario y contraseña de Dropi a una herramienta.
- Sirve para la integración en la que lo generaste.
- Si lo pegaste en un chat o se lo pasaste a alguien, genera otro: el anterior deja de servir.
- Cada país tiene su propio token: el de Guatemala no sirve en Perú.

## 2. Ponerlo en Vercel

Vercel → tu proyecto → **Settings** → **Environment Variables**:

| Variable | Valor |
|---|---|
| `DROPI_TOKEN` | Tu token de Perú (marcada **Sensitive**) |
| `DROPI_API_BASE` | `https://api.dropi.pe` |

Luego haz **Redeploy**.

## 3. Cómo es el llamado

- Método: `GET`
- Cabecera: `dropi-integration-key: TU_TOKEN`
- Rutas que prueba el tablero, en este orden: `/integrations/orders/myorders` y `/api/orders/myorders`
- Parámetros: `orderBy=id`, `orderDirection=desc`, `result_number=50` (tamaño de página), `start=0` (desde cuál), `from` y `until` (fechas `AAAA-MM-DD`), `textToSearch`, `status`.
- La respuesta trae la lista en `objects` (o `data` / `orders`) y el total en `count`. Se pide por páginas de 50 sumando `start`.

Ejemplo (la clave solo en tu terminal, nunca en un archivo del repo): ver `ejemplo-curl-dropi-peru.sh`.

## 4. La dirección de la API de Perú (importante)

Esto **no pude confirmarlo**. Lo que sí está confirmado:
- La documentación oficial pública de la API está en `https://api.dropi.co/integrations/documentation` (formato Swagger), con un entorno de pruebas en `https://test-api.dropi.co/integrations/documentation`.
- Dropi opera en Perú (`app.dropi.pe`) y usa una dirección por país (por ejemplo `api.dropi.ec` existe para Ecuador).

Lo más probable es que Perú sea `https://api.dropi.pe`, pero hay que comprobarlo. Pruébalo así:

1. Corre `ejemplo-curl-dropi-peru.sh` con el token de Perú.
2. Si responde con una lista de pedidos, esa dirección es la correcta: úsala en `DROPI_API_BASE`.
3. Si da 401, 403 o 404, prueba con `DROPI_API_BASE=https://api.dropi.co` (a veces el token ya identifica el país).
4. Si ninguna funciona, abre la documentación oficial de arriba y busca la dirección de Perú, o pregúntale al soporte de Dropi.

## 5. Qué datos toma el tablero de cada pedido

| Dato en el tablero | Campos que busca en Dropi (el primero que exista) |
|---|---|
| Número de pedido | `id`, `order_id`, `orden_id` |
| Guía | `shipping_guide`, `guide`, `guia`, `tracking_number` |
| Transportadora | `distribution_company.name`, `shipping_company`, `carrier` |
| Producto | `orderdetails[].product.name` (varios se unen con " + ") |
| Cliente | `name` + `surname`, `client_name`, `customer_name` |
| Teléfono | `phone`, `client_phone`, `customer_phone`, `telefono` |

El cliente y el teléfono alimentan la **huella del cliente**. En Perú los celulares tienen 9 dígitos y el código del país es 51; el botón de WhatsApp del tablero hoy arma el número con el 502 de Guatemala cuando el teléfono tiene 8 dígitos, así que **en Perú tendría que ajustarse** (pídemelo).

## 6. Usarlo desde el tablero

1. Logística → Pedidos → **Traer guías, clientes y productos desde Dropi**.
2. Pulsa **Traer de Dropi (cliente, producto, guía y transportadora)**.
3. Pulsa el nombre de un cliente para ver su huella.

## 7. Límites

- Trae pedidos desde el 1 de marzo de 2026 hasta hoy, hasta 3000 pedidos y 40 segundos como máximo.
- Dropi limita el número de consultas: no pulses el botón una y otra vez.
- La API no entrega la cartera (Wallet) movimiento por movimiento. Para saber qué te abonaron se usa el Excel que descargas de Wallet.
- Crear una orden no genera la guía: la genera Dropi al procesarla, y la API solo te deja leerla cuando ya existe.

## 8. Errores comunes

| Mensaje o código | Qué hacer |
|---|---|
| "Falta la variable DROPI_TOKEN" (503) | Créala en Vercel y haz Redeploy |
| 401 o 403 | Token incorrecto, viejo, de otro país o de otra integración: genera uno nuevo |
| 404 | La dirección o la ruta no existe: revisa `DROPI_API_BASE` (sección 4) |
| "Dropi no respondió con la lista de pedidos" (502) | El tablero muestra qué rutas probó: revisa token y dirección |
| 429 | Demasiadas consultas: espera unos minutos |
| Clientes o teléfonos vacíos | Dropi usa otros nombres de campo: pega la respuesta de un solo pedido (sin datos personales) para ajustarlo |
| Departamento "Sin determinar" | El tablero usa la lista de Guatemala; en Perú hay que ajustarla |

## 9. Enlaces útiles

- Documentación oficial de la API (producción): https://api.dropi.co/integrations/documentation
- Entorno de pruebas: https://test-api.dropi.co/integrations/documentation
- Guía pública sobre el token y la API: https://www.lumy.casa/blog/api-de-dropi
