# Camino 2: extensión del navegador (Dropi en vivo)

La extensión **ECOMPRO · Dropi en vivo** lee los pedidos que Dropi ya muestra en tu pantalla y los manda al tablero. No usa la API de Dropi ni tu token. Está en `extension/ecompro-dropi/` y también como `public/ecompro-dropi.zip`.

## Qué necesitas

- Chrome, Edge o Brave en una **computadora** (no sirve en celular).
- En Vercel, la variable `DROPI_LIVE_KEY` (una clave inventada por ti, marcada Sensitive), la base Upstash Redis conectada y un Redeploy.

## Instalar

1. Descomprime `ecompro-dropi.zip` en una carpeta (Chrome no carga el zip directo) y no la borres después.
2. Abre `chrome://extensions` y activa el **Modo de desarrollador**.
3. Pulsa **Cargar descomprimida** y elige la carpeta donde está `manifest.json`.
4. Abre el icono de la extensión y llena:
   - **Dirección de tu tablero**: por ejemplo `https://ecompro-iota.vercel.app`
   - **Clave**: la misma de `DROPI_LIVE_KEY`
5. Pulsa **Guardar** y luego **Probar conexión**.

## Usar

1. En otra pestaña abre Dropi → **Mis pedidos** y espera a que cargue la lista.
2. En la extensión pon **Desde** y **Hasta** (como el filtro de Dropi) y pulsa **Importar de Dropi a la plataforma**. No se descarga ningún archivo: los pedidos van directo al tablero.
3. Opcional: **Recargar Dropi automáticamente** cada cierto tiempo. Solo funciona con Dropi abierto en una pestaña.
4. **Copiar diagnóstico (sin datos personales)** sirve para pedir ayuda si algo falla.

## Cómo funciona por dentro

- `inject.js` y `content.js` corren en las páginas de Dropi (`*.dropi.gt` y `*.dropi.co`) y leen los pedidos.
- `normalize.js` ordena los datos al formato del tablero.
- `background.js` los manda en lotes de 200 a `POST {tu tablero}/api/dropi-live` con la cabecera `x-ec-key`.
- `api/dropi-live.js` recibe hasta 500 por petición, une por número de pedido sin repetir y guarda en Upstash Redis.
- `content-ecompro.js` corre en tu página del tablero (`*.vercel.app`).

## Errores comunes

| Mensaje | Qué hacer |
|---|---|
| "Falta la clave" | Escríbela en el icono de la extensión |
| "Clave incorrecta" (401) | No coincide con `DROPI_LIVE_KEY` de Vercel |
| "Falta la variable DROPI_LIVE_KEY" (503) | Créala en Vercel y haz Redeploy |
| "Falta conectar la base" (503) | Conecta Upstash Redis a tu proyecto de Vercel |
| "Abre Dropi en una pestaña (Mis pedidos)" | Abre Dropi y entra a Mis pedidos |
| "Recarga la pestaña de Dropi" | Ctrl+Shift+R en esa pestaña y vuelve a importar |
| "Sin datos todavía" | Dropi aún no cargó la lista: espera o recarga |

Si Dropi cambia el diseño de su página, la lectura puede dejar de funcionar. En ese caso usa el camino 1 (API) o el camino 3 (Excel).
