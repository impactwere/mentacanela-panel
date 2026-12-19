/* Tres modos:
   - local: la demostración se limita a este perfil del navegador (pestañas que se hablan entre sí).
   - red: la demo con el móvil (pruebas/demo-movil.py). El PC sirve la carta y el panel, y los pedidos van por su
     /api/eventos, solo dentro de la red de casa, en memoria: nada sale a internet y nada se guarda en disco.
   - supabase: la conexión real; requiere Supabase configurado y autorizado. */
(function (raiz) {
  'use strict';
  const lee = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (_) { return d; } };
  const guarda = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) { return false; } };
  const clave = (ev) => `${ev.t}|${ev.id}|${ev.ts}|${ev.estado || ''}|${ev.pagado ? 1 : 0}`;

  function crear(cfg) {
    cfg = cfg || {};
    const modo = cfg.modo === 'supabase' && cfg.supabase?.url && cfg.supabase?.clave ? 'supabase' : cfg.modo === 'red' && cfg.api ? 'red' : 'local';
    const canal = String(cfg.canal || 'mentacanela-demo').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60);
    const LOG = `mc-log-${canal}`, CARTA = `mc-carta-${canal}`;
    const bc = modo === 'local' && 'BroadcastChannel' in raiz ? new BroadcastChannel(`mc-${canal}`) : null;
    const oyentes = new Set();
    const vistos = new Set();

    // Registro de eventos de demostración del navegador.
    const recibidos = []; // modo red: lo que ha llegado del servidor de la demo
    function historial() {
      if (modo === 'red') return recibidos.filter((ev) => ev.ts > Date.now() - 12 * 3600e3);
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
      if (modo === 'red') { recibidos.push(ev); if (recibidos.length > 600) recibidos.splice(0, recibidos.length - 600); }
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
      if (modo === 'red') {
        const r = await fetch(cfg.api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ev), cache: 'no-store' });
        if (!r.ok) throw new Error('No llega al ordenador de la demo. ¿Estáis en la misma wifi?');
        anota(ev, true); return ev;
      }
      anota(ev, true); if (bc) bc.postMessage(ev);
      return ev;
    }

    // ---------------------------------------------------------------- modo red: pregunta al PC cada segundo y medio
    let desde = 0, cartaRed = null, conectado = false, primera = null;
    if (modo === 'red') {
      let avisarListo; primera = new Promise((ok) => { avisarListo = ok; });
      const sondea = async () => {
        try {
          const r = await fetch(`${cfg.api}?desde=${desde}`, { cache: 'no-store' });
          const j = await r.json();
          if (j.reinicio) desde = 0;
          (j.ev || []).forEach((ev) => {
            if (ev && ev.t === 'carta') { cartaRed = ev.datos; if (conectado) oyentesCarta.forEach((f) => f(cartaRed)); }
            else anota(ev);
          });
          desde = j.n; conectado = true;
        } catch (_) { conectado = false; }
        avisarListo();
        setTimeout(sondea, document.hidden ? 5000 : 1500);
      };
      sondea();
    }

    // ---------------------------------------------------------------- escuchar (panel y seguimiento del cliente)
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
      if (modo === 'red') { await primera; return cartaRed; }
      return lee(CARTA, null);
    }
    // Los cambios de carta de la demo se mantienen en el navegador.
    async function publicarCarta(parche) {
      parche.ver = Date.now();
      if (modo === 'red') {
        const r = await fetch(cfg.api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t: 'carta', id: 'carta', ts: parche.ver, datos: parche }), cache: 'no-store' }).catch(() => null);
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
        const r = await fetch(`${s.url}/rest/v1/rpc/crear_pedido`, { method: 'POST', headers: { apikey: s.clave, Authorization: `Bearer ${s.clave}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ p_mesa: String(p.mesa), p_pago: p.pago, p_nota: p.nota || '', p_lineas: p.lineas.map((l) => ({ id: l.id, cant: l.cant, sel: l.sel, nota: l.nota })) }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.message || 'No se ha podido enviar el pedido');
        return { id: j.id, codigo: j.codigo, token: j.token, total: Number(j.total) };
      }
      const ev = { t: 'pedido', id: raiz.MC.uuid(), codigo: raiz.MC.codigo(), mesa: p.mesa, pago: p.pago, nota: p.nota || '', total: p.total, alcohol: !!p.alcohol, pagoDemo: !!p.pagoDemo, metodo: ['tarjeta', 'bizum', 'wallet'].includes(p.metodo) ? p.metodo : '',
        lineas: p.lineas.map((l) => ({ id: l.id, nombre: l.nombre, cant: l.cant, sel: l.sel, eleccion: l.eleccion, nota: l.nota, unidad: l.unidad, importe: l.importe })) };
      await emite(ev);
      return { id: ev.id, codigo: ev.codigo, token: null, total: ev.total };
    }
    async function avisar(mesa, tipo) {
      if (modo === 'supabase') {
        const s = cfg.supabase;
        const r = await fetch(`${s.url}/rest/v1/rpc/crear_aviso`, { method: 'POST', headers: { apikey: s.clave, Authorization: `Bearer ${s.clave}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_mesa: String(mesa), p_tipo: tipo === 'cuenta' ? 'cuenta' : 'camarero' }) });
        if (!r.ok) throw new Error('No se ha podido avisar');
        return { ok: true };
      }
      return emite({ t: 'aviso', id: raiz.MC.uuid(), mesa, tipo: tipo === 'cuenta' ? 'cuenta' : 'camarero' }); }
    /** Sigue el estado de un pedido. cb({estado, pagado}). Devuelve la función para dejar de seguirlo. */
    function seguirPedido(id, token, cb) {
      if (modo === 'supabase') {
        const s = cfg.supabase; let vivo = true;
        const mira = async () => {
          if (!vivo) return;
          try { const r = await fetch(`${s.url}/rest/v1/rpc/ver_pedido`, { method: 'POST', headers: { apikey: s.clave, Authorization: `Bearer ${s.clave}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_id: id, p_token: token }) }); const j = await r.json(); if (j && j.estado) cb({ estado: j.estado, pagado: !!j.pagado }); } catch (_) { /* reintenta */ }
          if (vivo) setTimeout(mira, 6000);
        };
        mira(); return () => { vivo = false; };
      }
      return escuchar((ev) => { if (ev.t === 'estado' && ev.id === id) cb({ estado: ev.estado, pagado: !!ev.pagado }); });
    }
    // ---------------------------------------------------------------- acciones del panel (demo y local)
    const cambiarEstado = (id, estado, extra = {}) => emite(Object.assign({ t: 'estado', id, estado }, extra));
    const atenderAviso = (id) => emite({ t: 'aviso-ok', id });
    const sinRed = () => modo === 'red' && !conectado;
    return { modo, canal, escuchar, cargarCarta, publicarCarta, alCambiarCarta, enviarPedido, avisar, seguirPedido, cambiarEstado, atenderAviso, sinRed };
  }
  raiz.MCEnlace = { crear };
})(typeof window !== 'undefined' ? window : globalThis);
