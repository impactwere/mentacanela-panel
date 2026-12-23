// Caídas y confidencialidad en la versión real (modo «supabase»), con la librería de Supabase de verdad (vendor/supabase.js) y un
// servidor de mentira que falla de muchas maneras: cortes, errores 500, páginas HTML con código 200, respuestas vacías o colgadas.
//   python pruebas/servidor.py .. 8796   y   CHROME=<chrome.exe> node pruebas/caidas.mjs [http://127.0.0.1:8796]
import http from 'node:http';
import { requiere, espera } from './barrido.mjs';

const BASE = (process.argv[2] || 'http://127.0.0.1:8796').replace(/\/$/, '');
let bien = 0, mal = 0;
const ok = (c, t, x = '') => { if (c) { bien++; console.log(`  ✓ ${t}`); } else { mal++; console.log(`  ✗ ${t} ${x}`); } };
const NOTA = 'nota-secreta-alergia', CLAVE = 'contraseña-inventada';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

function servidor() { // cada escenario tiene el suyo: así van a la vez sin molestarse
  const E = { falla: '', pedidos: [], urls: [], permiso: true, salidas: 0 };
  const jwt = (aal) => { const t = Math.floor(Date.now() / 1000); return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: '11111111-1111-4111-8111-111111111111', email: 'barra@ejemplo.es', role: 'authenticated', aal, amr: [{ method: 'password', timestamp: t }, ...(aal === 'aal2' ? [{ method: 'totp', timestamp: t }] : [])], session_id: 's', iat: t, exp: t + 3600 })}.${Buffer.from('firma-inventada!').toString('base64url')}`; };
  const user = { id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated', role: 'authenticated', email: 'barra@ejemplo.es', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z', factors: [{ id: 'f1', factor_type: 'totp', status: 'verified', friendly_name: 'x', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }] };
  const ses = (aal) => ({ access_token: jwt(aal), refresh_token: 'refresco-secreto', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user });
  E.mete = (extra = {}) => { const id = crypto.randomUUID(); const p = { id, codigo: `P${String(E.pedidos.length + 1).padStart(4, '0')}`, mesa: '4', pago: 'efectivo', nota: NOTA, lineas: [{ id: 'red-velvet', nombre: 'Red Velvet', cant: 1, importe: 4.5, unidad: 4.5, eleccion: '', nota: '' }], total: 4.5, alcohol: false, estado: 'nuevo', pagado: false, creado: new Date().toISOString(), ...extra }; E.pedidos.push(p); return p; };
  const srv = http.createServer(async (q, s) => {
    const cab = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': '*', 'Content-Type': 'application/json' };
    if (q.method === 'OPTIONS') { s.writeHead(204, cab); return s.end(); }
    let b = ''; for await (const x of q) b += x; try { b = b ? JSON.parse(b) : {}; } catch { b = {}; }
    E.urls.push(q.url); const di = (c, o) => { s.writeHead(c, cab); s.end(typeof o === 'string' ? o : JSON.stringify(o)); }; const u = new URL(q.url, 'http://x');
    const guarda = () => { let p = E.pedidos.find((x) => x.id === b.p_id); const repetido = !!p; if (!p) p = E.mete({ id: b.p_id, total: b.p_total, mesa: b.p_mesa }); return { id: p.id, codigo: p.codigo, token: 't', total: p.total, ...(repetido ? { repetido } : {}) }; };
    if (E.falla) {
      if (E.falla === 'corte') return q.socket.destroy();
      if (E.falla === 'cuelga') return;
      if (/^guarda/.test(E.falla) && u.pathname.endsWith('crear_pedido')) guarda();
      if (/500/.test(E.falla)) return di(500, { message: 'error interno: relation "public.pedidos" en 10.0.0.3' });
      if (/503/.test(E.falla)) { s.writeHead(503, { ...cab, 'Content-Type': 'text/html' }); return s.end('<html>Service Unavailable</html>'); }
      if (/429/.test(E.falla)) return di(429, { message: 'too many requests' });
      if (/html/.test(E.falla)) { s.writeHead(200, { ...cab, 'Content-Type': 'text/html' }); return s.end('<html>Bienvenido a la wifi: acepta las condiciones</html>'); }
      if (/vacio/.test(E.falla)) return di(200, '');
      if (/objeto/.test(E.falla)) return di(200, {});
      if (/nulo/.test(E.falla)) return di(200, 'null');
      if (/medias/.test(E.falla)) { s.writeHead(200, { ...cab, 'Content-Length': 500 }); s.write('{"id":"1","cod'); return setTimeout(() => q.socket.destroy(), 50); }
    }
    if (u.pathname === '/auth/v1/token') return b.password === CLAVE || u.searchParams.get('grant_type') === 'refresh_token' ? di(200, ses(u.searchParams.get('grant_type') === 'refresh_token' ? 'aal2' : 'aal1')) : di(400, { error_code: 'invalid_credentials', msg: 'x' });
    if (u.pathname === '/auth/v1/user') return di(200, user);
    if (/\/challenge$/.test(u.pathname)) return di(200, { id: 'c', type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 });
    if (/\/verify$/.test(u.pathname)) return b.code === '123456' ? di(200, ses('aal2')) : di(422, { error_code: 'mfa_verification_failed', msg: 'x' });
    if (u.pathname === '/auth/v1/logout') { E.salidas++; s.writeHead(204, cab); return s.end(); }
    if (u.pathname === '/rest/v1/rpc/es_admin') return di(200, E.permiso ? 'true' : 'false');
    if (u.pathname === '/rest/v1/rpc/registra_entrada') { s.writeHead(204, cab); return s.end(); }
    if (u.pathname === '/rest/v1/rpc/crear_pedido') return di(200, guarda());
    if (u.pathname === '/rest/v1/carta') return di(200, []);
    if (u.pathname === '/rest/v1/pedidos') {
      if (q.method === 'PATCH') { const p = E.pedidos.find((x) => `eq.${x.id}` === u.searchParams.get('id')); Object.assign(p, b); return di(200, [{ id: p.id, estado: p.estado, pagado: p.pagado }]); }
      return di(200, E.permiso ? E.pedidos : []);
    }
    di(404, {});
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => { E.api = `http://127.0.0.1:${srv.address().port}`; E.srv = srv; r(E); }));
}
const nav = await requiere('puppeteer-core').launch({ executablePath: process.env.CHROME, headless: true, args: ['--no-sandbox', '--lang=es-ES'] });
async function abre(E, url, { ancho = 390, rapido = 1 } = {}) {
  const p = await (await nav.createBrowserContext()).newPage(); p.setDefaultTimeout(8000); p.errores = []; p.dicho = []; p.fuera = [];
  await p.setBypassCSP(true); await p.setViewport({ width: ancho, height: 844 }); await p.setRequestInterception(true);
  p.on('request', (r) => { const u = r.url();
    if (/\/conexion\.js/.test(u)) return r.respond({ status: 200, contentType: 'text/javascript', body: `window.MC_CONEXION={modo:'supabase',canal:'x',supabase:{url:'${E.api}',clave:'anon'},web:'${BASE}/WEB_mentacanela/'};` });
    if (!u.startsWith(BASE) && !u.startsWith(E.api) && !/^(data|blob):/.test(u)) { p.fuera.push(u); return r.abort(); } r.continue(); });
  p.on('pageerror', (e) => p.errores.push(String(e.message || e))); p.on('console', (m) => p.dicho.push(m.text())); p.on('dialog', (d) => d.accept().catch(() => {}));
  await p.evaluateOnNewDocument((n) => { let mc; Object.defineProperty(window, 'MC', { configurable: true, get: () => mc, set: (v) => { mc = v; if (/WEB_mentacanela\//.test(location.pathname)) v.fijaReloj(Date.parse('2026-12-16T09:00:00Z')); } });
    const real = Date.now.bind(Date); Date.now = () => real() + Number(sessionStorage.getItem('salto') || 0); if (n > 1) { const si = window.setInterval.bind(window); window.setInterval = (f, ms, ...a) => si(f, ms >= 5000 ? ms / n : ms, ...a); } }, rapido);
  await p.goto(url, { waitUntil: 'load' }); await espera(400); return p;
}
const vista = (p) => p.evaluate(() => ['config', 'demo', 'entrar', 'alta', 'codigo', 'nopermiso', 'app'].filter((v) => !document.querySelector(`#v-${v}`).hidden).join());
const hasta = async (f, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f().catch(() => false)) return true; await espera(80); } return false; };
async function panel(E) {
  const p = await abre(E, `${BASE}/WEB_mentacanela-panel/`, { ancho: 1280, rapido: 15 });
  await hasta(async () => await vista(p) === 'entrar'); await p.evaluate((c) => { document.querySelector('#e-correo').value = 'barra@ejemplo.es'; document.querySelector('#e-clave').value = c; document.querySelector('#f-entrar button[type=submit]').click(); }, CLAVE);
  await hasta(async () => await vista(p) === 'codigo'); await p.$eval('#c-codigo', (e) => { e.value = '123456'; e.dispatchEvent(new Event('input', { bubbles: true })); }); if (!await hasta(async () => await vista(p) === 'app')) throw new Error(`no entra al panel: ${await vista(p)}`); await espera(400); return p;
}
const guardado = (p) => p.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
const limpio = (g) => !/refresco-secreto|access_token|eyJ|nota-secreta|Red Velvet.{0,40}cant/.test(g);

async function carta() {
  for (const falla of ['corte', '500', '503', '429', 'html', 'vacio', 'objeto', 'nulo', 'medias', 'guarda-500', 'guarda-html', 'guarda-vacio', 'guarda-medias']) {
    const E = await servidor(); const p = await abre(E, `${BASE}/WEB_mentacanela/?mesa=4#k=${'a'.repeat(32)}`);
    const envia = () => p.evaluate(() => { if (!document.querySelector('#pedido').open) window.MCWeb.abrePedido(); document.querySelector('#pagos input[value="efectivo"]').click(); document.querySelector('#pedidoEnviar').click(); });
    const est = () => p.evaluate(() => ({ conf: document.querySelector('#confirmacion').open, cod: document.querySelector('#okCodigo').textContent, err: document.querySelector('#pedidoError').hidden ? '' : document.querySelector('#pedidoError').textContent, b: document.querySelector('#pedidoEnviar').disabled, carro: window.MCWeb.carro().length }));
    await p.evaluate(() => { const x = window.MC.platos(window.MCWeb.F()).find((y) => !(y.grupos || []).length && !y.agotado); window.MCWeb.anadeLinea({ id: x.id, cant: 1, sel: {}, nota: '' }); });
    E.falla = falla; await envia(); await hasta(async () => { const x = await est(); return x.conf || (x.err && !x.b); }, 5000); const a = await est(); E.falla = ''; if (!a.conf) { await espera(100); await envia(); await hasta(async () => (await est()).conf, 5000); } const b = await est();
    ok(!a.conf && a.err && !/relation|10\.0\.0|undefined|JSON/.test(a.err) && !a.b && a.carro === 1 && b.conf && /^[A-Z0-9]{5}$/.test(b.cod.trim()) && E.pedidos.length === 1 && !p.errores.length, `carta · ${falla}: no lo da por enviado, lo explica sin detalles internos y al repetir entra una vez`, JSON.stringify([a, b, E.pedidos.length, p.errores[0]]));
    await p.browserContext().close(); E.srv.close(); E.srv.closeAllConnections();
  }
}
async function panelCaidas(fallas) {
  const E = await servidor(); E.mete(); const p = await panel(E); const n = () => p.$$eval('.comanda', (v) => v.length); const con = () => p.$eval('#conexion', (e) => e.dataset.ok);
  ok(await vista(p) === 'app' && await n() === 1, 'panel · entra con la librería real y ve el pedido', await vista(p));
  for (const falla of fallas) {
    const antes = await n(); E.falla = falla; const avisa = await hasta(async () => await con() === 'no', 25000); const siguen = await n();
    let mentira = false; { const id = await p.$eval('#l-nuevo .comanda', (e) => e.dataset.id); await p.evaluate(() => document.querySelector('#l-nuevo .com-acciones button').click()); const libre = await hasta(async () => !await p.$eval(`#l-nuevo .comanda[data-id="${id}"] .com-acciones button`, (b) => b.disabled), 14000); mentira = !libre || !await p.$(`#l-nuevo .comanda[data-id="${id}"]`); }
    E.mete(); E.falla = ''; const vuelve = await hasta(async () => await n() === antes + 1 && await con() === 'si', 16000);
    ok(avisa && siguen === antes && !mentira && vuelve && await vista(p) === 'app', `panel · ${falla}: avisa, no pierde pedidos ni miente al tocar, y al volver aparece lo que entró`, JSON.stringify({ avisa, siguen, antes, mentira, vuelve, v: await vista(p), n: await n() }));
  }
  E.falla = '503'; await p.reload({ waitUntil: 'load' }); await espera(700); const v1 = await vista(p), t1 = await p.$eval('#m-entrar', (e) => e.textContent); E.falla = '';
  ok(v1 === 'entrar' && /No hay conexión/.test(t1) && await hasta(async () => await vista(p) === 'app', 9000), 'panel · recargar con el servidor caído: lo dice, no echa a nadie y entra solo al volver', JSON.stringify([v1, t1, await vista(p)]));
  ok(!p.errores.length, 'panel · sin errores de JavaScript en las caídas', p.errores.slice(0, 2).join(' | ')); await p.browserContext().close(); E.srv.close(); E.srv.closeAllConnections();
}
async function confidencial() {
  for (const [t, falla] of [['con red', ''], ['sin red', 'corte'], ['con el servidor caído', '500']]) {
    const E = await servidor(); E.mete(); const p = await panel(E); const dentro = await guardado(p);
    if (!falla) { ok(!/nota-secreta/.test(dentro) && !dentro.includes(CLAVE), 'dentro del panel · ni pedidos ni contraseña se guardan en el aparato', dentro.slice(0, 300));
      ok(!E.urls.some((u) => /nota-secreta|contrase|eyJ|123456/.test(decodeURIComponent(u))) && !p.dicho.some((x) => /nota-secreta|eyJ|refresco/.test(x)) && !p.fuera.length, 'dentro del panel · nada sensible en direcciones, consola ni hacia otros sitios', JSON.stringify(p.fuera.slice(0, 2))); }
    E.falla = falla; await p.evaluate(() => document.querySelector('#v-app [data-salir]').click()); await hasta(async () => await vista(p) === 'entrar', 15000); await espera(300);
    E.falla = ''; const g = await guardado(p); await p.reload({ waitUntil: 'load' }); await espera(700); const v = await vista(p); const html = await p.content();
    ok(v === 'entrar' && limpio(g) && !html.includes(NOTA), `salir ${t} · la sesión se cierra de verdad y no queda nada en el aparato`, JSON.stringify([v, limpio(g), html.includes(NOTA)])); await p.browserContext().close(); E.srv.close(); E.srv.closeAllConnections();
  }
  { const E = await servidor(); E.mete(); const p = await panel(E); E.falla = 'corte'; await p.evaluate(() => sessionStorage.setItem('salto', String(31 * 60e3))); await hasta(async () => await vista(p) === 'entrar', 15000); const g = await guardado(p); E.falla = ''; await p.reload({ waitUntil: 'load' }); await espera(700);
    ok(await vista(p) === 'entrar' && limpio(g), 'inactividad sin red · a los 30 minutos también se cierra', await vista(p)); await p.browserContext().close(); E.srv.close(); E.srv.closeAllConnections(); }
  { const E = await servidor(); E.mete(); const p = await panel(E); E.permiso = false; const f = await hasta(async () => ['entrar', 'nopermiso'].includes(await vista(p)), 9000); await espera(300); ok(f && !(await p.content()).includes(NOTA) && limpio(await guardado(p)), 'si se le quita el permiso, los pedidos desaparecen de su pantalla'); await p.browserContext().close(); E.srv.close(); E.srv.closeAllConnections(); }
  { const E = await servidor(); E.mete({ creado: new Date(Date.now() - 11.9 * 3600e3).toISOString() }); const p = await panel(E); const a = await p.$$eval('.comanda', (v) => v.length); E.pedidos = []; await p.evaluate(() => { sessionStorage.setItem('mc-panel-fija', '1'); sessionStorage.setItem('salto', String(3600e3)); }); await espera(4000);
    ok(a === 1 && await vista(p) === 'app' && !(await p.content()).includes(NOTA) && await p.evaluate(() => window.MCPanel.pedidos.size) === 0, 'pantalla siempre abierta · los pedidos de más de 12 horas se quitan, con sus notas', JSON.stringify([a, await vista(p)])); await p.browserContext().close(); E.srv.close(); E.srv.closeAllConnections(); }
}
await Promise.all([carta, () => panelCaidas(['corte', '500', 'objeto', 'nulo']), () => panelCaidas(['503', 'html', 'vacio']), () => panelCaidas(['cuelga']), confidencial].map((f) => f().catch((e) => { mal++; console.log(`  ✗ ${e.stack}`); })));
console.log(`${bien} bien, ${mal} mal`); nav.process()?.kill(); process.exit(mal ? 1 : 0);
