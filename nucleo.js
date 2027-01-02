/* MentaCanela · núcleo común de la web, el panel y el asistente (sin dependencias).
   Una sola forma de calcular precios, validar un pedido y saber si está abierto: así web, panel y asistente dicen lo mismo
   (Memoria general P04). El servidor de producción repite este cálculo (supabase/instalar.sql, P21): el navegador nunca
   decide lo que se cobra. Este archivo se copia tal cual al panel (python construir.py lo sincroniza). */
(function (raiz) {
  'use strict';
  const euros = (x) => `${(Math.round(Number(x) * 100) / 100).toFixed(2).replace('.', ',')} €`;
  const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const redondea = (x) => Math.round(Number(x) * 100) / 100;
  /** Texto de una persona, a n letras como mucho. Un emoji partido por la mitad en el corte lo rechaza la base de datos, y el pedido no salía nunca. */
  const recorta = (t, n) => String(t).slice(0, n).replace(/\p{Cs}/gu, '');
  /** Lo elegido en un grupo. Lo guardado en el móvil puede estar roto: lo que no es una lista no cuenta. */
  const elegidosDe = (sel, gid) => (sel && Array.isArray(sel[gid]) ? sel[gid] : []);
  const DIAS = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'];

  // ------------------------------------------------------------ hora de Madrid (reloj inyectable para las pruebas)
  let relojFijo = null;
  function ahora(en) { // en: instante concreto (ms); sin él, ahora mismo
    const d = en != null ? new Date(en) : relojFijo ? new Date(relojFijo) : new Date();
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
    return { dia: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday), min: Number(p.hour) * 60 + Number(p.minute) };
  }
  const aMin = (h) => { const [a, b] = String(h).split(':').map(Number); return a * 60 + (b || 0); };
  const finMin = (h) => { const m = aMin(h); return m === 0 ? 1440 : m; };
  const horaTxt = (h) => (h === '00:00' ? '00:00 (medianoche)' : h);
  const tramosTxt = (t) => (t && t.length ? t.map(([a, c]) => `${a}–${horaTxt(c)}`).join(' y ') : 'cerrado');

  /** ¿Abierto ahora? Devuelve { abierto, dia, hasta } o { abierto:false, dia, abre:'hoy a las 17:00' | 'el martes a las 09:30' } */
  function estado(F, t = ahora()) {
    const H = F.horario || [];
    const tr = (H[t.dia] && H[t.dia].tramos) || [];
    for (const [a, c] of tr) { let ca = finMin(c); const aa = aMin(a); if (ca <= aa) ca += 1440; if (t.min >= aa && t.min < ca) return { abierto: true, dia: t.dia, hasta: c }; }
    // tramo de ayer que cruza la medianoche
    const ay = (H[(t.dia + 6) % 7] && H[(t.dia + 6) % 7].tramos) || [];
    for (const [a, c] of ay) { const aa = aMin(a); const cc = aMin(c); if (cc > 0 && cc <= aa && t.min < cc) return { abierto: true, dia: t.dia, hasta: c }; }
    const luego = tr.find(([a]) => aMin(a) > t.min);
    if (luego) return { abierto: false, dia: t.dia, abre: `hoy a las ${luego[0]}` };
    for (let i = 1; i <= 7; i++) {
      const d = (t.dia + i) % 7; const x = (H[d] && H[d].tramos) || [];
      if (x.length) return { abierto: false, dia: t.dia, abre: `${i === 1 ? 'mañana' : `el ${String(H[d].dia).toLowerCase()}`} a las ${x[0][0]}`, diaAbre: d };
    }
    return { abierto: false, dia: t.dia, abre: null };
  }

  // ------------------------------------------------------------ carta
  function platos(F) { const v = []; for (const s of F.secciones || []) for (const p of s.platos || []) v.push(Object.assign({}, p, { sec: s.id, secNombre: s.nombre, soloHasta: p.soloHasta || s.soloHasta || null })); return v; }
  function plato(F, id) { for (const s of F.secciones || []) for (const p of s.platos || []) if (p.id === id) return Object.assign({}, p, { sec: s.id, secNombre: s.nombre, soloHasta: p.soloHasta || s.soloHasta || null }); return null; }
  function grupo(F, id) { return (F.grupos || {})[id] || null; }
  /** Foto según lo elegido: la variante con más condiciones cumplidas (todas las suyas) o, si ninguna, la de siempre.
      p.variantes = [{ si: { pan: 'integral' }, foto: 'tostada-tomate--integral' }, …] */
  function fotoSel(p, sel) {
    let mejor = (p && p.foto) || '', n = 0;
    for (const v of (p && p.variantes) || []) {
      const c = Object.entries((v && v.si) || {});
      if (v.foto && c.length > n && c.every(([g, it]) => Array.isArray(sel?.[g]) && sel[g].includes(it))) { mejor = v.foto; n = c.length; }
    }
    return mejor;
  }
  /** Desayunos: solo antes de su hora. Devuelve null si se puede pedir o el motivo si no.
      Antes de las 5 sigue siendo la noche anterior: si se cierra pasada la medianoche, a la 1 no hay desayunos (igual en instalar.sql). */
  function fueraDeHora(p, t = ahora()) { return p && p.soloHasta && (t.min >= aMin(p.soloHasta) || t.min < 300) ? `Los desayunos se sirven hasta las ${p.soloHasta}` : null; }
  function desde(F, p) { // precio más bajo posible (para «desde»)
    let x = Number(p.precio) || 0;
    for (const gid of p.grupos || []) { const g = grupo(F, gid); if (!g || !g.obligatorio || g.tipo !== 'uno') continue; x += Math.min(...g.items.map((i) => Number(i.precio) || 0)); }
    return redondea(x);
  }
  const tieneSuplementos = (F, p) => (p.grupos || []).some((gid) => { const g = grupo(F, gid); return g && g.tipo === 'uno' && g.items.some((i) => Number(i.precio) > 0); });

  /** Precio de una unidad con lo elegido. sel = { grupoId: [itemId, …] } */
  function precioUnidad(F, p, sel) {
    let x = Number(p.precio) || 0;
    for (const gid of p.grupos || []) { const g = grupo(F, gid); if (!g) continue; for (const iid of elegidosDe(sel, gid)) { const it = g.items.find((i) => i.id === iid); if (it) x += Number(it.precio) || 0; } }
    return redondea(x);
  }
  /** Texto de lo elegido: «Café con leche · Pan integral · Bebida de avena (+0,30 €)» */
  function eleccionTxt(F, p, sel) {
    const v = [];
    for (const gid of p.grupos || []) { const g = grupo(F, gid); if (!g) continue; for (const iid of elegidosDe(sel, gid)) { const it = g.items.find((i) => i.id === iid); if (it) v.push(`${it.nombre}${Number(it.precio) > 0 ? ` (+${euros(it.precio)})` : ''}`); } }
    return v.join(' · ');
  }
  /** ¿Lleva alcohol lo elegido? El sorbete solo si se pide con vodka (igual en instalar.sql). */
  const conAlcohol = (p, sel) => (p.etiquetas || []).includes('alcohol') || ((p.etiquetas || []).includes('vodka') && elegidosDe(sel, 'vodka').includes('con'));
  /** Valida una línea { id, cant, sel, nota }. Devuelve { ok, error, linea } con la línea limpia y su precio calculado aquí. */
  function validaLinea(F, l, t = ahora()) {
    if (!l || typeof l !== 'object') return { ok: false, error: 'Línea vacía' };
    const p = plato(F, String(l.id || ''));
    if (!p) return { ok: false, error: 'Ese producto ya no está en la carta' };
    if (p.oculto) return { ok: false, error: `${p.nombre} ya no está en la carta` };
    if (p.agotado) return { ok: false, error: `${p.nombre} está agotado ahora mismo` };
    const fh = fueraDeHora(p, t); if (fh) return { ok: false, error: `${fh}: ${p.corto || p.nombre}` };
    const cant = Math.floor(Number(l.cant));
    if (!(cant >= 1 && cant <= 20)) return { ok: false, error: 'Cantidad entre 1 y 20' };
    const sel = {};
    for (const gid of p.grupos || []) {
      const g = grupo(F, gid); if (!g) continue;
      const elegidos = [...new Set(elegidosDe(l.sel, gid).map(String))].filter((iid) => g.items.some((i) => i.id === iid));
      const min = g.tipo === 'uno' ? (g.obligatorio ? 1 : 0) : (g.min || 0);
      const max = g.tipo === 'uno' ? 1 : (g.max || g.items.length);
      if (elegidos.length < min) return { ok: false, error: `${p.corto || p.nombre}: elige ${g.tipo === 'uno' ? 'una opción' : `${min}`} en «${g.nombre}»` };
      if (elegidos.length > max) return { ok: false, error: `${p.corto || p.nombre}: como mucho ${max} en «${g.nombre}»` };
      if (elegidos.length) sel[gid] = elegidos;
    }
    const nota = recorta(String(l.nota || '').replace(/[\u0000-\u001f]/g, ' ').trim(), 140);
    const unidad = precioUnidad(F, p, sel);
    return { ok: true, linea: { id: p.id, nombre: p.corto || p.nombre, cant, sel, eleccion: eleccionTxt(F, p, sel), nota, unidad, importe: redondea(unidad * cant), alcohol: conAlcohol(p, sel) } };
  }
  /** Valida un pedido entero y recalcula el total. */
  function validaPedido(F, ped, t = ahora()) {
    const lineas = []; const errores = [];
    if (!ped || !Array.isArray(ped.lineas) || !ped.lineas.length) return { ok: false, errores: ['El pedido está vacío'] };
    if (ped.lineas.length > 40) return { ok: false, errores: ['Son demasiados productos distintos para un solo pedido (máximo 40): envía una parte y luego el resto'] };
    for (const l of ped.lineas) { const r = validaLinea(F, l, t); if (r.ok) lineas.push(r.linea); else errores.push(r.error); }
    const mesas = Number(F.mesas) || 0;
    const mesa = ped.mesa === 'barra' ? 'barra' : Math.floor(Number(ped.mesa));
    if (mesa !== 'barra' && !(mesa >= 1 && mesa <= Math.max(1, mesas))) errores.push('Elige tu mesa');
    const pago = ped.pago === 'movil' || ped.pago === 'efectivo' ? ped.pago : null;
    if (!pago) errores.push('Elige cómo vas a pagar');
    else if (!(F.pagos || {})[pago]) errores.push('Esa forma de pago no está disponible');
    if (errores.length) return { ok: false, errores };
    const total = redondea(lineas.reduce((s, l) => s + l.importe, 0));
    return { ok: true, pedido: { mesa, pago, lineas, total, nota: recorta(String(ped.nota || '').replace(/[\u0000-\u001f]/g, ' ').trim(), 200), alcohol: lineas.some((l) => l.alcohol) } };
  }
  /** Código corto legible para el pedido (sin 0/O ni 1/I). */
  function codigo() { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; const r = new Uint32Array(5); (raiz.crypto || require('crypto').webcrypto).getRandomValues(r); return [...r].map((x) => A[x % A.length]).join(''); }
  function uuid() { const c = raiz.crypto || require('crypto').webcrypto; if (c.randomUUID) return c.randomUUID(); const b = new Uint8Array(16); c.getRandomValues(b); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128; const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join(''); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; }
  const ESTADOS = { nuevo: 'Recibido', preparando: 'Preparando', servido: 'Servido', cancelado: 'Anulado' };
  /** Comprueba que una carta (del panel) tiene forma válida antes de usarla; si no, se queda la de ficha.json. */
  function cartaValida(F) {
    try {
      if (!F || !Array.isArray(F.secciones) || !F.secciones.length || F.secciones.length > 30) return false;
      let n = 0;
      for (const s of F.secciones) {
        if (!s || typeof s.id !== 'string' || typeof s.nombre !== 'string' || !Array.isArray(s.platos)) return false;
        for (const p of s.platos) { n++; if (!p || typeof p.id !== 'string' || typeof p.nombre !== 'string' || !(Number(p.precio) > 0) || Number(p.precio) > 500) return false; }
      }
      const g = F.grupos === undefined ? {} : F.grupos;
      return n > 0 && n <= 400 && horarioValido(F.horario) && F.mesas >= 1 && F.mesas <= 80 && !!F.pagos && typeof F.pagos === 'object'
        && !!g && typeof g === 'object' && Object.values(g).every((x) => x && Array.isArray(x.items) && x.items.every((i) => i && typeof i.id === 'string' && typeof i.nombre === 'string' && !(Number(i.precio) < 0)));
    } catch (_) { return false; }
  }
  /** Aplica a la carta base (ficha.json) los cambios guardados desde el panel. Lo que no se reconoce se ignora.
      parche = { ver, platos: { id: {precio, nombre, desc, agotado, oculto, etiquetas, orden} }, nuevos: [{sec, plato}],
                 borrados: [id], horario, mesas, pagos, desayunosHasta } */
  const CAMPOS = ['nombre', 'corto', 'precio', 'desc', 'agotado', 'oculto', 'etiquetas', 'foto', 'alergenos'];
  // alérgenos: solo identificadores cortos (los 14 del reglamento, ver plantillas.js); lo demás se descarta
  const limpiaAlerg = (a) => (Array.isArray(a) ? [...new Set(a.filter((x) => typeof x === 'string' && /^[a-z-]{2,20}$/.test(x)))].slice(0, 14) : []);
  // Cada campo, solo si es de su tipo: un dato roto en la base de datos no puede dejar sin carta ni sin panel (undefined = se ignora).
  const LIMPIA = {
    nombre: (v) => (typeof v === 'string' && v.trim() ? recorta(v, 80) : undefined), corto: (v) => (typeof v === 'string' ? recorta(v.trim(), 80) : undefined),
    precio: (v) => (typeof v !== 'object' && typeof v !== 'boolean' && redondea(v) > 0 && Number(v) <= 500 ? redondea(v) : undefined), desc: (v) => (typeof v === 'string' ? recorta(v, 240) : v === null ? '' : undefined),
    agotado: (v) => v === true, oculto: (v) => v === true, foto: (v) => (typeof v === 'string' && /^[a-z0-9_-]{0,80}$/i.test(v) ? v : v === null ? null : undefined),
    etiquetas: (v) => (Array.isArray(v) ? v.filter((e) => typeof e === 'string').slice(0, 6) : undefined), alergenos: limpiaAlerg,
  };
  const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
  const horarioValido = (h) => Array.isArray(h) && h.length === 7 && h.every((d) => d && typeof d === 'object' && Array.isArray(d.tramos) && d.tramos.length <= 3 && d.tramos.every((t) => Array.isArray(t) && t.length === 2 && t.every((x) => typeof x === 'string' && HM.test(x))));
  function aplicaParche(F, parche) {
    const C = JSON.parse(JSON.stringify(F));
    if (!parche || typeof parche !== 'object') return C;
    const cambios = parche.platos && typeof parche.platos === 'object' ? parche.platos : {};
    const borrados = new Set(Array.isArray(parche.borrados) ? parche.borrados.map(String) : []);
    for (const s of C.secciones) {
      s.platos = s.platos.filter((p) => !borrados.has(p.id));
      for (const p of s.platos) {
        const c = cambios[p.id]; if (!c || typeof c !== 'object') continue;
        for (const k of CAMPOS) if (k in c) { const v = LIMPIA[k](c[k]); if (v !== undefined) p[k] = v; }
        if (LIMPIA.nombre(c.nombre) && !('corto' in c)) delete p.corto; // si le cambian el nombre, el corto de antes ya no vale (salía en el pedido)
      }
    }
    for (const n of Array.isArray(parche.nuevos) ? parche.nuevos.slice(0, 300) : []) {
      if (!n || typeof n !== 'object') continue;
      const s = C.secciones.find((x) => x.id === n.sec); const p = n.plato;
      if (!s || !p || typeof p.id !== 'string' || !/^n-[a-z0-9-]{1,40}$/.test(p.id) || s.platos.some((x) => x.id === p.id)) continue;
      const limpio = { id: p.id, nombre: recorta(p.nombre || '', 80), precio: redondea(p.precio), desc: recorta(p.desc || '', 240), etiquetas: Array.isArray(p.etiquetas) ? p.etiquetas.filter((e) => typeof e === 'string').slice(0, 3) : [], agotado: !!p.agotado, oculto: !!p.oculto, claves: [] };
      if (p.alergenos) limpio.alergenos = limpiaAlerg(p.alergenos);
      if (limpio.nombre && limpio.precio > 0 && limpio.precio <= 500) s.platos.push(limpio);
    }
    if (horarioValido(parche.horario)) C.horario = parche.horario.map((d, i) => ({ dia: C.horario[i].dia, tramos: d.tramos }));
    if (Number(parche.mesas) >= 1 && Number(parche.mesas) <= 80) C.mesas = Math.floor(Number(parche.mesas));
    if (parche.pagos && typeof parche.pagos === 'object') C.pagos = { efectivo: !!parche.pagos.efectivo, movil: !!parche.pagos.movil };
    if (typeof parche.desayunosHasta === 'string' && /^\d{2}:\d{2}$/.test(parche.desayunosHasta)) { C.desayunosHasta = parche.desayunosHasta; for (const s of C.secciones) if (s.soloHasta) s.soloHasta = parche.desayunosHasta; }
    if (!cartaValida(C)) return JSON.parse(JSON.stringify(F));
    return C;
  }
  const api = { aplicaParche, euros, norm, redondea, DIAS, ahora, aMin, horaTxt, tramosTxt, estado, platos, plato, grupo, fotoSel, fueraDeHora, desde, tieneSuplementos, precioUnidad, eleccionTxt, validaLinea, validaPedido, codigo, uuid, ESTADOS, cartaValida,
    fijaReloj(x) { relojFijo = x; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else raiz.MC = api;
})(typeof window !== 'undefined' ? window : globalThis);
