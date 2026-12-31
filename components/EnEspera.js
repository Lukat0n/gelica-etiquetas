import { useState } from 'react';
import { nombreSuelta } from '../lib/sueltas';
import { lleva } from '../lib/stock';
import { textoContenido } from './Sueltas';

// Etiquetas que no salieron por falta de stock. Se guardan acá y salen solas, las más viejas primero, cuando hay stock.
export default function EnEspera({ etiquetas, quitar, styles }) {
  const [aviso, setAviso] = useState('');
  if (!etiquetas.length) return null;
  const total = {};
  for (const e of etiquetas) for (const [p, q] of Object.entries(lleva(e.contenido))) total[p] = (total[p] || 0) + q;

  return (
    <div style={styles.card}>
      <h2 style={styles.cardTitle}>En espera por stock: {etiquetas.length}</h2>
      <p style={styles.helpText}>No hace falta volver a buscarlas. Cuando entre stock, analizá un PDF (o seguí sin PDF), poné cuánto hay y salen solas, las más viejas primero.</p>
      <p style={{ fontSize: 13, margin: 0 }}>Piden: {Object.entries(total).sort((a, b) => b[1] - a[1]).map(([p, q]) => `${q} ${p}`).join(', ')}</p>
      {aviso && <div style={{ ...styles.warn, margin: '12px 0 0' }} role="alert">{aviso}</div>}
      <details style={{ marginTop: 12 }}>
        <summary style={{ cursor: 'pointer', fontSize: 13 }}>Ver cuáles son</summary>
        {[...etiquetas].sort((a, b) => Date.parse(a.fecha) - Date.parse(b.fecha)).map(e => (
          <div key={e.id} style={{ ...styles.listItem, gap: 10 }}>
            <span><b>{nombreSuelta(e)}</b> <span style={{ color: '#777' }}>{textoContenido(e.contenido)}</span></span>
            <button style={styles.btnTexto} aria-label={`Borrar ${nombreSuelta(e)}`} onClick={() => quitar(e.id).catch(err => setAviso(err.message))}>Borrar</button>
          </div>
        ))}
      </details>
    </div>
  );
}
