// Etiquetas sueltas: rótulos cargados a mano, cada uno con el producto elegido.
// Los de Correo y E-Pick salen de Envío Nube, así que suelen venir también en el PDF del día:
//   - si está en el PDF, no se agrega: esa misma página queda con su producto y su prioridad
//   - si no está, se agrega al final
//   - si ya se había impreso suelta y aparece en otro PDF, se saca de ese PDF para que no vaya dos veces
import { PDFDocument } from 'pdf-lib';
import { leerPaginas } from './pdfProcessor';
import { aBase64, deBase64 } from './servidor';

/** Lee el PDF elegido: lo deja listo para guardar y busca los datos que lo identifican. */
export async function leerSuelta(file) {
  const buffer = await file.arrayBuffer();
  const doc = await PDFDocument.load(buffer.slice(0));
  const bytes = await doc.save();
  const paginas = await leerPaginas(buffer).catch(() => []);
  return { pdf: aBase64(bytes), paginas: doc.getPageCount(), orden: paginas.find(p => p.orden)?.orden || '', claves: paginas.map(p => p.claves) };
}

/** Nombre para mostrar: a quién va o, si no se escribió, su código. */
export const nombreSuelta = (s) => {
  const clave = (s.claves || []).flat().find(c => !c.startsWith('txt:'));
  return s.referencia || (clave ? (clave.length > 20 ? clave.slice(0, 8) : clave) : 'Etiqueta suelta');
};

/** ¿La página del PDF es este mismo rótulo? Los códigos mandan; si alguno no trae, decide el texto completo o el número de pedido. */
export function mismoRotulo(claves, orden, pagina) {
  const codigos = (lista) => lista.filter(c => !c.startsWith('txt:'));
  const a = new Set(codigos(claves)), b = new Set(codigos(pagina.claves));
  if (a.size && b.size) {
    const comunes = [...a].filter(c => b.has(c)).length;
    // Comparten código y ninguno contradice al otro: dos envíos del mismo remitente pueden compartir uno, pero no el de seguimiento
    return comunes > 0 && (comunes === a.size || comunes === b.size);
  }
  return claves.some(c => pagina.claves.includes(c)) || (!!orden && String(orden) === String(pagina.orden));
}

/**
 * Cruza las sueltas con el PDF del día. `incluir`: ids que se incluyen aunque ya hayan salido sueltas.
 * Devuelve el PDF, `fijas` (contenido de cada página que es de una suelta, desde 1) y qué pasó con cada una.
 */
export async function cruzarSueltas(buffer, sueltas, incluir = new Set()) {
  const resumen = { enPdf: [], agregadas: [], yaSalieron: [], faltan: [] };
  if (!sueltas.length) return { buffer, fijas: {}, ...resumen };

  const paginas = buffer ? await leerPaginas(buffer) : [];
  // Un código que se repite en muchas páginas es del remitente, no del envío
  const veces = {};
  for (const p of paginas) for (const c of p.claves) veces[c] = (veces[c] || 0) + 1;
  for (const p of paginas) p.claves = p.claves.filter(c => veces[c] <= 3);

  const deQuien = new Array(paginas.length).fill(null); // página del PDF → suelta
  const sacar = new Set(), agregar = [];
  // Primero las pendientes: si un rótulo se cargó dos veces, vale la que falta imprimir
  for (const s of [...sueltas].sort((a, b) => !!a.impresa_en - !!b.impresa_en)) {
    const claves = s.claves || (s.pdf ? (await leerPaginas(deBase64(s.pdf).buffer)).map(p => p.claves) : []);
    const faltan = [];
    let encontradas = 0;
    claves.forEach((c, n) => {
      const donde = paginas.flatMap((p, i) => (!deQuien[i] && mismoRotulo(c, s.order_number, p) ? [i] : []));
      if (!donde.length) return faltan.push(n);
      encontradas++;
      for (const i of donde) { deQuien[i] = s; if (s.impresa_en && s.salio_sola !== false && !incluir.has(s.id)) sacar.add(i); }
    });
    if (s.impresa_en) {
      if (encontradas && s.salio_sola !== false && !incluir.has(s.id)) resumen.yaSalieron.push(s);
      continue;
    }
    if (encontradas) resumen.enPdf.push(s);
    if (claves.length && !faltan.length) continue;
    if (!s.pdf) { resumen.faltan.push(s); continue; }
    agregar.push({ s, paginas: claves.length ? faltan : null });
    resumen.agregadas.push(s);
  }

  const datos = (s, orden, enPdf) => ({ suelta: s.id, combo: s.contenido, orden: orden || (s.order_number ? String(s.order_number) : ''), referencia: nombreSuelta(s), enPdf });
  const fijas = {};
  if (!sacar.size && !agregar.length) {
    deQuien.forEach((s, i) => { if (s) fijas[i + 1] = datos(s, paginas[i].orden, true); });
    return { buffer, fijas, ...resumen };
  }

  const doc = await PDFDocument.create();
  if (buffer) {
    const quedan = paginas.map((_, i) => i).filter(i => !sacar.has(i));
    const copias = await doc.copyPages(await PDFDocument.load(buffer.slice(0)), quedan);
    copias.forEach((pagina, k) => {
      doc.addPage(pagina);
      const i = quedan[k];
      if (deQuien[i]) fijas[k + 1] = datos(deQuien[i], paginas[i].orden, true);
    });
  }
  for (const { s, paginas: cuales } of agregar) {
    const origen = await PDFDocument.load(deBase64(s.pdf));
    for (const pagina of await doc.copyPages(origen, cuales || origen.getPageIndices())) {
      doc.addPage(pagina);
      fijas[doc.getPageCount()] = datos(s, '', false);
    }
  }
  return { buffer: doc.getPageCount() ? (await doc.save()).buffer : null, fijas, ...resumen };
}
