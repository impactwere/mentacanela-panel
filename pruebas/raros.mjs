// Cosas raras que hace la gente con la carta (modo «supabase» con un servidor de mentira que no duplica por id, como instalar.sql):
// recargar mientras se envía, cambiar el pedido tras un fallo de red, dos pestañas, almacenamiento bloqueado o roto y carro de ayer.
//   python pruebas/servidor.py .. 8796   y   CHROME=<chrome.exe> node pruebas/raros.mjs [http://127.0.0.1:8796]
import http from 'node:http';
import { requiere, espera } from './barrido.mjs';

const BASE = (process.argv[2] || 'http://127.0.0.1:8796').replace(/\/$/, ''), WEB = `${BASE}/WEB_mentacanela/`;
let bien = 0, mal = 0;
const ok = (c, t, x = '') => { if (c) { bien++; console.log(`  ✓ ${t}`); } else { mal++; console.log(`  ✗ ${t} ${x}`); } };
const bd = new Map(); let pierde = 0, tarda = 0, datos = null;
const srv = http.createServer(async (q, s) => {
  const cab = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Content-Type': 'application/json' };
  if (q.method === 'OPTIONS') { s.writeHead(204, cab); return s.end(); }
  let b = ''; for await (const x of q) b += x;
  if (q.url.startsWith('/rest/v1/carta')) { s.writeHead(200, cab); return s.end(JSON.stringify(datos ? [{ datos }] : [])); }
  if (q.url.endsWith('/rpc/pasarela_estado')) { s.writeHead(200, cab); return s.end('{"activa":false,"prueba":false}'); } // sin pago con el móvil
  b = JSON.parse(b); const repetido = bd.has(b.p_id);
  if (!repetido) bd.set(b.p_id, { id: b.p_id, codigo: `AAA${String(bd.size + 1).padStart(2, '3')}`, token: 't', total: b.p_total, lineas: b.p_lineas, clave: b.p_clave });
  if (pierde > 0) { pierde--; return q.socket.destroy(); }
  if (tarda) await espera(tarda);
  const x = bd.get(b.p_id); s.writeHead(200, cab); s.end(JSON.stringify({ id: x.id, codigo: x.codigo, token: x.token, total: x.total, ...(repetido ? { repetido: true } : {}) }));
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const API = `http://127.0.0.1:${srv.address().port}`;
const nav = await requiere('puppeteer-core').launch({ executablePath: process.env.CHROME, headless: true, args: ['--no-sandbox', '--lang=es-ES'] });
async function abre(ctx, antes = null, ...a) {
  const p = await ctx.newPage(); p.errores = []; p.setDefaultTimeout(8000); p.setDefaultNavigationTimeout(45000);
  await p.setBypassCSP(true); await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true }); await p.setRequestInterception(true);
  p.on('request', (r) => { const u = r.url();
    if (/\/conexion\.js/.test(u)) return r.respond({ status: 200, contentType: 'text/javascript', body: `window.MC_CONEXION={modo:'supabase',canal:'x',supabase:{url:'${API}',clave:'anon'}};` });
    if (!u.startsWith(BASE) && !u.startsWith(API) && !/^(data|blob):/.test(u)) return r.abort(); r.continue(); });
  p.on('pageerror', (e) => p.errores.push(String(e.message || e)));
  await p.evaluateOnNewDocument((t) => { let mc; Object.defineProperty(window, 'MC', { configurable: true, get: () => mc, set: (v) => { mc = v; v.fijaReloj(t); } }); }, Date.parse('2026-12-16T09:00:00Z'));
  if (antes) await p.evaluateOnNewDocument(antes, ...a);
  await p.goto(`${WEB}?mesa=4#k=${'a'.repeat(32)}`, { waitUntil: 'load' }); await espera(400); return p;
}
const simples = (p) => p.evaluate(() => window.MC.platos(window.MCWeb.F()).filter((x) => !(x.grupos || []).length && !x.agotado && !x.oculto).slice(0, 3).map((x) => x.id));
const mete = (p, id, n = 1) => p.evaluate((i, k) => window.MCWeb.anadeLinea ? window.MCWeb.anadeLinea({ id: i, cant: k, sel: {}, nota: '' }) : null, id, n);
const envia = async (p) => { await p.evaluate(() => { if (!document.querySelector('#pedido').open) window.MCWeb.abrePedido(); document.querySelector('#pagos input[value="efectivo"]').click(); document.querySelector('#pedidoEnviar').click(); }); };
const est = (p) => p.evaluate(() => ({ conf: document.querySelector('#confirmacion').open, cod: document.querySelector('#okCodigo').textContent.trim(), err: document.querySelector('#pedidoError').hidden ? '' : document.querySelector('#pedidoError').textContent, carro: window.MCWeb.carro().length, bar: document.querySelector('#pedidoEnviar').textContent }));
const nuevo = () => nav.createBrowserContext();

