// Reparto por stock: qué etiquetas salen y cuáles esperan.
import { huella, nombreCorto, porAntiguedad } from './pdfProcessor';

/** Identifica un rótulo entre un PDF y otro, para no descontar su stock dos veces. null si no se le pudo leer nada. */
export const idLabel = (l) => (l.claves?.length ? huella(l.claves.join('|')) : l.orden ? `pedido:${l.orden}` : null);

/** { "Rodillera L": 2 }: lo que lleva, con el nombre corto (el mismo producto puede venir escrito de dos formas). */
export function lleva(combo) {
  const r = {};
  for (const [p, q] of Object.entries(combo || {})) r[nombreCorto(p)] = (r[nombreCorto(p)] || 0) + q;
  return r;
}

/**
 * Reparte el stock: primero PRIORIDAD, después los pedidos más viejos. Un pedido sale solo si alcanza todo lo que lleva;
 * si no, espera y no le saca stock a los que sí se pueden completar.
 * `stock`: { producto: cantidad }; un producto que no figura no tiene límite. `salieron`: ids ya descontados en otro PDF.
 */
export function repartir(labels, stock, salieron) {
  const quedan = { ...stock }, decidido = new Map(), salen = [], espera = [], productos = {};
  for (const l of [...labels].sort((a, b) => (b.prioridad ? 1 : 0) - (a.prioridad ? 1 : 0) || porAntiguedad(a, b))) {
    const id = idLabel(l), pide = Object.entries(lleva(l.combo));
    let faltan = id ? decidido.get(id) : undefined; // dos páginas del mismo rótulo van juntas
    if (!faltan) {
      faltan = [];
      if (!id || !salieron.has(id)) {
        faltan = pide.filter(([p, q]) => p in quedan && quedan[p] < q).map(([p]) => p);
        for (const [p, q] of pide) {
          const x = (productos[p] ||= { pide: 0, sale: 0 });
          x.pide += q;
          if (faltan.length) continue;
          x.sale += q;
          if (p in quedan) quedan[p] -= q;
        }
      }
      if (id) decidido.set(id, faltan);
    }
    if (faltan.length) espera.push({ ...l, faltan }); else salen.push(l);
  }
  return { salen, espera, productos };
}
