# Camino 3: importar con un archivo de Excel o CSV

Sirve cuando no quieres usar la API ni la extensión. No necesita nada en Vercel.

1. En Dropi exporta tus órdenes (con guía, nombre del cliente, producto y transportadora) y ábrelo en Excel si quieres revisarlo.
2. En el tablero: Logística → Pedidos → **Traer guías, clientes y productos desde Dropi**.
3. Sube el archivo (Excel o CSV) o pega las filas.
4. Las columnas se reconocen solas por su encabezado: número de pedido, guía, cliente, teléfono, producto, transportadora, fecha, estado, ciudad, departamento, dirección, novedad y valor.

## Reglas

- Cada pedido se une por su **número de orden**: los que ya existen solo se completan y los que no existen se agregan como nuevos.
- Si un encabezado no se reconoce, esa columna se ignora. Revisa que el archivo traiga el número de orden.
- Los datos importados quedan guardados en tu navegador y, si hay base conectada, también en ella.
- Puedes borrar lo importado desde el mismo cuadro, con el botón de eliminar lo importado.

## Datos personales

El archivo trae nombres, teléfonos y direcciones de clientes. No lo compartas ni lo subas a servicios externos.
