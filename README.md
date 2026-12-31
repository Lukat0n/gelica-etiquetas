# Gélica — Etiquetas

App web para procesar etiquetas de Cabify y E-Pick, agregar contenido del paquete y ordenar por producto.

## Clave del equipo

Es la misma de la app Llegadas. Con la clave alcanza para usar ETIK en cualquier compu: el servidor busca los productos de cada pedido, así que no hace falta el token de la tienda. Sin clave sigue funcionando con el ID de tienda y el token guardados en el navegador, pero sin lo que sigue.

El servidor está en el repo G-lica-app-cupones (`supabase/functions/etik` y `programados`). Si no responde, el PDF sale completo y se avisa en pantalla.

- **Avisos** (`components/Avisos.js`): mensajes a logística con botón Hecho y un globo rojo con la cantidad sin hacer. Sirven para lo que ya está impreso, donde la etiqueta no puede decir PRIORIDAD. Se revisan cada minuto. Marcar PRIORIDAD a un pedido que ya salió de ETIK, o que figura empaquetado en Tiendanube, crea el aviso solo.
- **Pedidos con PRIORIDAD**: se marcan por número o desde la lista de pedidos. Salen siempre primeros, con PRIORIDAD escrito en la tira.
- **Etiquetas sueltas** (`lib/sueltas.js`): un rótulo cargado a mano con el producto elegido. Se reconoce en el PDF del día por su código (número de envío manual de Envío Nube, seguimiento o código de Cabify): si ya viene, esa página queda con su producto y prioridad; si no, se agrega. Si ya había salido suelta y aparece en otro PDF, se saca y se avisa. Desde "Ya salieron" se puede volver a sacar durante 3 días.
- **Stock** (`lib/stock.js`): se carga cuánto hay de cada producto y sale solo lo que se puede completar: primero PRIORIDAD, después los pedidos más viejos. El resto se guarda en espera y vuelve solo en los próximos PDF cuando hay stock. Un producto sin número no tiene límite. El stock se descuenta al generar, una sola vez por rótulo (tabla `etik_salidas`).
- **Orden del PDF**: PRIORIDAD, después las agrupaciones en el orden elegido y, dentro de cada una, del pedido más viejo al más nuevo.
- **Códigos**: en la tira va el código de cada producto (RL, RM, G...). Los de fábrica están en `codigoPorDefecto` (`lib/pdfProcessor.js`); se cambian en "Código en la etiqueta" y quedan guardados para todo el equipo.
- **Etiquetas para otros días** (`lib/programados.js`): los rótulos programados en Llegadas para otro día se sacan del PDF y se guardan; el día que corresponde se suman solos, una sola vez.

## Setup local

```bash
npm install
npm run dev
```

Abrí http://localhost:3000

## Deploy en Vercel

1. Subí este repo a GitHub
2. Entrá a vercel.com → New Project
3. Importá el repo
4. Click Deploy — listo

## Actualizar pesos de productos

Editá `/lib/pdfProcessor.js`, línea ~10:

```js
const PRODUCTS = [
  { name: 'Tobillera',   weight: 0.235 },
  { name: 'Codera',      weight: 0.280 },
  { name: 'Rodillera',   weight: 0.500 },
  // Cuando tengas talles diferenciados:
  // { name: 'Rodillera S',  weight: 0.500 },
  // { name: 'Rodillera M',  weight: 0.510 },
  // { name: 'Rodillera L',  weight: 0.520 },
  // { name: 'Rodillera XL', weight: 0.530 },
  { name: 'Gorro',       weight: 0.400 },
  { name: 'Medias Spa',  weight: 0.100 },
];
```

Guardás, pusheás a GitHub, Vercel redeploya automático.
