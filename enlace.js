/* Tres modos:
   - local: la demostración se limita a este perfil del navegador (pestañas que se hablan entre sí).
   - red: la demo con el móvil (pruebas/demo-movil.py). El PC sirve la carta y el panel, y los pedidos van por su
     /api/eventos, solo dentro de la red de casa, en memoria: nada sale a internet y nada se guarda en disco.
   - nube: la demo pública por internet (supabase/demo-nube.sql del panel): un registro de eventos compartido en Supabase,
     sin datos personales; se lee lo de las últimas 12 horas y se borra solo a las 24.
   - supabase: la conexión real; requiere Supabase configurado y autorizado. */
(function (raiz) {
  'use strict';
  const lee = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (_) { return d; } };
  const guarda = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) { return false; } };
  // Con un tope de tiempo: si el ordenador de la demo no contesta (wifi caída), el móvil lo dice en vez de quedarse «Enviando…».
  // El límite vale para que empiece a contestar y, otra vez, para que termine: con la wifi cortada a media respuesta se quedaba en «Enviando…» para siempre.
  const pide = (url, op = {}, ms = 8000) => { const ctl = new AbortController(); let to = setTimeout(() => ctl.abort(), ms); return fetch(url, Object.assign({ cache: 'no-store', signal: ctl.signal }, op)).then((r) => { clearTimeout(to); setTimeout(() => ctl.abort(), ms); return r; }, (e) => { clearTimeout(to); throw e; }); };
  const clave = (ev) => `${ev.t}|${ev.id}|${ev.ts}|${ev.estado || ''}|${ev.pagado ? 1 : 0}`;

  function crear(cfg) {
    cfg = cfg || {};
    const modo = cfg.modo === 'supabase' && cfg.supabase?.url && cfg.supabase?.clave ? 'supabase' : cfg.modo === 'red' && cfg.api ? 'red' : cfg.modo === 'nube' && cfg.nube?.url && cfg.nube?.clave ? 'nube' : 'local';
    const remoto = modo === 'red' || modo === 'nube'; // los dos comparten un registro de eventos fuera del navegador
    const nb = cfg.nube || {};
    const cabNube = { apikey: nb.clave, Authorization: `Bearer ${nb.clave}`, 'Content-Type': 'application/json' };
    // manda un evento al registro compartido (ordenador de la demo o Supabase)
    // en la nube, la base de datos contesta con un número: cualquier otra cosa (la página de una wifi…) no es un «recibido»
    const sube = (ev) => modo === 'nube'
      ? pide(`${nb.url}/rest/v1/rpc/demo_emitir`, { method: 'POST', headers: cabNube, body: JSON.stringify({ p_ev: ev }) }).then(async (r) => ({ ok: r.ok && typeof await r.json().catch(() => null) === 'number' }))
      : pide(cfg.api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ev) });
    const canal = String(cfg.canal || 'mentacanela-demo').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60);
    const LOG = `mc-log-${canal}`, CARTA = `mc-carta-${canal}`;
    const bc = modo === 'local' && 'BroadcastChannel' in raiz ? new BroadcastChannel(`mc-${canal}`) : null;
    const oyentes = new Set();
    const vistos = new Set();

    // Registro de eventos de demostración del navegador.
    const recibidos = []; // modo red: lo que ha llegado del servidor de la demo
    function historial() {
      if (remoto) return recibidos.filter((ev) => ev.ts > Date.now() - 12 * 3600e3);
      const datos = lee(LOG, []);
      const corte = Date.now() - 12 * 3600e3;
      const ids = new Set();
      const lista = Array.isArray(datos) ? datos : [];
      const vigentes = lista.filter(ev => {
        if (!ev || !ev.t || !(ev.ts > corte) || ids.has(clave(ev))) return false;
        ids.add(clave(ev)); return true;
      }).slice(-400);
      if (vigentes.length !== lista.length) guarda(LOG, vigentes);
      return vigentes;
    }
    function anota(ev, propio = false) {
      if (!ev || !ev.t || !(ev.ts > Date.now() - 12 * 3600e3)) return false;
      const k = clave(ev); if (vistos.has(k)) return false; vistos.add(k);
      if (remoto) { recibidos.push(ev); if (recibidos.length > 3000) recibidos.splice(0, recibidos.length - 3000); }
      else if (propio) guarda(LOG, [...historial(), ev].slice(-400));
      oyentes.forEach((f) => { try { f(ev); } catch (e) { console.error(e); } });
      return true;
    }
    if (bc) bc.onmessage = m => anota(m.data);
    if (modo === 'local') raiz.addEventListener && raiz.addEventListener('storage', (e) => {
      if (e.key === CARTA && e.newValue) oyentesCarta.forEach((f) => f(lee(CARTA, null)));
      if (e.key === LOG && e.newValue && oyentes.size) historial().forEach(ev => anota(ev));
    });

    async function emite(ev) {
      ev.ts = ev.ts || Date.now();
      if (remoto) {
        const r = await sube(ev);
        if (!r.ok) throw new Error(modo === 'nube' ? 'No se ha podido enviar. Revisa la conexión y prueba otra vez.' : 'No llega al ordenador de la demo. ¿Estáis en la misma wifi?');
        anota(ev, true); return ev;
      }
      anota(ev, true); if (bc) bc.postMessage(ev);
      return ev;
    }

    // ---------------------------------------------------------------- modo red: pregunta al PC cada segundo y medio
    let desde = 0, cartaRed = null, conectado = false, primera = null;
    if (remoto) {
      let avisarListo; primera = new Promise((ok) => { avisarListo = ok; });
      // nube: lo nuevo desde el último número visto, en tandas de 500 (la base solo enseña las últimas 12 horas)
      const leeNube = async () => {
        const r = await pide(`${nb.url}/rest/v1/demo_eventos?select=n,ev&n=gt.${desde}&order=n.asc&limit=500`, { headers: { apikey: nb.clave, Authorization: `Bearer ${nb.clave}` } }, 6000);
        if (!r.ok) throw new Error('sin conexión');
        const filas = await r.json();
        return { n: filas.length ? filas[filas.length - 1].n : desde, ev: filas.map((f) => f.ev), mas: filas.length === 500 };
      };
      const sondea = async () => {
        let mas = false;
        try {
          const j = modo === 'nube' ? await leeNube() : await (await pide(`${cfg.api}?desde=${desde}`, {}, 6000)).json();
          mas = !!j.mas;
          if (j.reinicio) desde = 0;
          (j.ev || []).forEach((ev) => {
            if (ev && ev.t === 'carta') { cartaRed = ev.datos; if (conectado) oyentesCarta.forEach((f) => f(cartaRed)); }
            else anota(ev);
          });
          desde = j.n; conectado = true;
        } catch (_) { conectado = false; }
        if (mas) { sondea(); return; }
        avisarListo();
        setTimeout(sondea, document.hidden ? 5000 : 1500);
      };
      sondea();
    }

    // ---------------------------------------------------------------- escuchar (panel)
    function escuchar(f) {
      oyentes.add(f);
      const vigentes = historial();
      vigentes.forEach((ev) => { vistos.add(clave(ev)); try { f(ev); } catch (e) { console.error(e); } });
      return () => oyentes.delete(f);
    }

    // ---------------------------------------------------------------- carta
    const oyentesCarta = new Set();
    async function cargarCarta() {
      if (modo === 'supabase') {
        const s = cfg.supabase; const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 2500);
        try {
          const r = await fetch(`${s.url}/rest/v1/carta?id=eq.1&select=datos,actualizado`, { headers: { apikey: s.clave, Authorization: `Bearer ${s.clave}` }, signal: ctl.signal });
          const j = await r.json(); return j && j[0] ? j[0].datos : null;
        } catch (_) { return null; } finally { clearTimeout(to); }
      }
      if (remoto) { await primera; return cartaRed; }
      return lee(CARTA, null);
    }
    // Los cambios de carta de la demo se mantienen en el navegador.
    async function publicarCarta(parche) {
      parche.ver = Date.now();
      if (remoto) {
        const r = await sube({ t: 'carta', id: 'carta', ts: parche.ver, datos: parche }).catch(() => null);
        if (!r || !r.ok) return { ok: false };
        cartaRed = parche; return { ok: true, todos: true };
      }
      guarda(CARTA, parche);
      return { ok: true, todos: modo !== 'local' };
    }
    // en el demo, los cambios del panel (agotado, precios…) llegan en vivo a quien tiene la carta abierta
    function alCambiarCarta(f) {
      oyentesCarta.add(f);
      return () => oyentesCarta.delete(f);
    }

    // ---------------------------------------------------------------- acciones del cliente
    async function enviarPedido(p) {
      if (modo === 'supabase') {
        const s = cfg.supabase;
        const r = await pide(`${s.url}/rest/v1/rpc/crear_pedido`, { method: 'POST', headers: { apikey: s.clave, Authorization: `Bearer ${s.clave}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ p_mesa: String(p.mesa), p_pago: p.pago, p_nota: p.nota || '', p_lineas: p.lineas.map((l) => ({ id: l.id, cant: l.cant, sel: l.sel, nota: l.nota })), p_id: p.id || null, p_total: p.total, p_clave: p.clave || null }) }, 12000);
        const j = await r.json().catch(() => ({}));
        // P0001: lo ha rechazado la base de datos con un motivo que se le puede decir al cliente (agotado, cerrado, precios…)
        if (!r.ok) throw Object.assign(new Error(j.message || 'No se ha podido enviar el pedido'), { motivo: j.code === 'P0001' });
        // un «200» sin pedido dentro (la página de una wifi, un servidor a medio caer) no es un pedido: sin código no se confirma nada
        if (!j || !j.id || !/^[A-Z0-9]{5}$/.test(j.codigo || '') || !(Number(j.total) > 0)) throw new Error('Respuesta no válida');
        return { id: j.id, codigo: j.codigo, token: j.token, total: Number(j.total), repetido: j.repetido === true, esperando: j.esperando === true, pagado: j.pagado === true };
      }
      // id y código pueden venir del intento anterior: si la respuesta se perdió pero el pedido llegó, el reintento no lo duplica
      const ev = { t: 'pedido', id: /^[0-9a-f-]{36}$/.test(p.id || '') ? p.id : raiz.MC.uuid(), codigo: /^[A-Z0-9]{5}$/.test(p.codigo || '') ? p.codigo : raiz.MC.codigo(), mesa: p.mesa, pago: p.pago, nota: p.nota || '', total: p.total, alcohol: !!p.alcohol, pagoDemo: !!p.pagoDemo, metodo: ['tarjeta', 'bizum', 'wallet'].includes(p.metodo) ? p.metodo : '',
        lineas: p.lineas.map((l) => ({ id: l.id, nombre: l.nombre, cant: l.cant, sel: l.sel, eleccion: l.eleccion, nota: l.nota, unidad: l.unidad, importe: l.importe })) };
      await emite(ev);
      return { id: ev.id, codigo: ev.codigo, token: null, total: ev.total };
    }
    // ---------------------------------------------------------------- pago con el móvil (solo en la versión real; en la demo es simulado)
    const llama = async (ruta, datos) => {
      const s = cfg.supabase, r = await pide(`${s.url}${ruta}`, { method: 'POST', headers: { apikey: s.clave, Authorization: `Bearer ${s.clave}`, 'Content-Type': 'application/json' }, body: JSON.stringify(datos) }, 12000);
      const j = await r.json().catch(() => null); if (!r.ok || !j) throw Object.assign(new Error((j && (j.motivo || j.message)) || 'Sin respuesta'), { motivo: !!j && (!!j.motivo || j.code === 'P0001') }); return j;
    };
    const pago = modo !== 'supabase' ? null : {
      estado: () => llama('/rest/v1/rpc/pasarela_estado', {}),
      abre: (p) => llama('/functions/v1/pago/abrir', { id: p.id, token: p.token }),
      vuelta: (campos) => llama('/functions/v1/pago/vuelta', campos),
      mira: (p) => llama('/rest/v1/rpc/ver_pedido', { p_id: p.id, p_token: p.token }),
      aEfectivo: (p) => llama('/rest/v1/rpc/pago_a_efectivo', { p_id: p.id, p_token: p.token }),
    };
    // ---------------------------------------------------------------- acciones del panel (demo y local)
    const cambiarEstado = (id, estado, extra = {}) => emite(Object.assign({ t: 'estado', id, estado }, extra));
    const sinRed = () => remoto && !conectado;
    return { modo, canal, escuchar, cargarCarta, publicarCarta, alCambiarCarta, enviarPedido, cambiarEstado, sinRed, pago };
  }
  raiz.MCEnlace = { crear };
})(typeof window !== 'undefined' ? window : globalThis);
