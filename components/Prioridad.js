import { useState } from 'react';

// Pedidos marcados como PRIORIDAD: salen primeros en todos los PDF hasta que se desmarcan.
export default function Prioridad({ prioridades, marcar, styles }) {
  const [numero, setNumero] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const faltan = prioridades.filter(p => !p.impresa_en);

  const agregar = async (e) => {
    e.preventDefault();
    setOcupado(true);
    setAviso('');
    try {
      const r = await marcar(numero, true);
      setNumero('');
      setAviso(r.avisado ? `El #${r.order_number} ya está impreso o empaquetado, así que su etiqueta no va a decir PRIORIDAD. Lo dejé en Avisos para que lo vean.` : r.aviso ? `#${r.order_number} marcado. ${r.aviso}` : '');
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
