import { useState } from 'react';

const hora = (iso) => {
  const d = new Date(iso), hoy = d.toDateString() === new Date().toDateString();
  return (hoy ? '' : d.toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric' }) + ' ') + d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
};

// Globo rojo con la cantidad de avisos sin hacer, como los mensajes sin leer de WhatsApp
export function GloboAvisos({ cantidad }) {
  return (
    <button className={cantidad ? 'globo globo-rojo' : 'globo'} aria-label={cantidad === 1 ? '1 aviso sin hacer' : `${cantidad} avisos sin hacer`}
      onClick={() => document.getElementById('avisos')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
      <svg viewBox="0 0 48 44" width="46" height="42" aria-hidden="true">
        <path d="M24 2C11.8 2 2 10.3 2 20.6c0 5.7 3 10.7 7.8 14.1L8 42l9-4.1c2.2.5 4.6.8 7 .8 12.2 0 22-8.1 22-18.1S36.2 2 24 2z" fill="currentColor" />
      </svg>
      <span>{cantidad > 99 ? '99+' : cantidad || ''}</span>
    </button>
  );
}

// Avisos a logística: para lo que ya está impreso o empaquetado, donde la etiqueta ya no puede decir PRIORIDAD.
export default function Avisos({ avisos, crear, hecho, styles }) {
  const [numero, setNumero] = useState('');
  const [texto, setTexto] = useState('');
  const [prioridad, setPrioridad] = useState(true);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const faltan = avisos.filter(a => !a.hecho_en), hechos = avisos.filter(a => a.hecho_en).sort((a, b) => Date.parse(b.hecho_en) - Date.parse(a.hecho_en));

  const enviar = async (e) => {
    e.preventDefault();
    setOcupado(true);
    setError('');
    try {
      const r = await crear({ numero, texto, prioridad });
      setNumero('');
      setTexto('');
      setPrioridad(true);
      if (r.aviso) setError(`Quedó avisado. ${r.aviso}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setOcupado(false);
    }
  };
  const marcar = (id, deshacer) => hecho(id, deshacer).catch(err => setError(err.message));

  const contenido = (a) => (
    <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
      {a.prioridad && <><span style={styles.prioridad}>PRIORIDAD</span> </>}
      {a.order_number && <><b style={{ fontSize: 16 }}>#{a.order_number}</b> {a.cliente_nombre}</>}
      {a.texto && <span style={{ display: 'block', fontSize: 14, fontWeight: 600, marginTop: a.order_number ? 4 : 0 }}>{a.texto}</span>}
      {a.productos && <span style={{ display: 'block', color: '#777', marginTop: 3 }}>{a.productos}</span>}
      <span style={{ display: 'block', color: '#999', fontSize: 12, marginTop: 3 }}>{a.hecho_en ? `Hecho ${hora(a.hecho_en)}` : `Avisado ${hora(a.creado_en)}`}</span>
    </span>
  );

  return (
    <div id="avisos" style={{ ...styles.card, scrollMarginTop: 90, ...(faltan.length ? { border: '2px solid #e02020' } : {}) }}>
      <h2 style={styles.cardTitle}>Avisos{faltan.length ? `: ${faltan.length} sin hacer` : ''}</h2>
      {faltan.length === 0 && <p style={styles.helpText}>No hay avisos pendientes.</p>}
      {faltan.map(a => (
        <div key={a.id} style={{ ...styles.listItem, gap: 12, padding: '12px 0' }}>
          {contenido(a)}
          <button style={{ ...styles.btnSave, background: '#22a066', padding: '12px 22px', fontSize: 14, fontWeight: 600, flexShrink: 0 }} aria-label={`Hecho: ${a.order_number ? '#' + a.order_number : a.texto}`} onClick={() => marcar(a.id)}>Hecho</button>
        </div>
      ))}

      <details style={{ marginTop: 14 }}>
        <summary style={{ cursor: 'pointer', fontSize: 13 }}>Dejar un aviso</summary>
        <form onSubmit={enviar} style={{ marginTop: 12 }}>
          <p style={{ ...styles.helpText, marginTop: 0 }}>Para pedidos que ya están impresos o empaquetados, donde la etiqueta ya no puede decir PRIORIDAD. También podés dejar solo un mensaje.</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <input style={{ ...styles.input, flex: '1 1 130px', width: 'auto', minWidth: 0 }} inputMode="numeric" placeholder="Número de pedido" aria-label="Pedido del aviso" value={numero} onChange={e => setNumero(e.target.value)} />
            <input style={{ ...styles.input, flex: '3 1 220px', width: 'auto', minWidth: 0 }} maxLength={300} placeholder="Mensaje (opcional)" aria-label="Mensaje del aviso" value={texto} onChange={e => setTexto(e.target.value)} />
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, margin: '12px 0', cursor: 'pointer' }}>
            <input type="checkbox" checked={prioridad} onChange={e => setPrioridad(e.target.checked)} /> Este pedido tiene PRIORIDAD
          </label>
          <button style={{ ...styles.btnSave, ...(ocupado ? styles.btnDisabled : {}) }} disabled={ocupado || !(numero.trim() || texto.trim())}>Avisar</button>
        </form>
      </details>
      {error && <div style={{ ...styles.warn, margin: '12px 0 0' }} role="alert">{error}</div>}

      {hechos.length > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary style={{ cursor: 'pointer', fontSize: 13 }}>Ya hechos ({hechos.length})</summary>
          {hechos.map(a => (
            <div key={a.id} style={{ ...styles.listItem, gap: 12 }}>{contenido(a)}<button style={{ ...styles.btnTexto, flexShrink: 0 }} onClick={() => marcar(a.id, true)}>Volver a avisar</button></div>
          ))}
        </details>
      )}
    </div>
  );
}
