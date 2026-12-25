// ¿Se puede abrir la versión real a clientes? Repasa las dos webs y el Supabase del local con la clave pública, como un extraño.
//   node pruebas/antes-de-abrir.mjs      (con la carpeta de la web al lado; no crea ni cambia nada)
// En la demo tiene que decir que NO. Lo que ve una persona (contrato, alérgenos, permisos) va en la ficha de revisión.
import { spawnSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import { fileURLToPath } from 'node:url';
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

const robots = cs[1].supabase?.captcha || '', csp = lee(PANEL, 'index.html');
ok(robots && !/^[123]x0{8}/.test(robots) && /script-src[^;"]*https:\/\/challenges\.cloudflare\.com/.test(csp) && /frame-src https:\/\/challenges\.cloudflare\.com/.test(csp), 'el panel lleva la protección contra robots al entrar', robots ? 'es la clave de pruebas o falta en la CSP' : 'sin rellenar');
{ const r = spawnSync(process.execPath, [path.join(PANEL, 'pruebas/al-dia.mjs')], { encoding: 'utf8' }); ok(r.status === 0, 'las librerías son las originales y no tienen fallos conocidos', (r.stdout || '').split('\n').find((x) => x.includes('✗')) || 'mira pruebas/al-dia.mjs'); }

console.log('El Supabase del local, visto por un extraño:');
if (ok(!!url && !!clave, 'está configurado')) {
  const H = { apikey: clave, Authorization: `Bearer ${clave}`, 'Content-Type': 'application/json' };
  const a = await (await pide(`${url}/auth/v1/settings`, { headers: H })).json(); ok(a?.disable_signup === true, 'nadie puede crearse una cuenta por su cuenta', 'apaga «Allow new users to sign up»');
  for (const t of ['pedidos', 'admins', 'mesas_claves', 'registro', 'carta_historial', 'pagos', 'pasarela']) { const r = await pide(`${url}/rest/v1/${t}?select=*&limit=1`, { headers: H }); const f = r.ok ? await r.json() : null; ok([401, 403].includes(r.status) || (Array.isArray(f) && !f.length), `no puede leer ${t}`, r.ok ? 'SE LEE' : `responde ${r.status}`); }
  for (const [f, b] of [['pago_abre', { p_id: crypto.randomUUID(), p_token: crypto.randomUUID() }], ['pago_prueba', { p_numero: '1' }]]) { const r = await pide(`${url}/rest/v1/rpc/${f}`, { method: 'POST', headers: H, body: JSON.stringify(b) }); ok([401, 403, 404].includes(r.status), `no puede usar ${f}()`, `responde ${r.status}`); }
  for (const f of ['copia', 'limpieza']) { const r = await pide(`${url}/rest/v1/rpc/${f}`, { method: 'POST', headers: H, body: '{}' }); ok([401, 403, 404].includes(r.status), `no puede usar ${f}()`, `responde ${r.status}`); }
  const r = await pide(`${url}/rest/v1/rpc/crear_pedido`, { method: 'POST', headers: H, body: JSON.stringify({ p_mesa: '1', p_pago: 'efectivo', p_nota: '', p_lineas: [] }) }); const t = await r.text(); // sin clave y sin productos: no puede crear nada
  ok(!r.ok && /QR|cerrados/.test(t), 'no puede pedir sin el QR de la mesa', t.slice(0, 120));
  // entrar con un correo inventado y sin la prueba contra robots: el servidor lo tiene que parar antes de mirar la contraseña
  const x = await pide(`${url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: H, body: JSON.stringify({ email: 'nadie@ejemplo.invalid', password: 'inventada-para-comprobar' }) }); const tx = await x.text(); ok(!x.ok && /captcha/i.test(tx), 'nadie puede probar contraseñas con un programa', `apagado en Authentication → Attack Protection (responde ${x.status})`);
  const q = await pide(`${url}/graphql/v1`, { method: 'POST', headers: H, body: '{"query":"{__typename}"}' }); const tq = await q.text(); ok(!/"__typename"\s*:/.test(tq), 'GraphQL está apagado (no se usa)', 'vuelve a ejecutar instalar.sql o quita pg_graphql en Database → Extensions');
  const c = await pide(`${url}/rest/v1/carta?select=datos&limit=1`, { headers: H }); const d = c.ok ? await c.json() : []; ok(!!d?.[0]?.datos, 'la carta se puede leer', `responde ${c.status}`);
  // el pago con el móvil: o apagado del todo, o de verdad (con la clave de pruebas nadie paga y el pedido llegaría como pagado)
  const g = await (await pide(`${url}/rest/v1/rpc/pasarela_estado`, { method: 'POST', headers: H, body: '{}' })).json(), movil = !!d?.[0]?.datos?.pagos?.movil;
  ok(typeof g?.activa === 'boolean' && !(g.activa && g.prueba), 'la pasarela no está abierta en modo de pruebas', g ? 'pon prueba = false en la tabla pasarela, o apágala' : 'vuelve a ejecutar instalar.sql');
  if (movil) {
    ok(g?.activa === true, 'la carta ofrece pagar con el móvil y la pasarela está activa', 'actívala o quita «Con el móvil» en Ajustes');
    ok(/form-action[^;"]*https:\/\/sis\.redsys\.es/.test(lee(WEB, 'index.html')), 'la carta puede ir a la página del banco'); ok(/Redsys|pasarela del banco/i.test(lee(WEB, 'privacidad.html')), 'la privacidad de la carta cuenta el pago con tarjeta');
    const v = await pide(`${url}/functions/v1/pago/aviso`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'Ds_Signature=inventada' }); ok(v.status === 400, 'la función «pago» está publicada, admite al banco y rechaza un aviso inventado', `responde ${v.status}`);
  }
}
console.log(mal ? `\nNO SE PUEDE ABRIR: ${mal} puntos por resolver` : '\nLo automático está bien. Falta lo que ve una persona: ficha de revisión, contrato, alérgenos y precios.'); process.exitCode = mal ? 1 : 0;