try {
  { bd.clear(); const c = await nuevo(); const p = await abre(c); const [a] = await simples(p); await mete(p, a, 2); tarda = 1500;
    await envia(p); await espera(300); await p.reload({ waitUntil: 'load' }); await espera(400); tarda = 0; const e0 = await est(p);
    if (e0.carro) { await envia(p); await espera(600); } const e = await est(p);
    ok(bd.size === 1 && (e.conf || !e.carro), 'recargar mientras se envía y volver a pedir no duplica el pedido', JSON.stringify([bd.size, e0, e])); await c.close(); }
  { bd.clear(); const c = await nuevo(); const p = await abre(c); const [a, b] = await simples(p); await mete(p, a); pierde = 3; // Chrome reintenta por su cuenta
    await envia(p); await espera(900); const e1 = await est(p); pierde = 0; await mete(p, b); await envia(p); await espera(600); const e2 = await est(p);
    ok(e1.err && bd.size === 1 && /sí (ha llegado|llegó)/.test(e2.err) && e2.err.includes([...bd.values()][0].codigo), 'si se pierde la respuesta y cambia el pedido, se le dice que el primero sí llegó', JSON.stringify([bd.size, e1.err, e2]));
    await c.close(); }
  { bd.clear(); const c = await nuevo(); const p = await abre(c); const [a] = await simples(p); await mete(p, a); await envia(p); await espera(600);
    await p.evaluate(() => document.querySelector('#confirmacion').close()); await mete(p, a); await envia(p); await espera(600);
    ok(bd.size === 2, 'pedir otra ronda igual sí es otro pedido', String(bd.size)); await c.close(); }
  { bd.clear(); const c = await nuevo(); const p = await abre(c); const [a] = await simples(p); await mete(p, a); const q = await abre(c); const antes = (await est(q)).carro;
    await p.bringToFront(); await envia(p); await espera(600); await q.bringToFront(); await espera(300); const e = await est(q);
    ok(antes === 1 && bd.size === 1 && e.carro === 0, 'con dos pestañas, lo ya enviado no se queda en la otra', JSON.stringify([antes, bd.size, e])); await c.close(); }
  for (const [t, f] of [['bloqueado', () => { for (const k of ['localStorage', 'sessionStorage']) Object.defineProperty(window, k, { configurable: true, get() { throw new DOMException('no', 'SecurityError'); } }); }], ['lleno', () => { Storage.prototype.setItem = () => { throw new DOMException('no', 'QuotaExceededError'); }; }]]) {
    bd.clear(); const c = await nuevo(); const p = await abre(c, f); let e = {};
    try { const [a] = await simples(p); await mete(p, a); await envia(p); await espera(600); e = await est(p); } catch (x) { e = { x: String(x.message).slice(0, 120) }; }
    ok(bd.size === 1 && e.conf && !p.errores.length, `con el almacenamiento ${t} se puede pedir`, JSON.stringify([bd.size, e, p.errores.slice(0, 2)])); await c.close(); }
  { const c = await nuevo(); let malos = [];
    const p0 = await abre(c); const claves = await p0.evaluate(() => { window.MCWeb.anadeLinea({ id: window.MC.platos(window.MCWeb.F())[0].id, cant: 1, sel: {}, nota: '' }); return Object.keys(localStorage); }); await p0.close();
    for (const v of ['null', '{}', '"hola"', '[null]', '[1,2]', '[{"id":"no-existe","cant":2}]', '[{"id":"x","cant":-3,"sel":null}]', '[{"cant":1e9}]', '{roto', '[[]]']) {
      const p = await abre(c, (ks, x) => ks.forEach((k) => localStorage.setItem(k, x)), claves, v);
      const r = await p.evaluate(() => { try { window.MCWeb.abrePedido(); return document.querySelector('#pedido').open && !!document.querySelector('[data-anade]'); } catch (e) { return String(e); } }).catch((e) => String(e.message));
      if (r !== true || p.errores.length) malos.push([v, r, p.errores[0]]); await p.close(); }
    ok(claves.length > 0 && !malos.length, 'un carro guardado roto no estropea la página', JSON.stringify([claves, malos])); await c.close(); }
  for (const que of ['agotado', 'borrado']) { bd.clear(); datos = null; const c = await nuevo(); const p = await abre(c); const [a, b] = await simples(p); await mete(p, a); await mete(p, b);
    datos = await p.evaluate((x, q) => { const C = JSON.parse(JSON.stringify(window.MCWeb.F())); for (const s of C.secciones) { if (q === 'borrado') s.platos = s.platos.filter((y) => y.id !== x); else for (const y of s.platos) if (y.id === x) y.agotado = true; } return C; }, a, que);
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await espera(500); await envia(p); let e1 = await est(p); for (let i = 0; i < 80 && !e1.conf && !e1.err; i++) { await espera(100); e1 = await est(p); }
    const lin = await p.$$eval('#pedidoLineas li', (v) => v.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
    await p.evaluate((x) => { const l = window.MCWeb.carro(); const i = l.findIndex((y) => y.id === x); const li = document.querySelectorAll('#pedidoLineas li')[i]; const m = [...li.querySelectorAll('button')].find((y) => /quita|menos|elimina/i.test(`${y.getAttribute('aria-label')} ${y.className}`)); m.click(); }, a); await espera(500);
    await envia(p); let e2 = await est(p); for (let i = 0; i < 80 && !e2.conf && !e2.err; i++) { await espera(100); e2 = await est(p); }
    ok(!e1.conf && e1.err && e2.conf && bd.size === 1, `con un producto ${que} en el pedido se le dice, lo quita y puede pedir el resto`, JSON.stringify([e1, lin, e2, bd.size])); datos = null; await c.close(); }
  { bd.clear(); const c = await nuevo(); const p = await abre(c); const [a] = await simples(p); await mete(p, a); tarda = 14000; await envia(p); await espera(12800); const e1 = await est(p); tarda = 0; await envia(p); await espera(500); const e2 = await est(p);
    ok(e1.err && e2.conf && bd.size === 1, 'con una red lentísima avisa y, al volver a darle, no duplica', JSON.stringify([e1, e2, bd.size])); await c.close(); }
  { const c = await nuevo(); const p = await abre(c); const [a, b] = await simples(p); await mete(p, a); await mete(p, b); await p.addStyleTag({ content: 'html{font-size:200%!important}' }); await p.setViewport({ width: 360, height: 640, isMobile: true, hasTouch: true });
    await p.evaluate(() => window.MCWeb.abrePedido()); await espera(400); const r = await p.evaluate(() => { const e = document.querySelector('#pedidoEnviar'); e.scrollIntoView(); const x = e.getBoundingClientRect(); const q = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2); return [document.documentElement.scrollWidth <= innerWidth + 1, x.left >= 0 && x.right <= innerWidth + 1 && x.bottom <= innerHeight + 1, !!q && (q === e || e.contains(q))]; });
    ok(r.every(Boolean), 'con la letra al doble se llega al botón de enviar', JSON.stringify(r)); if (process.env.FOTO) await p.screenshot({ path: process.env.FOTO }); await c.close(); }
  { const c = await nuevo(); const mira = async (min) => { const p = await abre(c, (m) => localStorage.setItem('mc-intento', JSON.stringify({ id: 'x', codigo: 'A1', firma: '', nota: 'alergia inventada', ts: Date.now() - m * 60e3 })), min); const v = await p.evaluate(() => localStorage.getItem('mc-intento')); await p.close(); return v; };
    const viejo = await mira(16), reciente = await mira(2); ok(!/alergia/.test(viejo) && /alergia/.test(reciente), 'un envío fallido de hace más de 15 minutos se borra del móvil, con sus notas', JSON.stringify([viejo, reciente])); await c.close(); }
  { bd.clear(); const c = await nuevo(); const p = await abre(c); const A = 'a'.repeat(32), B = 'b'.repeat(32); const mesa = () => p.$eval('#mesaNum', (e) => e.textContent); const [a] = await simples(p); await mete(p, a);
    const u1 = p.url(); await p.reload({ waitUntil: 'load' }); await espera(400); await envia(p); await espera(600);
    ok(!/#k=/.test(u1) && [...bd.values()][0]?.clave === A, 'la clave del QR no se queda en la dirección y sigue valiendo al recargar', JSON.stringify([u1, [...bd.values()]]));
    await p.evaluate(() => document.querySelector('#confirmacion').close()); await p.evaluate((k) => { location.hash = `k=${k}`; }, B); await espera(300); await mete(p, a); await envia(p); await espera(600);
    ok([...bd.values()][1]?.clave === B && !/#k=/.test(p.url()) && await mesa() === 'Mesa 4', 'escanear otra vez en la misma pestaña coge la clave nueva', JSON.stringify([...bd.values()].map((x) => x.clave)));
    await p.evaluate(() => document.querySelector('#confirmacion').close()); await p.goto(`${WEB}?mesa=7`, { waitUntil: 'load' }); await espera(400); await mete(p, a); await envia(p); await espera(400); const e = await est(p);
    if (process.env.FOTO) await p.screenshot({ path: process.env.FOTO });
    ok(bd.size === 2 && /escanea el QR/.test(e.err) && e.carro === 1 && await p.$eval('#mesaElegir', (x) => x.hidden), 'escribir otra mesa a mano no vale: pide el QR y no se pierde lo elegido', JSON.stringify(e)); await c.close(); }
  { bd.clear(); const c = await nuevo(); const p = await abre(c); const traduce = () => p.evaluate(() => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const v = []; while (w.nextNode()) if (w.currentNode.textContent.trim() && !/SCRIPT|STYLE|OPTION|TEXTAREA/.test(w.currentNode.parentNode.nodeName)) v.push(w.currentNode); for (const n of v) { const f = document.createElement('font'); const g = document.createElement('font'); g.textContent = `${n.textContent}·`; f.append(g); n.replaceWith(f); } });
    await traduce(); const [a, b] = await simples(p); await mete(p, a); await traduce(); await mete(p, b); await p.evaluate(() => window.MCWeb.abrePedido()); await traduce(); await envia(p); await espera(600); const e = await est(p);
    ok(e.conf && bd.size === 1 && !p.errores.length, 'con la página traducida por el navegador se puede pedir', JSON.stringify([e, bd.size, p.errores[0]])); await c.close(); }
} catch (e) { mal++; console.log(e.stack); }
console.log(`${bien} bien, ${mal} mal`);
nav.process()?.kill(); srv.close(); process.exit(mal ? 1 : 0);
