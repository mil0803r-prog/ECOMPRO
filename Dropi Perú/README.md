# Dropi Perú: cómo nos conectamos a Dropi

Guía de conexión del tablero ECOMPRO con **Dropi Perú** (`app.dropi.pe`). Es la versión para Perú de la guía `cómo conectarse a Dropi` (que es de Guatemala). Se basa en cómo ya funciona el tablero (`api/dropi.js`) y en la documentación pública de la API de Dropi.

Archivos de esta carpeta:
- `README.md`: esta visión general y qué cambia respecto a Guatemala.
- `API.md`: conexión por API con token, paso a paso.
- `EXCEL.md`: importar los pedidos con un archivo de Excel o CSV.
- `ejemplo-curl-dropi-peru.sh`: prueba rápida de la API desde la terminal.

---

## Dos caminos

| Camino | Cómo funciona | Qué necesita |
|---|---|---|
| 1. API con token (recomendado) | El tablero le pide los pedidos a Dropi con tu clave de integración | `DROPI_TOKEN` y `DROPI_API_BASE` en Vercel |
| 2. Archivo de Excel o CSV | Exportas las órdenes en Dropi y las subes al tablero | Nada en Vercel |

Los dos terminan en el mismo lugar: el mapa de pedidos del tablero (cliente, teléfono, guía, producto, transportadora, estado), que alimenta la tabla de Pedidos, la huella del cliente y el semáforo.

## Qué cambia frente a Guatemala

| Tema | Guatemala (ya configurado) | Perú |
|---|---|---|
| Página de Dropi | `app.dropi.gt` | `app.dropi.pe` |
| Dirección de la API | `https://api.dropi.gt` | `DROPI_API_BASE`, probablemente `https://api.dropi.pe` (**sin confirmar**, ver `API.md`) |
| Token | El de tu cuenta de Guatemala | El de tu cuenta de Perú: es otro token |
| Moneda | Quetzales (GTQ) | Soles (PEN) |
| Hora | UTC-6 | UTC-5 |
| Departamentos y ciudades | Los de Guatemala | Los de Perú |

## Lo que hay que saber antes (límites actuales del tablero)

El tablero hoy está hecho para **una sola cuenta de Dropi a la vez** (una variable `DROPI_TOKEN`). Por eso:

1. Con el token de Perú puesto, el tablero trae los pedidos de Perú, no los de Guatemala. Para ver los dos países a la vez habría que cambiar el código (dos tokens y dos bases).
2. El tablero deduce el **departamento** de cada pedido con una lista de municipios de **Guatemala**. Con pedidos de Perú los departamentos pueden salir como "Sin determinar", y las reglas de **Productos por precio de venta** de Ajustes hay que cargarlas de nuevo con precios en soles.
3. La API se consulta desde el **1 de marzo de 2026** (está fijo en `api/dropi.js`) y hasta 3000 pedidos. Si tu operación en Perú empezó después, no pasa nada; si empezó antes, hay que cambiar esa fecha.
4. Los cuadros del tablero que dicen "GTQ" o "Q" son de Guatemala. El interruptor Q / S/ del tablero convierte la presentación, pero los montos de Dropi Perú ya vienen en soles y no hay que convertirlos.

Si quieres que el tablero maneje los dos países de verdad (dos cuentas, dos monedas, dos listas de departamentos), dímelo y se hace como un cambio aparte.

## Variables de entorno en Vercel

| Variable | Valor para Perú |
|---|---|
| `DROPI_TOKEN` | El token de integración de tu cuenta de Dropi Perú (Sensitive) |
| `DROPI_API_BASE` | `https://api.dropi.pe` (si no responde, ver `API.md`) |

Después de crear o cambiar una variable, haz **Redeploy**.

## Seguridad

- El token solo vive en Vercel. No lo pegues en el chat, en el código, en un correo ni en un commit.
- Si ya lo pegaste en algún lado, genera uno nuevo en Dropi: al hacerlo, el anterior deja de servir.
- Los pedidos incluyen nombres y teléfonos de clientes: son datos personales. Solo los ve quien tenga sesión iniciada en el tablero.
- Dropi limita cuántas consultas puedes hacer. No consultes en bucle.
