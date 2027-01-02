// Servidor de mentira con la forma de Supabase, y funciones comunes de caidas.mjs, aguante.mjs y hacker.mjs. Falla como se le pida (E.falla).
import http from 'node:http';
import { requiere, espera } from './barrido.mjs';

export const BASE = (process.argv[2] || 'http://127.0.0.1:8796').replace(/\/$/, '');
export const cuenta = { bien: 0, mal: 0 };
export const ok = (c, t, x = '') => { if (c) { cuenta.bien++; console.log(`  ✓ ${t}`); } else { cuenta.mal++; console.log(`  ✗ ${t} ${x}`); } };
export const NOTA = 'nota-secreta-alergia', CLAVE = 'contraseña-inventada';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

export function servidor() { // cada escenario tiene el suyo: así van a la vez sin molestarse
  const E = { falla: '', pedidos: [], urls: [], permiso: true, salidas: 0, vida: 3600, renovadas: 0, renueva: true, correos: [], clave: CLAVE, ajenas: 0, cambios: [], cierra: [] };
  const jwt = (aal) => { const t = Math.floor(Date.now() / 1000); return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: '11111111-1111-4111-8111-111111111111', email: 'barra@ejemplo.es', role: 'authenticated', aal, amr: [{ method: 'password', timestamp: t }, ...(aal === 'aal2' ? [{ method: 'totp', timestamp: t }] : [])], session_id: 's', iat: t, exp: t + E.vida })}.${Buffer.from('firma-inventada!').toString('base64url')}`; };
  const user = { id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated', role: 'authenticated', email: 'barra@ejemplo.es', app_metadata: {}, user_metadata: { clave_propia: '2026-01-01T00:00:00Z' }, created_at: '2026-01-01T00:00:00Z', factors: [{ id: 'f1', factor_type: 'totp', status: 'verified', friendly_name: 'x', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }] };
  const ses = (aal) => ({ access_token: jwt(aal), refresh_token: 'refresco-secreto', token_type: 'bearer', expires_in: E.vida, expires_at: Math.floor(Date.now() / 1000) + E.vida, user });
  E.user = user; E.mete = (extra = {}) => { const id = crypto.randomUUID(); const p = { id, codigo: `P${String(E.pedidos.length + 1).padStart(4, '0')}`, mesa: '4', pago: 'efectivo', nota: NOTA, lineas: [{ id: 'red-velvet', nombre: 'Red Velvet', cant: 1, importe: 4.5, unidad: 4.5, eleccion: '', nota: '' }], total: 4.5, alcohol: false, estado: 'nuevo', pagado: false, creado: new Date().toISOString(), ...extra }; E.pedidos.push(p); return p; };
  const srv = http.createServer(async (q, s) => {
    const cab = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': '*', 'Content-Type': 'application/json' };
    if (q.method === 'OPTIONS') { s.writeHead(204, cab); return s.end(); }
    let b = ''; for await (const x of q) b += x; try { b = b ? JSON.parse(b) : {}; } catch { b = {}; }
    E.urls.push(q.url); const di = (c, o) => { s.writeHead(c, cab); s.end(typeof o === 'string' ? o : JSON.stringify(o)); }; const u = new URL(q.url, 'http://x');
    const guarda = () => { E.ultimo = b; let p = E.pedidos.find((x) => x.id === b.p_id); const repetido = !!p; if (!p) p = E.mete({ id: b.p_id, total: b.p_total, mesa: b.p_mesa }); return { id: p.id, codigo: p.codigo, token: 't', total: p.total, ...(repetido ? { repetido } : {}) }; };
    if (E.azar && Math.random() < E.azar) { E.falladas = (E.falladas || 0) + 1; E.falla = ['corte', '500', '503', 'html', 'medias', 'guarda-500', 'guarda-html', 'guarda-medias'][Math.floor(Math.random() * 8)]; if (E.falla === 'corte' && u.pathname.endsWith('crear_pedido') && Math.random() < 0.5) guarda(); } else if (E.azar) E.falla = '';
    if (E.falla && (!E.soloEn || u.pathname.endsWith(E.soloEn))) {
      if (E.falla === 'corte') return q.socket.destroy();
      if (E.falla === 'cuelga') return;
      if (E.falla === 'atasca') { s.writeHead(200, { ...cab, 'Content-Length': 500 }); s.write('[{"id":"1","cod'); return; } // empieza a contestar y se queda ahí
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
    if (u.pathname === '/auth/v1/token' && b.email) E.correos.push(b.email);
    if (u.searchParams.get('grant_type') === 'refresh_token') { if (!E.renueva) return di(400, { error_code: 'refresh_token_already_used', msg: 'Invalid Refresh Token: Already Used' }); E.renovadas++; }
    // como Supabase: sin sesión, la tabla no se puede leer; con ella caducada, 401
    if (u.pathname === '/rest/v1/pedidos') { const t = (q.headers.authorization || '').slice(7); let c = {}; try { c = JSON.parse(Buffer.from(t.split('.')[1] || '', 'base64url')); } catch { /* la anon */ } if (c.aal !== 'aal2') return di(401, { code: '42501', message: 'permission denied for table pedidos' }); if (c.exp < Date.now() / 1000) return di(401, { code: 'PGRST301', message: 'JWT expired' }); }
    if (u.pathname === '/auth/v1/user' && q.method === 'PUT') { // como Supabase con «exigir la contraseña actual»
      if (b.current_password !== E.clave) return di(400, { error_code: 'current_password_mismatch', msg: 'Current password is incorrect' });
      if (E.filtrada === b.password) return di(422, { error_code: 'weak_password', msg: 'Password is known to be weak', weak_password: { reasons: ['pwned'] } });
      E.clave = b.password; E.cambios.push(b); Object.assign(user.user_metadata, b.data); return di(200, user); }
    if (u.pathname === '/auth/v1/token') return b.password === E.clave || u.searchParams.get('grant_type') === 'refresh_token' ? di(200, ses(u.searchParams.get('grant_type') === 'refresh_token' ? 'aal2' : 'aal1')) : di(400, { error_code: 'invalid_credentials', msg: 'x' });
    if (u.pathname === '/auth/v1/user') return di(200, user);
    if (/\/challenge$/.test(u.pathname)) return di(200, { id: 'c', type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 });
    if (/\/verify$/.test(u.pathname)) return b.code === '123456' ? di(200, ses('aal2')) : di(422, { error_code: 'mfa_verification_failed', msg: 'x' });
    if (u.pathname === '/auth/v1/logout') { E.salidas++; E.cierra.push(u.searchParams.get('scope')); s.writeHead(204, cab); return s.end(); }
    if (u.pathname === '/rest/v1/rpc/es_admin') return di(200, E.permiso ? 'true' : 'false');
    if (u.pathname === '/rest/v1/rpc/es_encargado') return di(200, E.camarero ? 'false' : 'true');
    if (u.pathname === '/rest/v1/rpc/pasarela_estado') return di(200, E.pasarela || { activa: false, prueba: true });
    if (u.pathname === '/rest/v1/pagos') return di(200, (E.pagos || []).filter((x) => x.estado === 'devolver'));
    if (u.pathname === '/rest/v1/rpc/pago_devuelto') { if (E.camarero) return di(400, { code: 'P0001', message: 'Eso lo tiene que hacer un encargado' }); E.pagos.find((x) => x.numero === b.p_numero).estado = 'devuelto'; return di(200, 'true'); }
    if (u.pathname === '/rest/v1/rpc/registra_entrada') return di(200, String(E.ajenas));
    if (u.pathname === '/rest/v1/rpc/crear_pedido' && E.rechaza) return di(400, { code: 'P0001', message: E.rechaza });
    if (u.pathname === '/rest/v1/rpc/crear_pedido' && E.lento) { setTimeout(() => di(200, guarda()), E.lento); return; }
    if (u.pathname === '/rest/v1/rpc/crear_pedido') return di(200, guarda());
    if (u.pathname === '/rest/v1/mesas_claves') return di(200, [...Array(12).keys()].map((i) => ({ mesa: String(i + 1), clave: `clave${i + 1}` })).concat({ mesa: 'barra', clave: 'clavebarra' }));
    if (u.pathname === '/rest/v1/carta' && q.method === 'PATCH') {
      if (E.antesDeGuardar) await E.antesDeGuardar(); const v = u.searchParams.get('parche->>ver'), hay = (E.parche || {}).ver; if (v !== (hay ? `eq.${hay}` : 'is.null')) return di(200, []);
      E.parche = b.parche; E.datos = b.datos; return di(200, [{ id: 1 }]);
    }
    if (u.pathname === '/rest/v1/carta') return di(200, E.datos ? [{ datos: E.datos, parche: E.parche || {} }] : []);
    if (u.pathname === '/rest/v1/pedidos') {
      if (q.method === 'PATCH') { const p = E.pedidos.find((x) => `eq.${x.id}` === u.searchParams.get('id')); const no = E.alCambiar && E.alCambiar(p, b); if (no) return di(400, { code: 'P0001', message: no }); Object.assign(p, b); return di(200, [{ id: p.id, estado: p.estado, pagado: p.pagado, pago: p.pago, pago_metodo: p.pago_metodo || null, pago_aut: p.pago_aut || null, pago_prueba: !!p.pago_prueba }]); }
      return di(200, E.permiso ? E.pedidos : []);
    }
    di(404, {});
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => { E.api = `http://127.0.0.1:${srv.address().port}`; E.srv = srv; r(E); }));
}
export const navegador = (idioma) => requiere('puppeteer-core').launch({ executablePath: process.env.CHROME, headless: true, args: ['--no-sandbox', `--lang=${idioma}`] });
export const nav = await navegador('es-ES');
export async function abre(E, url, { ancho = 390, rapido = 1 } = {}) {
  const p = await (await nav.createBrowserContext()).newPage(); p.setDefaultTimeout(8000); p.setDefaultNavigationTimeout(45000); p.errores = []; p.dicho = []; p.fuera = [];
  await p.setBypassCSP(true); await p.setViewport({ width: ancho, height: 844 }); await p.setRequestInterception(true);
  p.on('request', (r) => { const u = r.url();
    if (/\/conexion\.js/.test(u)) return r.respond({ status: 200, contentType: 'text/javascript', body: `window.MC_CONEXION={modo:'supabase',canal:'x',supabase:{url:'${E.api}',clave:'anon'},web:'${BASE}/WEB_mentacanela/'};` });
    if (!u.startsWith(BASE) && !u.startsWith(E.api) && !/^(data|blob):/.test(u)) { p.fuera.push(u); return r.abort(); } r.continue(); });
  p.on('pageerror', (e) => p.errores.push(String(e.message || e))); p.on('console', (m) => p.dicho.push(m.text())); p.on('dialog', (d) => d.accept().catch(() => {}));
  await p.evaluateOnNewDocument((n) => { let mc; Object.defineProperty(window, 'MC', { configurable: true, get: () => mc, set: (v) => { mc = v; if (/WEB_mentacanela\//.test(location.pathname)) v.fijaReloj(Date.parse('2026-12-16T09:00:00Z')); } });
    const real = Date.now.bind(Date); Date.now = () => real() + Number(sessionStorage.getItem('salto') || 0); if (n > 1) { const si = window.setInterval.bind(window); window.setInterval = (f, ms, ...a) => si(f, ms >= 5000 ? ms / n : ms, ...a); } }, rapido);
  await p.goto(url, { waitUntil: 'load' }); await espera(400); return p;
}
export const vista = (p) => p.evaluate(() => ['config', 'entrar', 'alta', 'codigo', 'clave', 'nopermiso', 'app'].filter((v) => !document.querySelector(`#v-${v}`).hidden).join());
export const hasta = async (f, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f().catch(() => false)) return true; await espera(80); } return false; };
export async function panel(E) {
  const p = await abre(E, `${BASE}/WEB_mentacanela-panel/`, { ancho: 1280, rapido: 15 });
  await hasta(async () => await vista(p) === 'entrar', 25000); await p.evaluate((c) => { document.querySelector('#e-correo').value = 'barra@ejemplo.es'; document.querySelector('#e-clave').value = c; document.querySelector('#f-entrar button[type=submit]').click(); }, CLAVE);
  await hasta(async () => await vista(p) === 'codigo', 25000); const t0 = Date.now(); await p.$eval('#c-codigo', (e) => { e.value = '123456'; e.dispatchEvent(new Event('input', { bubbles: true })); }); if (!await hasta(async () => await vista(p) === 'app', 25000)) throw new Error(`no entra al panel: ${await vista(p)} ${await p.$eval('#m-codigo', (e) => e.textContent)}`); if (Date.now() - t0 > 4000) console.log(`  (entrar ha tardado ${Date.now() - t0} ms: el ordenador va cargado)`); await espera(400); return p;
}
