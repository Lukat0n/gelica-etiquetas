// Etiquetas guardadas en el servidor: las sueltas (cargadas a mano con el producto elegido) y las que quedaron en
// espera por falta de stock. Pueden venir también en el PDF del día (Envío Nube), así que se cruzan:
//   - si está en el PDF, no se agrega: esa misma página queda con su producto y su prioridad
//   - si no está, se agrega
//   - si ya se había impreso aparte y aparece en otro PDF, se saca de ese PDF para que no vaya dos veces
import { PDFDocument } from 'pdf-lib';
import { leerPDF } from './pdfProcessor';
import { extraerPaginas } from './programados';
import { aBase64, etik } from './servidor';
import { idLabel } from './stock';

/** Lee el PDF elegido: lo deja listo para guardar y busca los datos que lo identifican. */
export async function leerSuelta(file) {
  const buffer = await file.arrayBuffer();
  const doc = await PDFDocument.load(buffer.slice(0));
  const bytes = await doc.save();
  const { paginas } = await leerPDF(buffer).catch(() => ({ paginas: [] }));
  return { pdf: aBase64(bytes), paginas: doc.getPageCount(), orden: paginas.find(p => p.orden)?.orden || '', claves: paginas.map(p => p.claves) };
}

/** Nombre para mostrar: a quién va, su pedido o su código. */
export const nombreSuelta = (s) => {
  const clave = (s.claves || []).flat().find(c => !c.startsWith('txt:'));
  return s.referencia || (s.order_number ? `#${s.order_number}` : clave ? (clave.length > 20 ? clave.slice(0, 8) : clave) : 'Etiqueta suelta');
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
 * Cruza las guardadas con las páginas del PDF del día. `incluir`: incluir las que ya habían salido aparte.
 * Devuelve las etiquetas a procesar y qué pasó con cada guardada. Las que no están en el PDF van con page null y n (su página en el PDF guardado).
 */
export function cruzarSueltas(paginas, sueltas, incluir = false) {
  // Un código que se repite en muchas páginas es del remitente, no del envío
  const veces = {};
  for (const p of paginas) for (const c of p.claves) veces[c] = (veces[c] || 0) + 1;
  const propias = paginas.map(p => ({ orden: p.orden, claves: p.claves.filter(c => veces[c] <= 3) }));

  const deQuien = paginas.map(() => null), sacar = new Set(), agregadas = [];
  const r = { enPdf: [], agregadas: [], yaSalieron: [] };
  const datos = (s) => ({ suelta: s.id, combo: s.contenido, referencia: nombreSuelta(s), fecha: s.fecha });
  // Primero las pendientes: si un rótulo se cargó dos veces, vale la que falta imprimir
  for (const s of [...sueltas].sort((a, b) => !!a.impresa_en - !!b.impresa_en)) {
    const aparte = s.impresa_en && s.salio_sola !== false && !incluir;
    let encontradas = 0, faltan = 0;
    (s.claves || [[]]).forEach((claves, n) => {
      const donde = propias.flatMap((p, i) => ((!deQuien[i] || deQuien[i] === s) && mismoRotulo(claves, s.order_number, p) ? [i] : []));
      for (const i of donde) { deQuien[i] = s; if (aparte) sacar.add(i); }
      if (donde.length) { encontradas++; return; }
      if (s.impresa_en) return;
      faltan++;
      agregadas.push({ ...datos(s), page: null, n, enPdf: false, claves, orden: s.order_number ? String(s.order_number) : '', peso: 0 });
    });
    if (aparte && encontradas) r.yaSalieron.push(s);
    // Las que estaban en espera se informan aparte, en el stock
    if (!s.impresa_en && !s.espera) { if (encontradas) r.enPdf.push(s); if (faltan) r.agregadas.push(s); }
  }
  const labels = paginas.flatMap((p, i) => (sacar.has(i) ? [] : [deQuien[i] ? { ...p, ...datos(deQuien[i]), enPdf: true } : p]));
  return { labels: [...labels, ...agregadas], ...r };
}

/** Guarda en espera etiquetas del PDF del día que no tienen stock. Devuelve { page: id }. Si una falla, corta con error. */
export async function guardarEnEspera(buffer, labels, clave) {
  const ids = {};
  if (!labels.length) return ids;
  const doc = await PDFDocument.load(buffer.slice(0));
  // Las páginas de un mismo rótulo se guardan juntas
  const grupos = Object.values(labels.reduce((g, l) => { (g[idLabel(l) || `pagina:${l.page}`] ||= []).push(l); return g; }, {}));
  const guardar = async (ls) => {
    const pdf = aBase64(await extraerPaginas(doc, ls.map(l => l.page - 1))), [l] = ls;
    const cuerpo = { pdf, contenido: l.combo, order_number: l.orden, claves: ls.map(x => x.claves), fecha: l.fecha, espera: true };
    const r = await etik('suelta', clave, cuerpo).catch(() => etik('suelta', clave, cuerpo)); // el servidor no la guarda dos veces
    for (const x of ls) ids[x.page] = r.id;
  };
  for (let i = 0; i < grupos.length; i += 5) {
    const mal = (await Promise.allSettled(grupos.slice(i, i + 5).map(guardar))).find(r => r.status === 'rejected');
    if (mal) throw Object.assign(mal.reason, { ids }); // las que sí se guardaron van en ids
  }
  return ids;
}

/** PDF de las guardadas que hay que agregar: { id: base64 }. */
export async function traerPdfs(ids, clave) {
  const pdfs = {};
  for (let i = 0; i < ids.length; i += 20) Object.assign(pdfs, (await etik('pdfs', clave, { ids: ids.slice(i, i + 20) })).pdfs);
  return pdfs;
}
