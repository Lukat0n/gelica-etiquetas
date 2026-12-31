import { useRef, useState } from 'react';
import { nombreCorto } from '../lib/pdfProcessor';
import { leerSuelta, nombreSuelta } from '../lib/sueltas';

const OTRO = '__otro__';
const FILA = { nombre: '', otro: '', cantidad: 1 };

export const textoContenido = (contenido) =>
  Object.entries(contenido || {}).map(([n, q]) => (q > 1 ? `${q}x ` : '') + nombreCorto(n)).join(' + ');

// Etiqueta suelta: se sube el rótulo y se elige qué producto lleva. Sale en el próximo PDF que genere cualquiera del equipo.
export default function Sueltas({ sueltas, productos, codigo, guardar, cambiar, quitar, styles }) {
  const [rotulo, setRotulo] = useState(null); // { nombre, pdf, paginas, orden }
  const [filas, setFilas] = useState([FILA]);
  const [referencia, setReferencia] = useState('');
  const [prioridad, setPrioridad] = useState(false);
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const inputRef = useRef();
  const faltan = sueltas.filter(s => !s.impresa_en), salieron = sueltas.filter(s => s.impresa_en && Date.now() - new Date(s.impresa_en) < 3 * 864e5);

  const elegir = async (file) => {
    if (!file) return;
    setAviso('');
    setRotulo(null);
    try {
      const r = await leerSuelta(file);
      setRotulo({ ...r, nombre: file.name });
      setReferencia(r.orden ? `Pedido #${r.orden}` : '');
      if (!r.claves.flat().length) setAviso('Esta etiqueta es una imagen y no pude leerle ningún código. Si también viene en el PDF del día no la voy a reconocer: fijate que no salga dos veces.');
    } catch (e) {
      console.error(e);
      setAviso('No pude leer ese archivo. Tiene que ser el PDF de la etiqueta.');
    }
  };

  const setFila = (i, cambio) => setFilas(filas.map((f, j) => (j === i ? { ...f, ...cambio } : f)));

  const enviar = async (e) => {
    e.preventDefault();
    const contenido = {};
    for (const f of filas) {
      const nombre = f.nombre === OTRO ? f.otro.trim() : f.nombre;
      if (nombre) contenido[nombre] = (contenido[nombre] || 0) + Number(f.cantidad);
    }
    if (!Object.keys(contenido).length) return setAviso('Elegí qué producto va en el paquete.');
    setOcupado(true);
    setAviso('');
    try {
      await guardar({ pdf: rotulo.pdf, contenido, referencia, order_number: rotulo.orden, prioridad, claves: rotulo.claves });
      setRotulo(null);
      setFilas([FILA]);
      setReferencia('');
      setPrioridad(false);
    } catch (err) {
      setAviso('No se guardó: ' + err.message);
    } finally {
      setOcupado(false);
    }
  };

  const hacer = (accion) => accion.catch(err => setAviso(err.message));
  const fila = (s, botones) => (
    <div key={s.id} style={{ ...styles.listItem, gap: 10 }}>
      <span>
        {s.prioridad && <span style={styles.prioridad}>PRIORIDAD</span>} <b>{textoContenido(s.contenido)}</b>
        <span style={{ color: '#777' }}> · {nombreSuelta(s)}</span>
      </span>
      <span style={{ display: 'flex', gap: 4, flexShrink: 0 }}>{botones}</span>
    </div>
  );

  return (
    <div style={styles.card}>
      <h2 style={styles.cardTitle}>Etiquetas sueltas{faltan.length ? `: ${faltan.length}` : ''}</h2>
      <p style={styles.helpText}>Subí una etiqueta y elegí qué producto lleva. Si ya viene en el PDF del día, queda en su lugar con ese producto; si no, se agrega.</p>

      <input ref={inputRef} type="file" accept=".pdf,application/pdf" aria-label="Etiqueta suelta" style={{ display: 'none' }}
        onChange={e => { elegir(e.target.files[0]); e.target.value = ''; }} />
      {!rotulo && <button style={styles.btnSave} onClick={() => inputRef.current.click()}>Cargar una etiqueta</button>}

      {rotulo && (
        <form onSubmit={enviar}>
          <p style={{ fontSize: 13, margin: '0 0 12px', overflowWrap: 'anywhere' }}><b>{rotulo.nombre}</b></p>
          {rotulo.paginas > 1 && <div style={styles.warn}>Ese PDF tiene {rotulo.paginas} páginas: van a salir todas, con el mismo producto. Si son etiquetas distintas, cargalas por separado.</div>}
          <p style={styles.optLabel}>Qué producto lleva</p>
          {filas.map((f, i) => (
            <div key={i} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
              <select style={{ ...styles.input, flex: '1 1 180px', width: 'auto', minWidth: 0 }} aria-label={`Producto ${i + 1}`} value={f.nombre} onChange={e => setFila(i, { nombre: e.target.value })}>
                <option value="">Elegí el producto</option>
                {productos.map(p => <option key={p} value={p}>{nombreCorto(p)}{codigo(p) ? ` (${codigo(p)})` : ''}</option>)}
                <option value={OTRO}>Otro, escribirlo</option>
              </select>
              {f.nombre === OTRO && <input style={{ ...styles.input, flex: '1 1 140px', width: 'auto', minWidth: 0 }} maxLength={60} placeholder="Qué lleva" aria-label={`Otro producto ${i + 1}`} value={f.otro} onChange={e => setFila(i, { otro: e.target.value })} />}
              <select style={{ ...styles.input, width: 64 }} aria-label={`Cantidad ${i + 1}`} value={f.cantidad} onChange={e => setFila(i, { cantidad: e.target.value })}>
                {Array.from({ length: 20 }, (_, n) => <option key={n} value={n + 1}>{n + 1}</option>)}
              </select>
              {filas.length > 1 && <button type="button" style={styles.btnTexto} onClick={() => setFilas(filas.filter((_, j) => j !== i))}>Quitar</button>}
            </div>
          ))}
          <button type="button" style={{ ...styles.btnTexto, marginBottom: 12 }} onClick={() => setFilas([...filas, FILA])}>Agregar otro producto</button>
          <p style={styles.optLabel}>Para quién es (opcional)</p>
          <input style={{ ...styles.input, marginBottom: 12 }} maxLength={80} aria-label="Para quién es" value={referencia} onChange={e => setReferencia(e.target.value)} />
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginBottom: 14, cursor: 'pointer' }}>
            <input type="checkbox" checked={prioridad} onChange={e => setPrioridad(e.target.checked)} /> PRIORIDAD, que salga primera
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <button style={{ ...styles.btnSave, ...(ocupado ? styles.btnDisabled : {}) }} disabled={ocupado}>{ocupado ? 'Guardando...' : 'Guardar etiqueta'}</button>
            <button type="button" style={styles.btnTexto} onClick={() => { setRotulo(null); setAviso(''); }}>Cancelar</button>
          </div>
        </form>
      )}
      {aviso && <div style={{ ...styles.warn, margin: '12px 0 0' }} role="alert">{aviso}</div>}

      {faltan.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <p style={styles.sectionTitle}>Salen en el próximo PDF</p>
          {faltan.map(s => fila(s, <>
            <button style={styles.btnTexto} onClick={() => hacer(cambiar(s.id, { prioridad: !s.prioridad }))}>{s.prioridad ? 'Sacar prioridad' : 'Dar prioridad'}</button>
            <button style={styles.btnTexto} onClick={() => hacer(quitar(s.id))}>Borrar</button>
          </>))}
        </div>
      )}
      {salieron.length > 0 && (
        <details style={{ marginTop: 14 }}>
          <summary style={{ cursor: 'pointer', fontSize: 13 }}>Ya salieron ({salieron.length})</summary>
          {salieron.map(s => fila(s, <button style={styles.btnTexto} onClick={() => hacer(cambiar(s.id, { reponer: true }))}>Volver a sacar</button>))}
        </details>
      )}
    </div>
  );
}
