// Etiquetas sueltas: rótulos cargados a mano, cada uno con el producto elegido.
// Se suman como páginas al PDF del día y su contenido no se busca en Tiendanube.
import { PDFDocument } from 'pdf-lib';
import { leerOrdenes } from './pdfProcessor';
import { aBase64, deBase64 } from './servidor';

/** Lee el PDF elegido: lo deja listo para guardar y busca si trae número de pedido. */
export async function leerSuelta(file) {
  const buffer = await file.arrayBuffer();
  const doc = await PDFDocument.load(buffer.slice(0));
  const bytes = await doc.save();
  const ordenes = await leerOrdenes(buffer).catch(() => []);
  return { pdf: aBase64(bytes), paginas: doc.getPageCount(), orden: ordenes.find(Boolean) || '' };
}

/** Agrega las sueltas al final del PDF. `fijas`: qué contiene cada página agregada (número de página desde 1). */
export async function sumarSueltas(buffer, sueltas) {
  const conPdf = sueltas.filter(s => s.pdf);
  if (!conPdf.length) return { buffer, fijas: {} };
  const doc = buffer ? await PDFDocument.load(buffer.slice(0)) : await PDFDocument.create();
  const fijas = {};
  for (const s of conPdf) {
    const origen = await PDFDocument.load(deBase64(s.pdf));
    for (const pagina of await doc.copyPages(origen, origen.getPageIndices())) {
      doc.addPage(pagina);
      fijas[doc.getPageCount()] = { suelta: s.id, combo: s.contenido, orden: s.order_number ? String(s.order_number) : '', referencia: s.referencia };
    }
  }
  return { buffer: (await doc.save()).buffer, fijas };
}
