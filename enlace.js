/* MentaCanela · enlace entre la web de la carta y el panel del local (pedidos, avisos y carta).
   Tres modos, elegidos en conexion.js:
   - «demo»: los pedidos viajan en tiempo real por un canal público de ntfy.sh (sin cuenta). Sirve para enseñar la idea de
     móvil → ordenador del local en dos aparatos distintos. Solo para la demostración: no se piden datos personales y el
     panel vuelve a calcular cada total con su carta (no se fía de lo que manda el móvil). ntfy guarda los mensajes 12 h.
   - «local»: todo en este navegador (BroadcastChannel + localStorage). Lo usan las pruebas y es el plan B si ntfy no responde.
   - «supabase»: producción. El pedido lo crea la función crear_pedido del servidor, que recalcula precios y horario con la
     carta guardada (P21); el panel entra con contraseña y dos pasos. Ver supabase/instalar.sql en el repositorio del panel.
   Este archivo se copia tal cual al panel (python construir.py lo sincroniza). */
(function (raiz) {
  'use strict';
  const NTFY = 'https://ntfy.sh';
  const MAX_MSG = 3800; // ntfy convierte en adjunto lo que pasa de 4096 bytes
  const lee = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (_) { return d; } };
  const guarda = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) { return false; } };
  const clave = (ev) => `${ev.t}|${ev.id}|${ev.ts}|${ev.estado || ''}|${ev.pagado ? 1 : 0}`;

  function crear(cfg) {
    cfg = cfg || {};
    const modo = cfg.modo === 'supabase' && cfg.supabase && cfg.supabase.url ? 'supabase' : cfg.modo === 'local' ? 'local' : 'demo';
    const canal = String(cfg.canal || 'mentacanela-demo').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60);
    const T = { pedidos: `${canal}-pedidos`, carta: `${canal}-carta` };
    const LOG = `mc-log-${canal}`, CARTA = `mc-carta-${canal}`;
    const bc = 'BroadcastChannel' in raiz ? new BroadcastChannel(`mc-${canal}`) : null;
    const oyentes = new Set();
    const vistos = new Set();
    let fallosRed = 0;

    // ---------------------------------------------------------------- registro local (modo local y copia del demo)
    function anota(ev) {
      const k = clave(ev); if (vistos.has(k)) return false; vistos.add(k);
      const log = lee(LOG, []); log.push(ev);
      const corte = Date.now() - 36 * 3600e3; // nos quedamos con día y medio
      guarda(LOG, log.filter((e) => e.ts > corte).slice(-400));
      oyentes.forEach((f) => { try { f(ev); } catch (e) { console.error(e); } });
      return true;
    }
    if (bc) bc.onmessage = (m) => { if (m.data && m.data.t) anota(m.data); };
    raiz.addEventListener && raiz.addEventListener('storage', (e) => { if (e.key === CARTA && e.newValue) oyentesCarta.forEach((f) => f(lee(CARTA, null))); });

    async function publicaNtfy(topic, ev) {
      const cuerpo = JSON.stringify(ev);
      if (cuerpo.length > MAX_MSG) throw new Error('mensaje demasiado grande para la demostración');
      const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 6000);
      try {
        const r = await fetch(`${NTFY}/${topic}`, { method: 'POST', body: cuerpo, signal: ctl.signal });
        if (!r.ok) throw new Error(`ntfy ${r.status}`);
        fallosRed = 0;
      } finally { clearTimeout(to); }
    }
    async function emite(ev) {
      ev.ts = ev.ts || Date.now();
      if (modo === 'demo') {
        // si no llega al canal, el local no lo verá: se dice al cliente y no se apunta como enviado
        try { await publicaNtfy(T.pedidos, ev); } catch (e) { fallosRed++; throw e; }
      }
      anota(ev); if (bc) bc.postMessage(ev);
      return ev;
    }

    // ---------------------------------------------------------------- escuchar (panel y seguimiento del cliente)
    let fuente = null;
    function abreFuente() {
      if (modo !== 'demo' || fuente || !('EventSource' in raiz)) return;
      fuente = new EventSource(`${NTFY}/${T.pedidos}/sse?since=12h`);
      fuente.onmessage = (m) => {
        try { const x = JSON.parse(m.data); if (x.event !== 'message') return; const ev = JSON.parse(x.message); if (ev && ev.t && ev.id) anota(ev); } catch (_) { /* mensaje ajeno: se ignora */ }
      };
      fuente.onerror = () => { fallosRed++; };
    }
    function escuchar(f) {
      oyentes.add(f);
      lee(LOG, []).forEach((ev) => { vistos.add(clave(ev)); try { f(ev); } catch (e) { console.error(e); } });
      abreFuente();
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
      let mejor = lee(CARTA, null);
      if (modo === 'demo') {
        const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 2500);
        try {
          const r = await fetch(`${NTFY}/${T.carta}/json?poll=1&since=12h`, { signal: ctl.signal });
          const lineas = (await r.text()).trim().split('\n').filter(Boolean);
          for (const l of lineas) { try { const x = JSON.parse(l); const c = JSON.parse(x.message); if (c && c.ver && (!mejor || c.ver > mejor.ver)) mejor = c; } catch (_) { /* ignorar */ } }
        } catch (_) { /* sin red: vale la copia local */ } finally { clearTimeout(to); }
      }
      return mejor;
    }
    /** Guarda los cambios de carta del panel. En el demo viaja solo el parche respecto a ficha.json; si es muy grande, solo este navegador. */
    async function publicarCarta(parche) {
      parche.ver = Date.now();
      guarda(CARTA, parche);
      if (modo === 'demo') {
        try { await publicaNtfy(T.carta, parche); return { ok: true, todos: true }; } catch (e) { return { ok: true, todos: false, motivo: String(e.message || e) }; }
      }
      return { ok: true, todos: modo !== 'local' };
    }
    // en el demo, los cambios del panel (agotado, precios…) llegan en vivo a quien tiene la carta abierta
    let fuenteCarta = null, verCarta = 0;
    function alCambiarCarta(f) {
      oyentesCarta.add(f);
      if (modo === 'demo' && !fuenteCarta && 'EventSource' in raiz) {
        verCarta = (lee(CARTA, null) || {}).ver || 0;
        fuenteCarta = new EventSource(`${NTFY}/${T.carta}/sse`);
        fuenteCarta.onmessage = (m) => {
          try { const x = JSON.parse(m.data); if (x.event !== 'message') return; const c = JSON.parse(x.message); if (c && c.ver > verCarta) { verCarta = c.ver; guarda(CARTA, c); oyentesCarta.forEach((g) => g(c)); } } catch (_) { /* ajeno */ }
        };
      }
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
      const ev = { t: 'pedido', id: raiz.MC.uuid(), codigo: raiz.MC.codigo(), mesa: p.mesa, pago: p.pago, nota: p.nota || '', total: p.total, alcohol: !!p.alcohol, pagoDemo: !!p.pagoDemo,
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
    const sinRed = () => fallosRed >= 2;
    return { modo, canal, escuchar, cargarCarta, publicarCarta, alCambiarCarta, enviarPedido, avisar, seguirPedido, cambiarEstado, atenderAviso, sinRed, _T: T };
  }
  raiz.MCEnlace = { crear };
})(typeof window !== 'undefined' ? window : globalThis);
