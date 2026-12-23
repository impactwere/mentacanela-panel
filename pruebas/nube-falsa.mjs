// Modo «nube» (demo pública) contra una nube de mentira: se intercepta todo lo que va a supabase.co, así que nunca se toca la demo publicada.
//   python pruebas/servidor.py .. 8796   y   CHROME=<chrome.exe> node pruebas/nube-falsa.mjs [http://127.0.0.1:8796]
import { requiere, espera } from './barrido.mjs';
const BASE = (process.argv[2] || 'http://127.0.0.1:8796').replace(/\/$/, ''); let bien = 0, mal = 0; const ok = (c, t, x = '') => { if (c) { bien++; console.log(`  ✓ ${t}`); } else { mal++; console.log(`  ✗ ${t} ${x}`); } };
const nav = await requiere('puppeteer-core').launch({ executablePath: process.env.CHROME, headless: 'new', args: ['--no-sandbox'] });
const E = { filas: [], modo: '' }; const cab = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const abre = async (ruta) => { const p = await (await nav.createBrowserContext()).newPage(); p.errores = []; p.on('pageerror', (e) => p.errores.push(e.message)); p.on('dialog', (d) => d.accept()); await p.setRequestInterception(true);
  p.on('request', (q) => { const u = q.url(); if (u.startsWith(BASE) || u.startsWith('data:') || u.startsWith('blob:')) return q.continue(); if (!u.includes('supabase.co')) return q.abort(); if (q.method() === 'OPTIONS') return q.respond({ status: 204, headers: cab });
    const di = (status, body, contentType = 'application/json') => q.respond({ status, headers: cab, contentType, body }); if (E.modo === 'corte') return q.abort(); if (E.modo === 'html') return di(200, '<html>Acepta la wifi</html>', 'text/html'); if (E.modo === '500') return di(500, '{}');
    if (u.includes('demo_emitir')) { E.filas.push({ n: E.filas.length + 1, ev: JSON.parse(q.postData()).p_ev }); return di(200, String(E.filas.length)); } const d = Number(new URL(u).searchParams.get('n').slice(3)); return di(200, JSON.stringify(E.filas.filter((f) => f.n > d))); });
  await p.goto(`${BASE}/${ruta}`, { waitUntil: 'load' }); await espera(1500); return p; };
const p = await abre('WEB_mentacanela/?mesa=4'), t = await abre('WEB_mentacanela-panel/'); await t.evaluate(() => document.querySelector('#v-demo button').click()); await espera(800);
await p.evaluate(() => { const x = window.MC.platos(window.MCWeb.F()).find((y) => !(y.grupos || []).length && !y.agotado); window.MCWeb.anadeLinea({ id: x.id, cant: 1, sel: {}, nota: '' }); window.MCWeb.abrePedido(); document.querySelector('#pagos input[value="efectivo"]').click(); });
const envia = async () => { await p.evaluate(() => document.querySelector('#pedidoEnviar').click()); await espera(1500); return p.evaluate(() => ({ conf: document.querySelector('#confirmacion').open, err: !document.querySelector('#pedidoError').hidden, carro: window.MCWeb.carro().length })); };
for (const m of ['html', '500', 'corte']) { E.modo = m; const r = await envia(); ok(!r.conf && r.err && r.carro === 1 && !E.filas.length, `la nube falla (${m}): el pedido no se da por enviado y el carro se conserva`, JSON.stringify(r)); }
E.modo = ''; const r = await envia(); await espera(3500); ok(r.conf && E.filas.length === 1 && await t.$$eval('.comanda', (x) => x.length) === 1, 'al volver, entra una sola vez y sale en el panel', JSON.stringify([r, E.filas.length, await t.$$eval('.comanda', (x) => x.length)]));
ok(!p.errores.length && !t.errores.length, 'sin errores de JavaScript', [...p.errores, ...t.errores][0]);
console.log(`${bien} bien, ${mal} mal`); await nav.close(); process.exit(mal ? 1 : 0);
