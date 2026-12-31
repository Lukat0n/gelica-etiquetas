// Servidor compartido por el equipo (repo G-lica-app-cupones, supabase/functions). Se entra con la clave del equipo.
const BASE = 'https://mbipihpxrjkfnpvtomca.supabase.co/functions/v1/';

const servidor = (funcion) => async (ruta, clave, cuerpo) => {
  const r = await fetch(`${BASE}${funcion}/${ruta}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-panel-key': clave },
    body: JSON.stringify(cuerpo || {}),
  }).catch(() => { throw new Error('sin conexión'); });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'no respondió');
  return d;
};

// Si cambia cómo se arma el PDF, subir este número y VERSION_MINIMA en supabase/functions/etik: las pestañas viejas dejan de sumar etiquetas y piden recargar
export const VERSION = 3;

/** ¿Se publicó una versión nueva desde que se abrió esta pestaña? Sin conexión, se asume que no. */
export async function hayVersionNueva() {
  const actual = window.__NEXT_DATA__?.buildId;
  const html = await fetch('/', { cache: 'no-store' }).then(r => (r.ok ? r.text() : '')).catch(() => '');
  const publicada = (html.match(/"buildId":"([^"]+)"/) || [])[1];
  return !!actual && !!publicada && actual !== publicada;
}

export const programados = servidor('programados');
export const etik = servidor('etik');

export const aBase64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
};
export const deBase64 = (b64) => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
