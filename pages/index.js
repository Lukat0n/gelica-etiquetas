import { useState, useRef, useCallback, useEffect } from 'react';
import Head from 'next/head';
import { codigoPorDefecto, comboKey, completarContenidos, generatePDF, leerPDF, mapTiendaNubeName, nombreCorto, resumir } from '../lib/pdfProcessor';
import { aplicarProgramados } from '../lib/programados';
import { cruzarSueltas, guardarEnEspera, nombreSuelta, traerPdfs } from '../lib/sueltas';
import { idLabel, lleva, repartir } from '../lib/stock';
import { etik, hayVersionNueva, programados, VERSION } from '../lib/servidor';
import Avisos, { GloboAvisos } from '../components/Avisos';
import EnEspera from '../components/EnEspera';
import Prioridad from '../components/Prioridad';
import Sueltas, { textoContenido } from '../components/Sueltas';

const SIN_DATOS = { prioridades: [], sueltas: [] };
const VACIO = new Set();
const leerCodigos = () => { try { return JSON.parse(localStorage.getItem('tn_aliases')) || {}; } catch { return {}; } };
const dia = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });

export default function Home() {
  const [file, setFile] = useState(null);
  const [arrayBuffer, setArrayBuffer] = useState(null);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [resultado, setResultado] = useState(null);
  const [labels, setLabels] = useState(null);
  const [pdfBlob, setPdfBlob] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [storeId, setStoreId] = useState('');
  const [apiToken, setApiToken] = useState('');
  const [credsSaved, setCredsSaved] = useState(false);
  const [aliases, setAliases] = useState({});
  const [clave, setClave] = useState('');
  const [claveOk, setClaveOk] = useState(false);
  const [prog, setProg] = useState(null);       // resultado de cruzar los rótulos con las entregas programadas
  const [progError, setProgError] = useState('');
  const [datos, setDatos] = useState(SIN_DATOS); // etiquetas sueltas y prioridades, compartidas con el equipo
  const [datosError, setDatosError] = useState('');
  const [avisos, setAvisos] = useState([]);
  const [productos, setProductos] = useState([]);
  const [cruce, setCruce] = useState(null);      // qué pasó con cada etiqueta suelta al cruzarlas con el PDF
  const [stock, setStock] = useState({});           // lo que queda de cada producto; si no figura, sin límite
  const [salieron, setSalieron] = useState(VACIO);  // rótulos cuyo stock ya se descontó
  const [antes, setAntes] = useState(VACIO);        // los que ya habían salido en otro PDF antes de analizar este
  const [avisoFinal, setAvisoFinal] = useState('');
  const [comboOrder, setComboOrder] = useState([]);
  const [dragIdx, setDragIdx] = useState(null);
  const [dragOverIdx, setDragOverIdx] = useState(null);
  const [stripSize, setStripSize] = useState('normal');
  const [stripMode, setStripMode] = useState('pie');
  const [stripPct, setStripPct] = useState(0.95);
  const [vieja, setVieja] = useState(false);     // se publicó otra versión con esta pestaña abierta
  const enUso = useRef(false);
  const previewRef = useRef();
  const inputRef = useRef();

  useEffect(() => {
    const id    = localStorage.getItem('tn_store_id')  || '';
    const token = localStorage.getItem('tn_api_token') || '';
    setStoreId(id);
    setApiToken(token);
    if (id && token) setCredsSaved(true);
    const c = localStorage.getItem('gelica_clave_equipo') || '';
    setClave(c);
    if (c) entrar(c);
    setAliases(leerCodigos());
  }, []);

  // Al volver a la pestaña: si hay versión nueva y no hay nada a medio hacer, se actualiza sola
  useEffect(() => {
    const revisar = async () => {
      if (document.visibilityState !== 'visible' || !(await hayVersionNueva())) return;
      if (enUso.current) setVieja(true); else window.location.reload();
    };
    document.addEventListener('visibilitychange', revisar);
    window.addEventListener('focus', revisar);
    return () => { document.removeEventListener('visibilitychange', revisar); window.removeEventListener('focus', revisar); };
  }, []);
  useEffect(() => { enUso.current = !!(file || resultado || clave && !claveOk); });

  // Los avisos se revisan cada minuto, para que aparezcan aunque ETIK ya esté abierto
  const traerAvisos = (c = clave.trim()) => etik('avisos', c).then(r => setAvisos(r.avisos)).catch(e => console.error(e)); // sin conexión quedan los que había
  useEffect(() => {
    if (!claveOk) return;
    const revisar = () => traerAvisos(), cada = setInterval(revisar, 60000);
    window.addEventListener('focus', revisar);
    return () => { clearInterval(cada); window.removeEventListener('focus', revisar); };
  }, [claveOk, clave]);
  const crearAviso = async (a) => {
    const r = await etik('aviso', clave.trim(), a);
    await Promise.all([traerAvisos(), traerDatos().catch(() => {})]);
    return r;
  };
  const avisoHecho = async (id, deshacer) => { await etik('aviso-hecho', clave.trim(), { id, deshacer }); await traerAvisos(); };

  const entrar = async (c) => {
    if (!(await verProgramados(c))) return;
    traerAvisos(c);
    traerDatos(c).then(r => {
      // Los códigos son del equipo. Los que esta compu ya tenía y el equipo no, se comparten.
      const locales = leerCodigos(), nuevos = Object.fromEntries(Object.entries(locales).filter(([p]) => !(p in r.codigos)));
      guardarCodigos({ ...locales, ...r.codigos });
      if (Object.keys(nuevos).length) return etik('codigos', c, { codigos: nuevos, solo_nuevos: true });
    }).catch(e => console.error(e));
    etik('productos', c)
      .then(r => setProductos([...new Set(r.productos.map(p => mapTiendaNubeName(p.nombre, p.valores)))].sort((a, b) => a.localeCompare(b, 'es'))))
      .catch(e => console.error(e));
  };

  const traerDatos = async (c = clave.trim(), opciones) => {
    try {
      const r = await etik('datos', c, { ...opciones, version: VERSION });
      setDatos(r);
      setDatosError('');
      return r;
    } catch (e) {
      setDatosError(e.message);
      throw e;
    }
  };

  const verStock = async (lista) => {
    const r = await etik('stock', clave.trim(), { claves: lista.map(idLabel).filter(Boolean) });
    setStock(r.stock);
    setSalieron(new Set(r.salieron));
    return r;
  };
  const guardandoStock = useRef(null); // generar espera a que termine, para descontar sobre el número nuevo
  const guardarStock = (producto) => {
    guardandoStock.current = etik('stock-guardar', clave.trim(), { producto, cantidad: stock[producto] ?? null }).catch(e => setDatosError('no pude guardar el stock: ' + e.message));
  };

  // Cambió algo que va adentro del PDF: hay que volver a analizar
  const descartarAnalisis = () => { setResultado(null); setLabels(null); setPdfBlob(null); setCruce(null); };

  // avisar: si la etiqueta ya se imprimió, además queda en Avisos
  const marcar = async (numero, poner, avisar = false) => {
    const r = await etik('prioridad', clave.trim(), { numero, quitar: !poner, avisar });
    if (r.avisado) traerAvisos();
    setPdfBlob(null);
    await traerDatos().catch(() => {});
    return r;
  };
  const guardarSuelta = async (s) => { await etik('suelta', clave.trim(), s); descartarAnalisis(); await traerDatos().catch(() => {}); };
  const quitarSuelta = async (id) => { await etik('suelta-quitar', clave.trim(), { id }); descartarAnalisis(); await traerDatos().catch(() => {}); };
  const cambiarSuelta = async (id, cambio) => {
    await etik('suelta-cambiar', clave.trim(), { id, ...cambio });
    if (cambio.reponer) descartarAnalisis(); else setPdfBlob(null);
    await traerDatos().catch(() => {});
  };
  const volverASacar = async (id) => {
    await programados('reponer', clave.trim(), { id }).then(() => { descartarAnalisis(); return verProgramados(clave.trim()); }).catch(e => setProgError(e.message));
  };

  // Estado de las entregas programadas, antes de subir ningún PDF
  const verProgramados = async (c) => {
    setProgError('');
    try {
      const r = await programados('cruzar', c, { ordenes: [] });
      setClaveOk(true);
      setProg({ pospuestos: [], fallaron: [], sumados: [], ids: [], otros: r.otros, pendientesHoy: r.para_hoy, yaSalieron: r.ya_salieron });
      return true;
    } catch (e) {
      setClaveOk(false);
      setProg(null);
      setProgError(e.message);
      return false;
    }
  };

  const guardarClave = () => {
    localStorage.setItem('gelica_clave_equipo', clave.trim());
    entrar(clave.trim());
  };

  const saveCredentials = () => {
    localStorage.setItem('tn_store_id',  storeId.trim());
    localStorage.setItem('tn_api_token', apiToken.trim());
    setCredsSaved(true);
  };

  const guardarCodigos = (codigos) => {
    setAliases(codigos);
    localStorage.setItem('tn_aliases', JSON.stringify(codigos));
  };
  const codigo = (prod) => aliases[prod] ?? codigoPorDefecto(prod);
  const compartirCodigo = (prod) => {
    if (claveOk && aliases[prod] !== undefined) etik('codigos', clave.trim(), { codigos: { [prod]: aliases[prod] } }).catch(e => setDatosError('no pude guardar el código: ' + e.message));
  };

  const handleFile = (f) => {
    if (f && f.type === 'application/pdf') {
      setFile(f);
      setResultado(null);
      setLabels(null);
      setPdfBlob(null);
      setComboOrder([]);
      setArrayBuffer(null);
      setCruce(null);
    }
  };

  const handleDrop = useCallback((e) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files[0];
    handleFile(f);
  }, []);

  // Fase 1: Analizar PDF
  const analizar = async (soloGuardados = false, incluir = false) => {
    if (!file && !soloGuardados) return;
    setLoading(true);
    if (await hayVersionNueva()) { setVieja(true); setLoading(false); window.scrollTo(0, 0); return; }
    setResultado(null);
    setLabels(null);
    setPdfBlob(null);
    setCruce(null);
    setAvisoFinal('');
    try {
      let buf = soloGuardados ? null : await file.arrayBuffer(), guardadas = [];
      if (clave) {
        try {
          const r = await aplicarProgramados(buf, clave.trim());
          setProg(r);
          setProgError('');
          buf = r.buffer; // null si no queda ningún rótulo para hoy
        } catch (e) {
          // Sin respuesta no se pospone nada: se sigue con el PDF completo y se avisa bien visible
          console.error(e);
          setProg(null);
          setProgError(e.message);
        }
        guardadas = await traerDatos().then(r => r.sueltas, () => []); // si falla, queda avisado en pantalla (datosError)
      }
      const { formato, paginas } = buf ? await leerPDF(buf) : { formato: 'Solo guardadas', paginas: [] };
      const r = cruzarSueltas(paginas, guardadas, incluir);
      setCruce(r);
      setArrayBuffer(buf);
      if (!r.labels.length) return;
      // Con la clave del equipo, los productos los busca el servidor. Si no, con las credenciales de este navegador.
      const credentials = { clave: claveOk ? clave.trim() : '', storeId: storeId.trim(), token: apiToken.trim() };
      const completas = await completarContenidos(r.labels, credentials);
      setStock({});
      setSalieron(VACIO);
      setAntes(VACIO);
      if (claveOk) await verStock(completas).then(x => setAntes(new Set(x.salieron)), e => setDatosError(e.message));
      const resumen = resumir(completas, formato);
      setLabels(completas);
      setResultado(resumen);
      // Inicializar orden de combos con el orden por defecto (por cantidad desc)
      setComboOrder(resumen.combinaciones.map(c => c.desc));
    } catch (e) {
      alert('Error analizando el PDF: ' + e.message);
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  // Fase 2: Generar PDF final
  const generar = async () => {
    if (!labels) return;
    setGenerating(true);
    setPdfBlob(null);
    setAvisoFinal('');
    try {
      const c = clave.trim();
      await guardandoStock.current;
      // Lo que no tiene stock se guarda antes de armar el PDF: si algo falla no se genera nada, así no se pierde ninguna
      let ids = {};
      try {
        ids = await guardarEnEspera(arrayBuffer, espera.filter(l => l.page && !l.suelta), c);
      } catch (e) {
        ids = e.ids || {};
        throw new Error(`no pude guardar todas las que quedan en espera (${e.message}). No se generó nada: probá de nuevo.`);
      } finally {
        if (Object.keys(ids).length) setLabels(labels.map(l => (l.page in ids && !l.suelta ? { ...l, suelta: ids[l.page], enPdf: true, referencia: nombreLabel(l) } : l)));
      }

      const aparte = [...new Set(salen.filter(l => !l.page).map(l => l.suelta))];
      const pdfs = aparte.length ? await traerPdfs(aparte, c) : {};
      const listas = salen.filter(l => l.page || pdfs[l.suelta]), sinPdf = salen.filter(l => !l.page && !pdfs[l.suelta]);
      if (listas.length) {
        const pdfBytes = await generatePDF(arrayBuffer, listas, comboOrder, aliases, stripSize, stripMode === 'pie' ? null : stripPct, pdfs);
        setPdfBlob(new Blob([pdfBytes], { type: 'application/pdf' }));
      }
      setAvisoFinal([
        espera.length > 0 && `${espera.length === 1 ? 'Quedó 1 etiqueta' : `Quedaron ${espera.length} etiquetas`} en espera por falta de stock. Salen solas cuando cargues stock.`,
        sinPdf.length > 0 && `No encontré el PDF de: ${sinPdf.map(nombreLabel).join(', ')}. Borralas y volvé a cargarlas.`,
      ].filter(Boolean).join(' '));

      if (prog?.ids?.length) await programados('listo', c, { ids: prog.ids }).catch(e => setProgError('no pude marcar como impresos los de hoy: ' + e.message));
      if (claveOk) {
        // Si a una suelta de varias páginas le quedó alguna en espera, sigue pendiente
        const deSueltas = (enPdf) => [...new Set(listas.filter(l => l.suelta && !!l.page === enPdf && !espera.some(x => x.suelta === l.suelta)).map(l => l.suelta))];
        const agregadas = deSueltas(false);
        await etik('listo', c, {
          sueltas: agregadas,
          en_pdf: deSueltas(true).filter(id => !agregadas.includes(id)),
          ordenes: listas.map(l => Number(l.orden)).filter(n => conPrioridad.has(n)),
          salidas: listas.filter(l => l.combo && idLabel(l)).map(l => ({ clave: idLabel(l), contenido: lleva(l.combo), orden: l.orden })),
        }).then(() => Promise.all([traerDatos(), verStock(labels)])).catch(e => setDatosError('no pude marcar como impresas ni descontar el stock: ' + e.message));
      }
    } catch (e) {
      alert('Error generando el PDF: ' + e.message);
      console.error(e);
    } finally {
      setGenerating(false);
    }
  };

  const descargar = () => {
    if (!pdfBlob) return;
    const url = URL.createObjectURL(pdfBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'etiquetas_con_productos.pdf';
    a.click();
    URL.revokeObjectURL(url);
  };

  const moveCombo = (index, direction) => {
    const newOrder = [...comboOrder];
    let target = index + direction;
    while (newOrder[target] && !cuantas(newOrder[target])) target += direction; // las que no salen no se ven
    if (target < 0 || target >= newOrder.length) return;
    [newOrder[index], newOrder[target]] = [newOrder[target], newOrder[index]];
    setComboOrder(newOrder);
    setPdfBlob(null);
  };

  const handleDragStart = (idx) => {
    setDragIdx(idx);
  };

  const handleDragOver = (e, idx) => {
    e.preventDefault();
    if (dragOverIdx !== idx) setDragOverIdx(idx);
  };

  const handleDragEnd = () => {
    if (dragIdx !== null && dragOverIdx !== null && dragIdx !== dragOverIdx) {
      const newOrder = [...comboOrder];
      const [moved] = newOrder.splice(dragIdx, 1);
      newOrder.splice(dragOverIdx, 0, moved);
      setComboOrder(newOrder);
      setPdfBlob(null);
    }
    setDragIdx(null);
    setDragOverIdx(null);
  };

  const tagClass = (prod) => {
    if (prod.includes('Gorro')) return styles.tagGorro;
    if (prod.includes('Rodillera')) return styles.tagRod;
    if (prod.includes('Tobillera')) return styles.tagTob;
    if (prod.includes('Codera')) return styles.tagCod;
    return styles.tagOther;
  };

  // Parsea "2x Rodillera M + Tobillera" → [{ label: '2x Rodillera M', prod: 'Rodillera M' }, { label: 'Tobillera', prod: 'Tobillera' }]
  const parseComboDesc = (desc) => {
    return desc.split(' + ').map(part => {
      const m = part.match(/^(\d+x\s+)?(.+)$/);
      return { label: part, prod: m ? m[2].trim() : part };
    });
  };

  const conPrioridad = new Set(datos.prioridades.map(p => Number(p.order_number)));
  const sueltasConPrioridad = new Set(datos.sueltas.filter(s => s.prioridad).map(s => s.id));
  const esPrioridad = (l) => sueltasConPrioridad.has(l.suelta) || (!!l.orden && conPrioridad.has(Number(l.orden)));
  const nombreLabel = (l) => (l.suelta ? (l.referencia || 'Etiqueta suelta') : l.orden ? `#${l.orden}` : nombreSuelta({ claves: [l.claves] }).replace('Etiqueta suelta', 'Sin número'));
  const { salen, espera, productos: uso } = repartir((labels || []).map(l => ({ ...l, prioridad: esPrioridad(l) })), stock, salieron);
  const primeras = salen.filter(l => l.prioridad);
  const cuantas = (desc) => salen.filter(l => !l.prioridad && comboKey(l.combo) === desc).length;
  const sinIdentificar = salen.filter(l => !l.combo);
  const yaImpresas = (labels || []).filter(l => !l.suelta && antes.has(idLabel(l)));
  const cancelados = [...new Set((labels || []).filter(l => l.cancelado).map(nombreLabel))];
  // Una suelta agregada de un pedido que ya tiene otra etiqueta en el PDF, con otro código: son dos envíos
  const repetidas = (labels || []).filter(l => l.suelta && !l.enPdf && l.orden && labels.some(o => !o.suelta && o.orden === l.orden));

  const sinHacer = avisos.filter(a => !a.hecho_en).length;

  // Productos únicos encontrados en el análisis
  const productosEncontrados = resultado ? Object.keys(resultado.por_producto) : [];
  const cortos = [...new Set(productosEncontrados.map(nombreCorto))];

  return (
    <>
      <Head>
        <title>{`${sinHacer ? `(${sinHacer}) ` : ''}Gélica — Etiquetas`}</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </Head>

      <div style={styles.page}>
        <div style={styles.header}>
          <span style={styles.logo}>gélica</span>
          <span style={styles.subtitle}>procesador de etiquetas</span>
          {claveOk && <GloboAvisos cantidad={sinHacer} />}
        </div>

        <div style={styles.container}>
          {vieja && (
            <div style={{ ...styles.warn, display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', alignItems: 'center' }} role="alert">
              <span style={{ flex: '1 1 240px' }}><b>Hay una versión nueva de ETIK.</b> Actualizá antes de generar y volvé a subir el PDF.</span>
              <button style={styles.btnSave} onClick={() => window.location.reload()}>Actualizar</button>
            </div>
          )}

          {/* Clave del equipo */}
          {!claveOk && (
            <div style={styles.card}>
              <h2 style={styles.cardTitle}>Clave del equipo</h2>
              <p style={styles.helpText}>La misma de la app Llegadas. Con la clave alcanza para usar ETIK en cualquier compu: busca los productos y trae las etiquetas sueltas, las prioridades y las de otros días.</p>
              <div style={{ display: 'flex', gap: 8 }}>
                <input style={styles.input} type="password" placeholder="Clave del equipo" aria-label="Clave del equipo" value={clave} onChange={e => setClave(e.target.value)} />
                <button style={styles.btnSave} onClick={guardarClave} disabled={!clave.trim()}>Entrar</button>
              </div>
            </div>
          )}

          {/* Credenciales TiendaNube: solo si no hay clave del equipo */}
          {!claveOk && <div style={styles.card}>
            <h2 style={styles.cardTitle}>Credenciales TiendaNube</h2>
            <p style={styles.helpText}>Solo si no usás la clave del equipo: sirven para buscar los productos de cada orden. Se guardan en tu navegador.</p>
            <div style={styles.credsGrid}>
              <div>
                <p style={styles.optLabel}>ID de Tienda</p>
                <input
                  style={styles.input}
                  type="text"
                  placeholder="Ej: 123456"
                  value={storeId}
                  onChange={e => { setStoreId(e.target.value); setCredsSaved(false); }}
                />
              </div>
              <div>
                <p style={styles.optLabel}>API Token</p>
                <input
                  style={styles.input}
                  type="password"
                  placeholder="Token de acceso"
                  value={apiToken}
                  onChange={e => { setApiToken(e.target.value); setCredsSaved(false); }}
                />
              </div>
            </div>
            <div style={styles.credsFooter}>
              <button
                style={{ ...styles.btnSave, ...(credsSaved ? styles.btnSaved : {}) }}
                onClick={saveCredentials}
                disabled={!storeId || !apiToken}
              >
                {credsSaved ? '✓ Guardado' : 'Guardar'}
              </button>
              {credsSaved && <span style={styles.credsBadge}>Conectado a tienda #{storeId}</span>}
            </div>
          </div>}

          {datosError && (
            <div style={styles.warn} role="alert">
              No pude consultar las etiquetas guardadas, las prioridades o el stock ({datosError}). <b>Revisalo antes de imprimir:</b> puede faltar alguna en el PDF o salir sin stock.
            </div>
          )}

          {claveOk && <Avisos avisos={avisos} crear={crearAviso} hecho={avisoHecho} styles={styles} />}
          {claveOk && <Prioridad prioridades={datos.prioridades} marcar={(n, poner) => marcar(n, poner, true)} avisar={crearAviso} styles={styles} />}
          {claveOk && <EnEspera etiquetas={datos.sueltas.filter(x => x.espera && !x.impresa_en)} quitar={quitarSuelta} styles={styles} />}
          {claveOk && <Sueltas sueltas={datos.sueltas.filter(x => !x.espera)} productos={productos} codigo={codigo} guardar={guardarSuelta} cambiar={cambiarSuelta} quitar={quitarSuelta} styles={styles} />}

          {/* Entregas programadas */}
          {(claveOk || progError) && <div style={styles.card}>
            <h2 style={styles.cardTitle}>Etiquetas para otros días{prog ? `: ${prog.otros.length}` : ''}</h2>
            {progError && (
              <div style={{ ...styles.warn, marginTop: 12, marginBottom: 0 }} role="alert">
                No pude consultar las entregas programadas ({progError}). <b>No se pospuso ningún rótulo:</b> revisá los programados antes de imprimir.
              </div>
            )}
            {prog && (
              <>
                {[
                  ['Pospuestos recién, no salen en este PDF', prog.pospuestos, p => dia(p.fecha)],
                  ['Guardados que salen hoy en este PDF', prog.sumados, () => 'es para hoy'],
                  ['Guardados para hoy', prog.pendientesHoy?.filter(p => p.guardada), () => 'se suma al generar'],
                ].map(([titulo, lista, detalle]) => lista?.length > 0 && (
                  <div key={titulo} style={{ marginBottom: 12 }}>
                    <p style={styles.sectionTitle}>{titulo} ({lista.length})</p>
                    {lista.map(p => <div key={p.id} style={styles.listItem}><span><b>#{p.order_number}</b> {p.cliente_nombre}</span><span>{detalle(p)}</span></div>)}
                  </div>
                ))}
                {prog.yaSalieron?.length > 0 && (
                  <div style={{ marginBottom: 12 }}>
                    <p style={styles.sectionTitle}>Ya salieron hoy ({prog.yaSalieron.length})</p>
                    {prog.yaSalieron.map(p => <div key={p.id} style={styles.listItem}><span><b>#{p.order_number}</b> {p.cliente_nombre}</span><button style={styles.btnTexto} onClick={() => volverASacar(p.id)}>Volver a sacar</button></div>)}
                  </div>
                )}
                {[...(prog.sinRotulo || []), ...(prog.pendientesHoy?.filter(p => !p.guardada) || [])].map(p => (
                  <div key={p.id} style={styles.warn}>El <b>#{p.order_number}</b> ({p.cliente_nombre}) estaba programado para el {dia(p.fecha)} y su rótulo no está guardado. Descargalo de Cabify y subilo.</div>
                ))}
                {prog.fallaron.map(p => (
                  <div key={p.id} style={styles.warn}>No pude guardar el rótulo del <b>#{p.order_number}</b>, así que quedó en este PDF. Es para el {dia(p.fecha)}: apartalo a mano.</div>
                ))}
                {prog.otros.length > 0 ? (
                  <details>
                    <summary style={{ cursor: 'pointer', fontSize: 13 }}>Ver las de otros días</summary>
                    {prog.otros.map(p => (
                      <div key={p.id} style={styles.listItem}>
                        <span><b>#{p.order_number}</b> {p.cliente_nombre}{p.nota ? ` (${p.nota})` : ''}</span>
                        <span>{dia(p.fecha)}{p.guardada ? '' : ', rótulo sin guardar'}</span>
                      </div>
                    ))}
                  </details>
                ) : <p style={{ ...styles.helpText, marginBottom: 0 }}>No hay entregas programadas para otros días.</p>}
              </>
            )}
          </div>}

          {/* Paso 1: Subir PDF */}
          <div style={styles.card}>
            <h2 style={styles.cardTitle}>1. Subí el PDF de etiquetas</h2>
            <div
              style={{ ...styles.dropZone, ...(dragging ? styles.dropZoneActive : {}), ...(file ? styles.dropZoneDone : {}) }}
              onClick={() => inputRef.current.click()}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
            >
              <input ref={inputRef} type="file" accept=".pdf" style={{ display: 'none' }} onChange={e => handleFile(e.target.files[0])} />
              <div style={styles.dropIcon}>{file ? '✓' : '📄'}</div>
              {file ? (
                <>
                  <p style={styles.dropTitle}>{file.name}</p>
                  <p style={styles.dropSub}>Click para cambiar</p>
                </>
              ) : (
                <>
                  <p style={styles.dropTitle}>Arrastrá o hacé click</p>
                  <p style={styles.dropSub}>Cabify, E-Pick, Correo Argentino, Andreani, etc.</p>
                </>
              )}
            </div>

            {!file && !resultado && claveOk && (datos.sueltas.some(s => !s.impresa_en) || prog?.pendientesHoy?.some(p => p.guardada)) && (
              <button style={{ ...styles.btnTexto, marginTop: 14 }} onClick={() => analizar(true)} disabled={loading}>
                {loading ? 'Preparando...' : 'Seguir sin PDF, solo con las etiquetas ya cargadas'}
              </button>
            )}

            {file && !resultado && (
              <button
                style={{ ...styles.btnPrimary, marginTop: 16, ...(!file || loading ? styles.btnDisabled : {}) }}
                onClick={() => analizar()}
                disabled={!file || loading}
              >
                {loading ? 'Analizando...' : 'Analizar PDF'}
              </button>
            )}

            {loading && (
              <div style={styles.loadingBar}>
                <div style={styles.loadingInner} />
              </div>
            )}
          </div>

          {cruce?.yaSalieron.length > 0 && (
            <div style={{ ...styles.warn, display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', alignItems: 'center' }} role="alert">
              <span style={{ flex: '1 1 240px' }}>
                {cruce.yaSalieron.length === 1 ? 'Esta ya había salido en un PDF anterior. La saqué de este para que no vaya dos veces: ' : `Estas ${cruce.yaSalieron.length} ya habían salido en un PDF anterior. Las saqué de este para que no vayan dos veces: `}
                {cruce.yaSalieron.slice(0, 10).map((x, i) => <span key={x.id}>{i > 0 && ', '}<b>{nombreSuelta(x)}</b> ({textoContenido(x.contenido)})</span>)}{cruce.yaSalieron.length > 10 && ' y otras'}.
              </span>
              <button style={styles.btnTexto} disabled={loading} onClick={() => analizar(!file, true)}>{cruce.yaSalieron.length === 1 ? 'Incluirla igual' : 'Incluirlas igual'}</button>
            </div>
          )}

          {/* Paso 2: Resumen + Configuración */}
          {resultado && (
            <div style={styles.card}>
              <h2 style={styles.cardTitle}>2. Revisá el contenido</h2>

              <div style={styles.formatBadge}>
                {resultado.formato} · {salen.length === 1 ? 'sale 1 etiqueta' : `salen ${salen.length} etiquetas`}{espera.length > 0 && ` · ${espera.length} en espera por stock`}
              </div>

              {yaImpresas.length > 0 && (
                <div style={{ ...styles.warn, display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ flex: '1 1 240px' }}><b>{yaImpresas.length === 1 ? 'Una de estas ya salió' : `${yaImpresas.length} de estas ya salieron`} en un PDF anterior.</b> Van a salir otra vez, sin descontar stock de nuevo.</span>
                  <button style={styles.btnTexto} onClick={() => { setLabels(labels.filter(l => l.suelta || !antes.has(idLabel(l)))); setPdfBlob(null); }}>Sacarlas de este PDF</button>
                </div>
              )}

              {cancelados.length > 0 && (
                <div style={styles.warn} role="alert"><b>Cancelados en Tiendanube:</b> {cancelados.join(', ')}. No los despaches sin revisar.</div>
              )}

              {sinIdentificar.length > 0 && (
                <div style={styles.warn}>
                  {sinIdentificar.length} etiqueta(s) no se pudieron identificar (orden no encontrada o credenciales no configuradas). Salen igual, porque no sé qué producto llevan.
                </div>
              )}

              {repetidas.map(l => (
                <div key={l.page} style={styles.warn}>El <b>#{l.orden}</b> tiene dos etiquetas con códigos distintos: la del PDF y la que cargaste suelta. Van a salir las dos.</div>
              ))}

              {cruce && [
                ['Ya estaban en el PDF: quedaron en su lugar, con su producto', cruce.enPdf],
                ['No estaban en el PDF: las agregué', cruce.agregadas],
              ].map(([titulo, lista]) => lista.length > 0 && (
                <div key={titulo} style={{ marginBottom: 14 }}>
                  <p style={styles.sectionTitle}>{titulo} ({lista.length})</p>
                  {lista.map(x => <div key={x.id} style={styles.listItem}><b>{nombreSuelta(x)}</b><span>{textoContenido(x.contenido)}</span></div>)}
                </div>
              ))}

              {claveOk && (
                <details style={{ marginBottom: 20 }}>
                  <summary style={{ cursor: 'pointer', fontSize: 13 }}>Ver los pedidos y marcar PRIORIDAD</summary>
                  {[...salen, ...espera].sort((a, b) => b.prioridad - a.prioridad).map(l => {
                    const si = l.prioridad;
                    return (
                      <div key={l.page || `${l.suelta}-${l.n}`} style={{ ...styles.listItem, gap: 10 }}>
                        <span>{si && <span style={styles.prioridad}>PRIORIDAD</span>} <b>{nombreLabel(l)}</b> <span style={{ color: '#777' }}>{l.combo ? textoContenido(l.combo) : 'no identificado'}</span>{l.faltan && <span style={{ color: '#a35a00' }}> · en espera, falta {l.faltan.join(' y ')}</span>}</span>
                        {(l.orden || l.suelta) && (
                          <button style={{ ...styles.btnTexto, flexShrink: 0 }} aria-label={`${si ? 'Sacar' : 'Dar'} prioridad: ${nombreLabel(l)}`}
                            onClick={() => (l.suelta && (!l.orden || !conPrioridad.has(Number(l.orden))) ? cambiarSuelta(l.suelta, { prioridad: !si }) : marcar(l.orden, !si)).catch(e => alert(e.message))}>
                            {si ? 'Sacar prioridad' : 'Dar prioridad'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </details>
              )}

              <div style={styles.twoCol}>
                <div>
                  <p style={styles.sectionTitle}>{claveOk ? 'Stock' : 'Unidades por producto'}</p>
                  {claveOk && <p style={{ fontSize: 11, color: '#999', marginBottom: 8 }}>Poné cuánto hay de cada uno. Vacío: sin límite. Al generar se descuenta solo.</p>}
                  {cortos.map(prod => {
                    const { pide = 0, sale = 0 } = uso[prod] || {}, corto = prod in stock && stock[prod] < pide;
                    return (
                      <div key={prod} style={{ ...styles.listItem, gap: 8 }}>
                        <span style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                          <span style={{ ...styles.tag, ...tagClass(prod) }}>{prod}</span>
                          <span style={{ fontSize: 12, color: corto ? '#a35a00' : '#777' }}>piden {pide}{sale < pide ? `, salen ${sale}` : ''}</span>
                        </span>
                        {claveOk && (
                          <input style={{ ...styles.aliasInput, ...(corto ? { borderColor: '#f0c060', background: '#fff8e6' } : {}) }} type="text" inputMode="numeric" placeholder="sin límite" aria-label={`Stock de ${prod}`} value={stock[prod] ?? ''}
                            onChange={e => {
                              const n = e.target.value.replace(/\D/g, '').slice(0, 6), { [prod]: _, ...resto } = stock;
                              setStock(n === '' ? resto : { ...resto, [prod]: Number(n) });
                              setPdfBlob(null);
                            }}
                            onBlur={() => guardarStock(prod)} />
                        )}
                      </div>
                    );
                  })}
                </div>
                <div>
                  <p style={styles.sectionTitle}>Código en la etiqueta</p>
                  <p style={{ fontSize: 11, color: '#999', marginBottom: 8 }}>Dejá vacío para ocultar</p>
                  {productosEncontrados.map(prod => (
                    <div key={prod} style={{ ...styles.listItem, gap: 8 }}>
                      <span style={{ ...styles.tag, ...tagClass(prod), fontSize: 11 }}>{prod}</span>
                      <input
                        style={styles.aliasInput}
                        type="text"
                        aria-label={`Código de ${nombreCorto(prod)}`}
                        value={codigo(prod)}
                        onChange={e => { guardarCodigos({ ...aliases, [prod]: e.target.value }); setPdfBlob(null); }}
                        onBlur={() => compartirCodigo(prod)}
                      />
                      {aliases[prod] === '' && <span style={styles.aliasHidden}>oculto</span>}
                    </div>
                  ))}
                </div>
              </div>

              {espera.length > 0 && (
                <details style={{ marginTop: 18 }}>
                  <summary style={{ cursor: 'pointer', fontSize: 13, color: '#a35a00' }}><b>Quedan en espera: {espera.length}</b></summary>
                  {espera.map(l => (
                    <div key={l.page || `${l.suelta}-${l.n}`} style={{ ...styles.listItem, gap: 10 }}><span><b>{nombreLabel(l)}</b> <span style={{ color: '#777' }}>{textoContenido(l.combo)}</span></span><span style={{ color: '#a35a00' }}>falta {l.faltan.join(' y ')}</span></div>
                  ))}
                </details>
              )}
            </div>
          )}

          {/* Paso 3: Ordenar combinaciones */}
          {resultado && salen.length > 0 && (
            <div style={styles.card}>
              <h2 style={styles.cardTitle}>3. Ordená las agrupaciones</h2>
              <p style={styles.helpText}>Arrastrá las filas o usá las flechas para reordenar. Así se agrupan en el PDF final. En cada grupo salen primero los pedidos más viejos.</p>

              <div style={styles.sortList}>
                {primeras.length > 0 && (
                  <div style={{ ...styles.sortRow, cursor: 'default', background: '#fdf0f0' }}>
                    <span style={styles.prioridad}>PRIORIDAD</span>
                    <span style={{ flex: 1, fontSize: 13 }}>{primeras.map(nombreLabel).join(', ')}</span>
                    <span style={styles.badge}>x{primeras.length} primero</span>
                  </div>
                )}
                {comboOrder.map((desc, i) => {
                  const count = cuantas(desc);
                  if (!count) return null;
                  const parts = parseComboDesc(desc);
                  const isDragging = dragIdx === i;
                  const isOver = dragOverIdx === i && dragIdx !== i;
                  return (
                    <div
                      key={desc}
                      draggable
                      onDragStart={() => handleDragStart(i)}
                      onDragOver={(e) => handleDragOver(e, i)}
                      onDragEnd={handleDragEnd}
                      style={{
                        ...styles.sortRow,
                        ...(isDragging ? styles.sortRowDragging : {}),
                        ...(isOver ? styles.sortRowOver : {}),
                      }}
                    >
                      <span style={styles.dragHandle}>⠿</span>
                      <span style={styles.sortNum}>{i + 1}</span>
                      <div style={styles.comboTags}>
                        {parts.map((p, j) => (
                          <span key={j} style={{ ...styles.comboTag, ...tagClass(p.prod) }}>{p.label}</span>
                        ))}
                      </div>
                      <span style={styles.badge}>x{count}</span>
                      <button style={styles.sortBtn} onClick={() => moveCombo(i, -1)} disabled={i === 0}>&#9650;</button>
                      <button style={styles.sortBtn} onClick={() => moveCombo(i, 1)} disabled={i === comboOrder.length - 1}>&#9660;</button>
                    </div>
                  );
                })}
                {sinIdentificar.some(l => !l.prioridad) && (
                  <div style={styles.sortRow}>
                    <span style={{ width: 20 }} />
                    <span style={styles.sortNum}>-</span>
                    <div style={{ ...styles.comboTags, flex: 1 }}>
                      <span style={{ fontSize: 13, color: '#999', fontStyle: 'italic' }}>No identificados</span>
                    </div>
                    <span style={styles.badge}>x{sinIdentificar.filter(l => !l.prioridad).length}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Paso 4: Posición y generar */}
          {resultado && (
            <div style={styles.card}>
              <h2 style={styles.cardTitle}>4. Posición y generar</h2>

              <div style={{ marginBottom: 18 }}>
                <p style={styles.optLabel}>Ubicación de la tira</p>
                <div style={styles.sizeSelector}>
                  <button
                    style={{ ...styles.sizeBtn, ...(stripMode === 'pie' ? styles.sizeBtnActive : {}) }}
                    onClick={() => { setStripMode('pie'); setPdfBlob(null); }}
                  >
                    Pie (no tapa nada)
                  </button>
                  <button
                    style={{ ...styles.sizeBtn, ...(stripMode === 'manual' ? styles.sizeBtnActive : {}) }}
                    onClick={() => { setStripMode('manual'); setPdfBlob(null); }}
                  >
                    Manual
                  </button>
                </div>
              </div>

              <div style={{ marginBottom: 18 }}>
                <p style={styles.optLabel}>Tamaño de la tira</p>
                <div style={styles.sizeSelector}>
                  {[
                    { key: 'chica', label: 'Chica' },
                    { key: 'normal', label: 'Normal' },
                    { key: 'grande', label: 'Grande' },
                  ].map(opt => (
                    <button
                      key={opt.key}
                      style={{
                        ...styles.sizeBtn,
                        ...(stripSize === opt.key ? styles.sizeBtnActive : {}),
                      }}
                      onClick={() => { setStripSize(opt.key); setPdfBlob(null); }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Preview */}
              <div style={{ marginBottom: 20 }}>
                <p style={styles.optLabel}>
                  {stripMode === 'manual' ? 'Arrastrá la tira para moverla' : 'Vista previa — la tira va al pie'}
                </p>
                <div
                  ref={previewRef}
                  style={{ ...styles.preview, cursor: stripMode === 'manual' ? 'ns-resize' : 'default' }}
                  onMouseMove={(e) => {
                    if (stripMode !== 'manual' || e.buttons !== 1) return;
                    const rect = previewRef.current.getBoundingClientRect();
                    const stripH = 32;
                    const y = e.clientY - rect.top;
                    const pct = Math.max(0, Math.min(1, (y) / (rect.height - stripH)));
                    setStripPct(pct);
                    setPdfBlob(null);
                  }}
                  onTouchMove={(e) => {
                    if (stripMode !== 'manual') return;
                    const rect = previewRef.current.getBoundingClientRect();
                    const stripH = 32;
                    const y = e.touches[0].clientY - rect.top;
                    const pct = Math.max(0, Math.min(1, (y) / (rect.height - stripH)));
                    setStripPct(pct);
                    setPdfBlob(null);
                  }}
                >
                  <div style={styles.previewLabel}>
                    <div style={styles.mockHeader}>
                      <div style={styles.mockLine} />
                      <div style={{ ...styles.mockLine, width: '40%' }} />
                    </div>
                    <div style={styles.mockBarcode} />
                    <div style={styles.mockOrderRow}>
                      <span style={styles.mockOrderLabel}>Orden</span>
                      <span style={styles.mockOrderNum}>#999999</span>
                    </div>
                    <div style={styles.mockAddress}>
                      <div style={{ ...styles.mockLine, width: '75%' }} />
                      <div style={{ ...styles.mockLine, width: '55%' }} />
                      <div style={{ ...styles.mockLine, width: '65%' }} />
                    </div>
                    {stripMode === 'pie' && (
                      <div style={styles.previewFooter}>
                        <div style={styles.previewStripFooter}>
                          <div style={styles.previewStripTags}>
                            {productosEncontrados.slice(0, 2).map(prod => {
                              const display = codigo(prod);
                              if (!display) return null;
                              return <span key={prod} style={{ ...styles.previewTag, ...tagClass(prod) }}>{display}</span>;
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                    {stripMode === 'manual' && (
                      <div
                        style={{
                          ...styles.previewStrip,
                          top: `calc(${stripPct * 100}% - ${stripPct * 32}px)`,
                        }}
                      >
                        <div style={styles.previewStripTags}>
                          {productosEncontrados.slice(0, 2).map(prod => {
                            const display = codigo(prod);
                            if (!display) return null;
                            return <span key={prod} style={{ ...styles.previewTag, ...tagClass(prod) }}>{display}</span>;
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                  {stripMode === 'manual' && <p style={styles.previewHint}>Click y arrastrá hacia arriba o abajo</p>}
                </div>
              </div>

              <button
                style={{ ...styles.btnGenerar, ...(generating ? styles.btnDisabled : {}) }}
                onClick={generar}
                disabled={generating}
              >
                {generating ? 'Generando...' : salen.length ? 'Generar PDF' : 'Guardar todas en espera'}
              </button>

              {generating && (
                <div style={styles.loadingBar}>
                  <div style={styles.loadingInner} />
                </div>
              )}

              {avisoFinal && <div style={{ ...styles.warn, margin: '12px 0 0' }} role="status">{avisoFinal}</div>}

              {pdfBlob && (
                <button style={styles.btnDownload} onClick={descargar}>
                  Descargar PDF con productos
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

const styles = {
  page: { minHeight: '100vh', background: '#f5f4f0', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' },
  header: { position: 'sticky', top: 0, zIndex: 10, background: '#fff', borderBottom: '1px solid #e5e5e5', padding: '10px 32px', minHeight: 62, display: 'flex', alignItems: 'center', gap: 12 },
  logo: { fontSize: 20, fontWeight: 700, letterSpacing: '-0.5px', color: '#1a1a1a' },
  subtitle: { fontSize: 13, color: '#999' },
  container: { maxWidth: 820, margin: '40px auto', padding: '0 20px' },
  card: { background: '#fff', border: '1px solid #e5e5e5', borderRadius: 12, padding: 28, marginBottom: 20 },
  cardTitle: { fontSize: 15, fontWeight: 600, marginBottom: 16, color: '#333' },
  helpText: { fontSize: 12, color: '#888', marginBottom: 14, marginTop: -8 },
  credsGrid: { display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 12 },
  input: { width: '100%', border: '1px solid #e0e0e0', borderRadius: 6, padding: '8px 10px', fontSize: 13, fontFamily: 'inherit', boxSizing: 'border-box', outline: 'none' },
  credsFooter: { display: 'flex', alignItems: 'center', gap: 12, marginTop: 14 },
  btnSave: { background: '#1a1a1a', color: '#fff', border: 'none', padding: '8px 20px', borderRadius: 6, fontSize: 13, cursor: 'pointer' },
  btnSaved: { background: '#22a066' },
  credsBadge: { fontSize: 12, color: '#22a066', fontWeight: 500 },
  dropZone: { border: '2px dashed #d0d0d0', borderRadius: 10, padding: '36px 20px', textAlign: 'center', cursor: 'pointer', transition: 'all 0.2s', background: '#fafafa' },
  dropZoneActive: { borderColor: '#6060dd', background: '#f0f0ff' },
  dropZoneDone: { borderColor: '#22a066', background: '#f0faf5' },
  dropIcon: { fontSize: 32, marginBottom: 8 },
  dropTitle: { fontSize: 15, fontWeight: 500, color: '#1a1a1a', margin: 0 },
  dropSub: { fontSize: 13, color: '#999', margin: '4px 0 0' },
  optLabel: { fontSize: 12, color: '#888', marginBottom: 6 },
  btnPrimary: { background: '#1a1a1a', color: '#fff', border: 'none', padding: '11px 28px', borderRadius: 8, fontSize: 14, fontWeight: 500, cursor: 'pointer' },
  btnDisabled: { opacity: 0.4, cursor: 'not-allowed' },
  btnTexto: { background: '#f5f5f5', color: '#333', border: '1px solid #e0e0e0', padding: '6px 12px', borderRadius: 6, fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' },
  prioridad: { display: 'inline-block', background: '#b30d0d', color: '#fff', borderRadius: 4, padding: '2px 7px', fontSize: 10, fontWeight: 700, letterSpacing: '0.04em' },
  loadingBar: { height: 3, background: '#f0f0f0', borderRadius: 2, marginTop: 16, overflow: 'hidden' },
  loadingInner: { height: '100%', background: '#1a1a1a', borderRadius: 2, animation: 'loading 1.5s ease-in-out infinite', width: '40%' },
  formatBadge: { background: '#f5f5f5', borderRadius: 8, padding: '8px 14px', fontSize: 13, color: '#555', marginBottom: 20, display: 'inline-block' },
  twoCol: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 24 },
  sectionTitle: { fontSize: 11, fontWeight: 600, color: '#999', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 },
  listItem: { fontSize: 13, display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid #f5f5f5' },
  badge: { background: '#f0f0f0', borderRadius: 20, padding: '2px 10px', fontSize: 12, fontWeight: 500, color: '#555', whiteSpace: 'nowrap' },
  comboDesc: { fontSize: 13, color: '#333' },
  comboDesc2: { fontSize: 13, color: '#333', flex: 1 },
  tag: { display: 'inline-block', padding: '2px 10px', borderRadius: 4, fontSize: 12, fontWeight: 500 },
  tagGorro: { background: '#eeedfe', color: '#3c3489' },
  tagRod: { background: '#e1f5ee', color: '#085041' },
  tagTob: { background: '#faeeda', color: '#633806' },
  tagCod: { background: '#fce8f3', color: '#7a1040' },
  tagOther: { background: '#f0f0f0', color: '#555' },
  warn: { background: '#fff8e6', border: '1px solid #f0c060', borderRadius: 8, padding: '10px 14px', fontSize: 13, color: '#7a5500', marginBottom: 16 },
  btnGenerar: { display: 'block', width: '100%', background: '#1a1a1a', color: '#fff', border: 'none', padding: 14, borderRadius: 8, fontSize: 15, fontWeight: 500, cursor: 'pointer', textAlign: 'center' },
  btnDownload: { display: 'block', width: '100%', background: '#22a066', color: '#fff', border: 'none', padding: 14, borderRadius: 8, fontSize: 15, fontWeight: 500, cursor: 'pointer', textAlign: 'center', marginTop: 12 },
  aliasInput: { width: 80, border: '1px solid #e0e0e0', borderRadius: 6, padding: '4px 8px', fontSize: 12, fontFamily: 'inherit', boxSizing: 'border-box', outline: 'none' },
  aliasHidden: { fontSize: 11, color: '#cc4444', fontStyle: 'italic' },
  sortList: { display: 'flex', flexDirection: 'column', gap: 2 },
  sortRow: { display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 8, border: '1px solid transparent', background: '#fafafa', cursor: 'grab', transition: 'all 0.15s', userSelect: 'none' },
  sortRowDragging: { opacity: 0.4, background: '#f0f0ff' },
  sortRowOver: { borderColor: '#6060dd', background: '#f5f5ff' },
  sortNum: { fontSize: 11, color: '#aaa', fontWeight: 600, width: 18, textAlign: 'center', flexShrink: 0 },
  dragHandle: { fontSize: 14, color: '#bbb', cursor: 'grab', flexShrink: 0, lineHeight: 1 },
  comboTags: { display: 'flex', flexWrap: 'wrap', gap: 4, flex: 1, alignItems: 'center' },
  comboTag: { display: 'inline-block', padding: '3px 10px', borderRadius: 5, fontSize: 12, fontWeight: 600 },
  sortBtn: { background: '#f0f0f0', border: '1px solid #ddd', borderRadius: 4, width: 28, height: 24, cursor: 'pointer', fontSize: 10, color: '#666', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  sizeSelector: { display: 'flex', gap: 6 },
  sizeBtn: { background: '#f5f5f5', border: '1px solid #e0e0e0', borderRadius: 6, padding: '7px 18px', fontSize: 13, cursor: 'pointer', color: '#555', fontFamily: 'inherit' },
  sizeBtnActive: { background: '#1a1a1a', color: '#fff', borderColor: '#1a1a1a' },
  preview: { userSelect: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 },
  previewLabel: { position: 'relative', width: 220, height: 300, background: '#fff', border: '1px solid #d0d0d0', borderRadius: 6, padding: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.08)', overflow: 'hidden' },
  mockHeader: { display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 },
  mockLine: { height: 8, background: '#e8e8e8', borderRadius: 4, width: '60%' },
  mockBarcode: { height: 36, background: 'repeating-linear-gradient(90deg, #333 0px, #333 2px, #fff 2px, #fff 4px)', borderRadius: 3, marginBottom: 12, opacity: 0.3 },
  mockOrderRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  mockOrderLabel: { fontSize: 10, color: '#aaa' },
  mockOrderNum: { fontSize: 14, fontWeight: 700, color: '#333' },
  mockAddress: { display: 'flex', flexDirection: 'column', gap: 5 },
  previewStrip: { position: 'absolute', left: 8, right: 8, height: 32, background: '#f5f5ff', border: '1px solid #c8c8e0', borderRadius: 5, display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '0 8px', pointerEvents: 'none', transition: 'top 0.05s ease-out' },
  previewFooter: { position: 'absolute', left: 0, right: 0, bottom: 0, background: '#f8f8fc', borderTop: '1px solid #e0e0e8', padding: 6, display: 'flex', justifyContent: 'center' },
  previewStripFooter: { width: '100%', height: 28, background: '#f5f5ff', border: '1px solid #c8c8e0', borderRadius: 5, display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '0 8px' },
  previewStripTags: { display: 'flex', gap: 4 },
  previewTag: { fontSize: 8, fontWeight: 600, padding: '1px 6px', borderRadius: 3 },
  previewHint: { fontSize: 11, color: '#aaa', margin: 0 },
};
