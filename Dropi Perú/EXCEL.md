# Dropi Perú: importar con un archivo de Excel o CSV

Sirve cuando no quieres usar la API. No necesita nada en Vercel.

1. En Dropi Perú exporta tus órdenes (con guía, nombre del cliente, producto y transportadora).
2. En el tablero: Logística → Pedidos → **Traer guías, clientes y productos desde Dropi**.
3. Sube el archivo (Excel o CSV) o pega las filas.
4. Las columnas se reconocen solas por su encabezado: número de pedido, guía, cliente, teléfono, producto, transportadora, fecha, estado, ciudad, departamento, dirección, novedad y valor.

## Reglas

- Cada pedido se une por su **número de orden**: los que ya existen solo se completan y los que no existen se agregan como nuevos.
- Si un encabezado no se reconoce, esa columna se ignora. Revisa que el archivo traiga el número de orden.
- Los datos importados quedan guardados en tu navegador y, si hay base conectada, también en ella.
- Puedes borrar lo importado desde el mismo cuadro.

## Ojo con Perú

- Los departamentos de Perú pueden salir como "Sin determinar" porque el tablero usa la lista de Guatemala. Si tu archivo trae la columna de departamento, se usa esa.
- Los estados se reconocen por palabras como entregado, devolución, cancelado, en ruta o pendiente. Si Dropi Perú usa otras palabras, el estado puede quedar mal: revisa unos cuantos pedidos.

## Datos personales

El archivo trae nombres, teléfonos y direcciones de clientes. No lo compartas ni lo subas a servicios externos.
