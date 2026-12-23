// ¿Se puede abrir la versión real a clientes? Repasa las dos webs y el Supabase del local con la clave pública, como un extraño.
//   node pruebas/antes-de-abrir.mjs      (con la carpeta de la web al lado; no crea ni cambia nada)
// En la demo tiene que decir que NO. Lo que ve una persona (contrato, alérgenos, permisos) va en la ficha de revisión.
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import { fileURLToPath } from 'node:url';
const PANEL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), WEB = path.join(PANEL, '..', 'WEB_mentacanela');
let mal = 0; const ok = (c, t, x = '') => { if (!c) mal++; console.log(`  ${c ? '✓' : '✗'} ${t}${c || !x ? '' : ` → ${x}`}`); return c; };
const lee = (r, f) => fs.readFileSync(path.join(r, f), 'utf8'); const pide = (u, o = {}) => fetch(u, { ...o, signal: AbortSignal.timeout(15000) }).catch((e) => ({ ok: false, status: 0, headers: new Headers(), text: async () => e.message, json: async () => null }));
const conexion = (r) => { const c = { window: {} }; vm.runInNewContext(lee(r, 'conexion.js'), c); return c.window.MC_CONEXION; };

const cs = [conexion(WEB), conexion(PANEL)]; const { url = '', clave = '' } = cs[1].supabase || {};
console.log('Las dos webs:');
ok(cs.every((c) => c.modo === 'supabase'), 'están en modo real («supabase»)', cs.map((c) => c.modo).join(' y '));
ok(url && cs.every((c) => c.supabase?.url === url && c.supabase?.clave === clave), 'van al mismo proyecto de Supabase', url ? 'distinto en cada una' : 'sin rellenar');
let rol = ''; try { rol = JSON.parse(Buffer.from(clave.split('.')[1], 'base64url')).role; } catch (_) { rol = clave.startsWith('sb_publishable_') ? 'anon' : ''; }
ok(rol === 'anon', 'la clave es la pública (anon), no la de servicio', rol || 'no se reconoce');
for (const [n, r] of [['carta', WEB], ['panel', PANEL]]) {
  const con = (lee(r, 'index.html').match(/connect-src([^;"]*)/) || [])[1] || ''; ok(url && con.includes(url) && !con.includes('pcoylwdfytixtczsryol'), `${n}: solo puede conectarse al Supabase del local`, con.trim());
  const p = lee(r, 'privacidad.html'); const huecos = p.match(/\[[A-ZÁÉÍÓÚÑ][^\]]*\]/g) || [];
  ok(!huecos.length && !/demostraci[oó]n/i.test(p), `${n}: la privacidad es la del local y está rellena`, huecos.length ? `faltan ${huecos.length} datos` : 'es la de la demostración');
  ok(/NIF/.test(p) && /mailto:|@/.test(p), `${n}: la privacidad dice quién es el titular y cómo escribirle`);
}
const w = cs[0].web || cs[1].web || 'https://impactwere.com/mentacanela/'; ok(new URL(w).host !== 'impactwere.com', 'tiene dirección propia, separada de las demás demos', new URL(w).host);
for (const u of [w, w.replace(/\/$/, '-panel/')]) { const r = await pide(u.replace('https:', 'http:'), { redirect: 'manual' }); ok(r.status === 301 && /^https:/.test(r.headers.get('location') || ''), `${u} obliga a usar HTTPS`, `responde ${r.status}`); }

console.log('El Supabase del local, visto por un extraño:');
if (ok(!!url && !!clave, 'está configurado')) {
  const H = { apikey: clave, Authorization: `Bearer ${clave}`, 'Content-Type': 'application/json' };
  const a = await (await pide(`${url}/auth/v1/settings`, { headers: H })).json(); ok(a?.disable_signup === true, 'nadie puede crearse una cuenta por su cuenta', 'apaga «Allow new users to sign up»');
  for (const t of ['pedidos', 'admins', 'mesas_claves', 'registro', 'carta_historial']) { const r = await pide(`${url}/rest/v1/${t}?select=*&limit=1`, { headers: H }); const f = r.ok ? await r.json() : null; ok([401, 403].includes(r.status) || (Array.isArray(f) && !f.length), `no puede leer ${t}`, r.ok ? 'SE LEE' : `responde ${r.status}`); }
  for (const f of ['copia', 'limpieza']) { const r = await pide(`${url}/rest/v1/rpc/${f}`, { method: 'POST', headers: H, body: '{}' }); ok([401, 403, 404].includes(r.status), `no puede usar ${f}()`, `responde ${r.status}`); }
  const r = await pide(`${url}/rest/v1/rpc/crear_pedido`, { method: 'POST', headers: H, body: JSON.stringify({ p_mesa: '1', p_pago: 'efectivo', p_nota: '', p_lineas: [] }) }); const t = await r.text(); // sin clave y sin productos: no puede crear nada
  ok(!r.ok && /QR|cerrados/.test(t), 'no puede pedir sin el QR de la mesa', t.slice(0, 120));
  const c = await pide(`${url}/rest/v1/carta?select=datos&limit=1`, { headers: H }); const d = c.ok ? await c.json() : []; ok(!!d?.[0]?.datos, 'la carta se puede leer', `responde ${c.status}`);
}
console.log(mal ? `\nNO SE PUEDE ABRIR: ${mal} puntos por resolver` : '\nLo automático está bien. Falta lo que ve una persona: ficha de revisión, contrato, alérgenos y precios.'); process.exitCode = mal ? 1 : 0;
