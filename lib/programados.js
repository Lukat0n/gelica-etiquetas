// Entregas programadas: rótulos que el cliente pidió recibir otro día.
// Se marcan en la app Llegadas (pestaña "Programados"). Acá, al generar:
//   - los que son para otro día se sacan del PDF y se guardan
//   - los guardados para hoy se suman
import { PDFDocument } from 'pdf-lib';
import { leerPDF } from './pdfProcessor';
import { aBase64, deBase64, programados as api } from './servidor';

export async function extraerPaginas(doc, indices) {
  const nuevo = await PDFDocument.create();
  (await nuevo.copyPages(doc, indices)).forEach(p => nuevo.addPage(p));
  return nuevo.save();
}

/**
 * Arma el PDF de hoy. `buffer` puede ser null: usa solo los rótulos guardados para hoy.
 * Un rótulo se saca del PDF recién cuando quedó guardado: si algo falla, queda en el de hoy y se avisa.
 */
export async function aplicarProgramados(buffer, clave) {
  const paginas = buffer ? (await leerPDF(buffer)).paginas.map(p => p.orden) : [];            // número de orden de cada página ('' si no se leyó)
  const ordenes = [...new Set(paginas.filter(Boolean).map(Number))];
  const r = await api('cruzar', clave, { ordenes, con_pdf: true });

  const original = buffer ? await PDFDocument.load(buffer.slice(0)) : null;
  const pospuestos = [], fallaron = [];
  for (const p of r.posponer) {
    const indices = paginas.flatMap((o, i) => (Number(o) === Number(p.order_number) ? [i] : []));
    try {
      await api('guardar', clave, { order_number: p.order_number, pdf: aBase64(await extraerPaginas(original, indices)) });
      pospuestos.push(p);
    } catch (e) {
      fallaron.push({ ...p, error: e.message });
    }
  }

  const sacar = new Set(pospuestos.map(p => Number(p.order_number)));
  const quedan = paginas.map((o, i) => i).filter(i => !(paginas[i] && sacar.has(Number(paginas[i]))));
  const sumados = [], sinRotulo = [];
  const nuevo = await PDFDocument.create();
  if (original && quedan.length) (await nuevo.copyPages(original, quedan)).forEach(p => nuevo.addPage(p));
  for (const p of r.para_hoy) {
    if (!p.pdf) { sinRotulo.push(p); continue; }
    const doc = await PDFDocument.load(deBase64(p.pdf));
    (await nuevo.copyPages(doc, doc.getPageIndices())).forEach(x => nuevo.addPage(x));
    sumados.push(p);
  }

  const total = nuevo.getPageCount();
  return {
    buffer: total ? (await nuevo.save()).buffer : null,
    pospuestos, fallaron, sumados, sinRotulo, otros: r.otros.map(o => ({ ...o, guardada: o.guardada || sacar.has(Number(o.order_number)) })),
    yaSalieron: r.ya_salieron || [],
    ids: [...sumados, ...r.en_pdf].map(p => p.id),
  };
}
