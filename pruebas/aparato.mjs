// El panel en un aparato de mentira: con el tamaño que se pida y, si hace falta, dentro de la app de Android con una impresora que solo apunta. Lo usan tablet.mjs y camareros.mjs.
import { BASE, nav } from './falso.mjs';

export const ANDROID = 'Mozilla/5.0 (Linux; Android 13; T3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
let n = 0;
/** Panel en modo local (sin servidor) con el tamaño y el aparato que se pidan. */
export async function local({ w = 1280, h = 600, d = 1.5, ua = '', antes = null, en = nav } = {}) {
  const p = await (await en.createBrowserContext()).newPage(); p.errores = []; p.setDefaultTimeout(10000);
  p.on('pageerror', (e) => p.errores.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load|net::ERR/.test(m.text())) p.errores.push(m.text()); }); p.on('dialog', (x) => x.accept());
  if (ua) await p.setUserAgent(ua); await p.setViewport({ width: w, height: h, deviceScaleFactor: d, isMobile: true, hasTouch: true });
  await p.setRequestInterception(true); const canal = `tablet-${process.pid}-${++n}`;
  p.on('request', (r) => { const u = r.url(); if (/\/conexion\.js/.test(u)) return r.respond({ status: 200, contentType: 'text/javascript', body: `window.MC_CONEXION={modo:'local',canal:'${canal}',web:'${BASE}/WEB_mentacanela/'};` }); if (!u.startsWith(BASE) && !/^(data|blob):/.test(u)) return r.abort(); r.continue(); });
  await p.evaluateOnNewDocument((t) => { let mc; Object.defineProperty(window, 'MC', { configurable: true, get: () => mc, set: (v) => { mc = v; v.fijaReloj(t); } }); }, Date.parse('2026-12-16T09:00:00Z'));
  if (antes) await p.evaluateOnNewDocument(antes);
  await p.goto(`${BASE}/WEB_mentacanela-panel/`, { waitUntil: 'load', timeout: 45000 }); await p.waitForSelector('#p-comandas:not([hidden])'); return p;
}
// La app de Android (repositorio mentacanela-app) de mentira: le da al panel el mismo canal y una impresora de red a la que se le puede quitar el papel, apagar o cortar a mitad.
export const APP = () => {
  const I = window.I = Object.assign({ estado: 'ok', ips: ['192.168.1.50'], usb: [], papel: [], avisos: [], salidos: [], pedido: [] }, JSON.parse(localStorage.getItem('app-falsa') || '{}')); I.guarda = () => localStorage.setItem('app-falsa', JSON.stringify({ estado: I.estado, ips: I.ips, usb: I.usb, papel: I.papel, avisos: I.avisos, salidos: I.salidos }));
  addEventListener('load', () => setTimeout(() => { const c = new MessageChannel(); c.port1.onmessage = async (e) => {
    const m = JSON.parse(e.data), di = (r) => { I.guarda(); c.port1.postMessage(JSON.stringify(Object.assign(r, { id: m.id }))); }; I.pedido.push(m.t); await new Promise((r) => setTimeout(r, 20));
    if (m.t === 'busca') return di({ ok: true, impresoras: [...I.usb.map((nombre) => ({ via: 'usb', nombre })), ...I.ips.filter((ip) => ip !== I.oculta).map((ip) => ({ via: 'red', ip }))] }); if (m.t === 'aviso') { I.avisos.push(`${m.titulo} | ${m.texto}`); I.mudos = (I.mudos || 0) + (m.sonido === false ? 1 : 0); return di({ ok: true }); } if (m.t !== 'estado' && m.t !== 'imprime') return di({ ok: true });
    if (I.estado === 'apagada' || !(m.destino.via === 'usb' ? I.usb.length : I.ips.includes(m.destino.ip))) return di({ ok: false, motivo: 'conexion', enviado: false }); if (I.estado === 'papel') return di({ ok: false, motivo: 'papel', enviado: false }); if (m.t === 'estado') return di({ ok: true });
    if (m.t === 'imprime' && m.clave) { if (I.salidos.includes(m.clave) && !m.repite) return di({ ok: true, ya: true }); I.salidos.push(m.clave); } // como Salidos.java
    I.papel.push(atob(m.datos)); if (I.estado === 'corte') { I.estado = 'ok'; return di({ ok: false, motivo: 'corte', enviado: true }); } di({ ok: true, impreso: true }); };
    window.postMessage('mc-app', '*', [c.port2]); }, 50));
};
