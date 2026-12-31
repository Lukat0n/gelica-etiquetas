import { useState } from 'react';

// Pedidos marcados como PRIORIDAD: salen primeros en todos los PDF hasta que se desmarcan.
export default function Prioridad({ prioridades, marcar, avisar, styles }) {
  const [numero, setNumero] = useState('');
  const [aviso, setAviso] = useState('');
  const [empaquetado, setEmpaquetado] = useState(null); // pedido recién marcado que figura empaquetado en Tiendanube
  const [ocupado, setOcupado] = useState(false);
  const faltan = prioridades.filter(p => !p.impresa_en);

  const agregar = async (e) => {
    e.preventDefault();
    setOcupado(true);
    setAviso('');
    setEmpaquetado(null);
    try {
      const r = await marcar(numero, true);
      setNumero('');
      setAviso(r.avisado ? `La etiqueta del #${r.order_number} ya estaba impresa, así que no va a decir PRIORIDAD. Lo dejé en Avisos para que lo vean.` : r.aviso ? `#${r.order_number} marcado. ${r.aviso}` : '');
      if (r.empaquetado) setEmpaquetado(r.order_number);
    } catch (err) {
      setAviso(err.message);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div style={styles.card}>
      <h2 style={styles.cardTitle}>Pedidos con PRIORIDAD{faltan.length ? `: ${faltan.length}` : ''}</h2>
      <p style={styles.helpText}>Salen siempre primeros en el PDF, con la palabra PRIORIDAD en la etiqueta.</p>
      <form style={{ display: 'flex', gap: 8 }} onSubmit={agregar}>
        <input style={styles.input} inputMode="numeric" placeholder="Número de pedido" aria-label="Pedido con prioridad" value={numero} onChange={e => setNumero(e.target.value)} />
        <button style={{ ...styles.btnSave, ...(ocupado ? styles.btnDisabled : {}) }} disabled={ocupado || !numero.trim()}>Marcar</button>
      </form>
      {aviso && <div style={{ ...styles.warn, margin: '12px 0 0' }} role="alert">{aviso}</div>}
      {empaquetado && (
        <div style={{ ...styles.warn, margin: '12px 0 0', display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', alignItems: 'center' }} role="alert">
          <span style={{ flex: '1 1 220px' }}>El <b>#{empaquetado}</b> figura empaquetado en Tiendanube. Si su etiqueta ya está impresa, no va a decir PRIORIDAD.</span>
          <button style={styles.btnTexto} onClick={() => avisar({ numero: empaquetado, prioridad: true }).then(() => setEmpaquetado(null)).catch(err => setAviso(err.message))}>Ya está impresa: avisarles</button>
        </div>
      )}
      {faltan.length > 0 && (
        <div style={{ marginTop: 10 }}>
          {faltan.map(p => (
            <div key={p.order_number} style={styles.listItem}>
              <span><b>#{p.order_number}</b> {p.cliente_nombre}</span>
              <button style={styles.btnTexto} aria-label={`Sacar prioridad al ${p.order_number}`} onClick={() => marcar(p.order_number, false).catch(err => setAviso(err.message))}>Sacar</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
