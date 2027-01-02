// Prueba supabase/instalar.sql en un PostgreSQL de verdad (PGlite, en memoria), con «anon», «authenticated» y auth.jwt()
// imitados como en Supabase. Comprueba permisos (RLS y columnas), el cálculo de precios del servidor (y que coincide con
// el del navegador, nucleo.js), mesas, formas de pago, sesión, registro, limpieza y frenos a abusos.
//   npm install @electric-sql/pglite@0.3 en una carpeta aparte y:  PGLITE=<esa carpeta> node pruebas/supabase.mjs
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.join(AQUI, '..');
const PG = process.env.PGLITE; if (!PG) { console.error('Falta PGLITE=<carpeta con @electric-sql/pglite instalado>'); process.exit(2); }
const { PGlite } = await import(pathToFileURL(path.join(PG, 'node_modules/@electric-sql/pglite/dist/index.js')));
const { pgcrypto } = await import(pathToFileURL(path.join(PG, 'node_modules/@electric-sql/pglite/dist/contrib/pgcrypto.js')));
const req = createRequire(import.meta.url);
const MC = req(path.join(RAIZ, 'nucleo.js'));
const leeFicha = () => { const t = fs.readFileSync(path.join(RAIZ, 'ficha.js'), 'utf8'); return JSON.parse(t.slice(t.indexOf('=') + 1).trim().replace(/;\s*$/, '')); };
const F = leeFicha();

let bien = 0, mal = 0;
const ok = (c, t, x = '') => { if (c) { bien++; console.log(`  ✓ ${t}`); } else { mal++; console.log(`  ✗ ${t} ${x}`); } };
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  grant usage on schema auth to anon, authenticated; grant execute on function auth.jwt() to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;      -- Supabase da estos permisos por defecto:
  alter default privileges in schema public grant execute on functions to anon, authenticated; -- instalar.sql tiene que quitarlos`);
const instalar = fs.readFileSync(path.join(RAIZ, 'supabase/instalar.sql'), 'utf8');
await db.exec(instalar);
await db.exec(instalar); // se puede ejecutar dos veces
ok(true, 'instalar.sql se ejecuta (y otra vez encima) sin errores');
await db.exec(fs.readFileSync(path.join(RAIZ, 'supabase/carta-inicial.sql'), 'utf8'));
await db.exec("insert into public.admins (email) values ('encargado@ejemplo.es')");
const K = Object.fromEntries((await db.query('select mesa, clave from public.mesas_claves')).rows.map((x) => [x.mesa, x.clave])); // las claves de los QR

async function como(rol, claims, sql, params = []) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(claims || {})]);
  await db.exec(`set role ${rol}`);
  try { return { filas: (await db.query(sql, params)).rows }; } catch (e) { return { error: e.message }; } finally { await db.exec('reset role'); }
}
const totp = (horas) => [{ method: 'password', timestamp: Math.floor(Date.now() / 1000 - horas * 3600) }, { method: 'totp', timestamp: Math.floor(Date.now() / 1000 - horas * 3600) }];
const anon = (sql, p) => como('anon', { role: 'anon' }, sql, p);
const admin = (sql, p) => como('authenticated', { role: 'authenticated', email: 'encargado@ejemplo.es', aal: 'aal2', amr: totp(1) }, sql, p);
const pide = (mesa, pago, lineas, nota = '', clave = K[mesa] || null) => anon('select public.crear_pedido($1, $2, $3, $4::jsonb, p_clave => $5) as r', [mesa, pago, nota, JSON.stringify(lineas), clave]);
const cafeLeche = (MC.grupo(F, 'tipo-cafe').items.find((i) => /leche/.test(i.id)) || MC.grupo(F, 'tipo-cafe').items[0]).id;

const horario = (tramos) => db.query("update public.carta set datos = jsonb_set(datos, '{horario}', $1::jsonb)", [JSON.stringify(Array.from({ length: 7 }, (_, i) => ({ dia: String(i), tramos })))]);
console.log('Horario:');
{ const en = async (tr, t) => (await db.query("select public.local_abierto(jsonb_build_object('horario', $1::jsonb), $2::timestamptz) as a", [JSON.stringify(Array.from({ length: 7 }, (_, i) => ({ dia: String(i), tramos: i === 2 ? tr : [] }))), t])).rows[0].a;
  // el 16/12/2026 es miércoles (día 2); Madrid = UTC+1
  ok(await en([['09:30', '13:00']], '2026-12-16T08:30:00Z') && !(await en([['09:30', '13:00']], '2026-12-16T08:29:00Z')) && !(await en([['09:30', '13:00']], '2026-12-16T12:00:00Z')), 'abre y cierra a su minuto');
  ok(await en([['18:00', '02:00']], '2026-12-17T00:59:00Z') && !(await en([['18:00', '02:00']], '2026-12-17T01:00:00Z')) && !(await en([['18:00', '02:00']], '2026-12-16T00:30:00Z')), 'el tramo que cruza la medianoche sigue de madrugada, solo al día siguiente');
  ok(await en([['17:00', '00:00']], '2026-12-16T22:59:00Z') && !(await en([], '2026-12-16T12:00:00Z')), 'hasta medianoche, y día cerrado');
  let dif = 0; for (let k = 0; k < 24 * 8; k++) { const t = Date.parse('2026-12-14T00:10:00Z') + k * 3600e3; const s = (await db.query('select public.local_abierto(datos, $1::timestamptz) as a from public.carta', [new Date(t).toISOString()])).rows[0].a; if (s !== MC.estado(F, MC.ahora(t)).abierto) dif++; }
  ok(dif === 0, 'dice lo mismo que la web durante 8 días', dif);
  await horario([]); const c = await pide('4', 'efectivo', [{ id: 'red-velvet', cant: 1 }]); ok(c.error && /cerrados/.test(c.error), 'cerrado: no entra ningún pedido');
  await horario([['00:00', '00:00']]); }
console.log('Pedidos (clave anon):');
let r = await pide('4', 'efectivo', [{ id: 'red-velvet', cant: 2, importe: 0.01, unidad: 0.01 }, { id: 'ginebra', cant: 1, sel: { ginebra: ['hendricks'] } }]);
ok(!r.error && Number(r.filas[0].r.total) === 18, `2 Red Velvet + gin Hendrick's = 18 € (lo que mande el móvil da igual): ${r.error || r.filas[0].r.total}`);
const p1 = r.filas?.[0]?.r;
r = await pide('barra', 'efectivo', [{ id: 'gofre', cant: 1, sel: { 'ingredientes-2': (MC.grupo(F, 'ingredientes-2').items.slice(0, 2)).map((i) => i.id), 'helado-extra': [MC.grupo(F, 'helado-extra').items[0].id] } }]);
ok(!r.error && Number(r.filas[0].r.total) === 5.5, `gofre con 2 ingredientes y helado = 5,50 € en barra: ${r.error || r.filas[0].r.total}`);
r = await pide('4', 'efectivo', [{ id: 'gofre', cant: 1, sel: { 'ingredientes-2': MC.grupo(F, 'ingredientes-2').items.slice(0, 3).map((i) => i.id) } }]);
ok(r.error && /elige/.test(r.error), 'gofre con 3 ingredientes: rechazado');
r = await pide('4', 'efectivo', [{ id: 'ginebra', cant: 1 }]);
ok(r.error && /elige/.test(r.error), 'ginebra sin marca: rechazado');
for (const [m, t] of [['99', 'mesa 99'], ['0', 'mesa 0'], ["1'; drop table pedidos; --", 'mesa con inyección']]) { r = await pide(m, 'efectivo', [{ id: 'red-velvet', cant: 1 }]); ok(r.error && /Mesa/.test(r.error), `${t}: rechazada`); }
r = await pide('4', 'movil', [{ id: 'red-velvet', cant: 1 }]); ok(r.error && /móvil/.test(r.error), 'pago con el móvil: rechazado hasta tener pasarela');
r = await pide('4', 'efectivo', [{ id: 'no-existe', cant: 1 }]); ok(r.error && /no está en la carta/.test(r.error), 'producto inventado: rechazado');
r = await pide('4', 'efectivo', [{ id: 'red-velvet', cant: 50 }]); ok(r.error && /Cantidad/.test(r.error), 'cantidad 50: rechazada');
r = await pide('4', 'efectivo', []); ok(r.error, 'pedido vacío: rechazado');

{ const id = '11111111-2222-4333-8444-555555555555'; const env = (total, i = id) => anon('select public.crear_pedido($1, $2, $3, $4::jsonb, $5::uuid, $6::numeric, $7) as r', ['7', 'efectivo', '', JSON.stringify([{ id: 'red-velvet', cant: 1 }]), i, total, K['7']]);
  const pr = MC.plato(F, 'red-velvet').precio; const a = await env(pr), b = await env(pr);
  ok(!a.error && b.filas?.[0]?.r.codigo === a.filas[0].r.codigo && b.filas[0].r.repetido === true && (await db.query('select count(*)::int as n from public.pedidos where id = $1::uuid', [id])).rows[0].n === 1, 'reintentar el mismo envío no duplica el pedido', a.error);
  const c = await env(pr - 1, '11111111-2222-4333-8444-555555555556'); ok(c.error && /precios han cambiado/.test(c.error), 'si el cliente veía otro precio, se le avisa antes de aceptar', c.error);
  await db.query('delete from public.pedidos where id = $1::uuid', [id]); }

console.log('Clave del QR de cada mesa:');
{ const uno = [{ id: 'red-velvet', cant: 1 }], n = async () => (await db.query('select count(*)::int as n from public.pedidos')).rows[0].n; const antes = await n();
  for (const [t, m, c] of [['sin clave', '4', ''], ['con la clave de otra mesa', '4', K['5']], ['con una clave inventada', '4', 'a'.repeat(32)], ['en la barra sin clave', 'barra', '']]) { r = await pide(m, 'efectivo', uno, '', c); ok(r.error && /escanea el QR/.test(r.error), `${t}: rechazado`, r.error); }
  r = await anon("select public.crear_pedido('4', 'efectivo', '', $1::jsonb) as r", [JSON.stringify(uno)]); ok(r.error && /escanea el QR/.test(r.error) && await n() === antes, 'pidiendo como antes, sin mandar la clave, tampoco entra', r.error);
  ok(Object.keys(K).length === 81 && new Set(Object.values(K)).size === 81, 'las 80 mesas y la barra tienen cada una la suya');
  r = await anon('select * from public.mesas_claves'); ok(r.error && /permission denied/.test(r.error), 'un cliente no puede leer las claves');
  r = await como('authenticated', { role: 'authenticated', email: 'encargado@ejemplo.es', aal: 'aal1' }, 'select * from public.mesas_claves'); ok(!r.error && !r.filas.length, 'ni una cuenta sin el código de 6 cifras');
  r = await admin('select * from public.mesas_claves'); ok(r.filas?.length === 81, 'el panel sí, para imprimir los QR');
  r = await admin("update public.mesas_claves set clave = repeat('a', 32)"); ok(r.error && /permission denied/.test(r.error), 'pero no puede cambiarlas');
  await db.exec(instalar); ok((await db.query("select clave from public.mesas_claves where mesa = '4'")).rows[0].clave === K['4'], 'reinstalar no cambia las claves: los QR impresos siguen valiendo');
  await db.exec("update public.mesas_claves set clave = default where mesa = '10'"); r = await pide('10', 'efectivo', uno); ok(r.error && /escanea el QR/.test(r.error), 'al cambiar la clave de una mesa, su QR viejo deja de valer', r.error); }

console.log('Permisos:');
r = await anon('select * from public.pedidos'); ok(r.error && /permission denied/.test(r.error), 'anon no puede leer pedidos');
r = await anon("insert into public.pedidos (codigo, mesa, pago, lineas, total) values ('X', '1', 'efectivo', '[]', 1)"); ok(r.error && /permission denied/.test(r.error), 'anon no puede escribir pedidos a mano');
r = await anon("update public.carta set datos = '{}'::jsonb"); ok(r.error && /permission denied/.test(r.error), 'anon no puede tocar la carta');
r = await anon('select datos from public.carta'); ok(!r.error && r.filas.length === 1, 'anon sí puede leer la carta');
r = await anon('select public.ver_pedido($1, $2) as v', [p1.id, p1.token]); ok(r.filas?.[0]?.v?.estado === 'nuevo', 'el cliente ve el estado de su pedido con su token');
r = await anon('select public.ver_pedido($1, gen_random_uuid()) as v', [p1.id]); ok(r.filas?.[0]?.v === null, 'con otro token no ve nada');
r = await como('authenticated', { role: 'authenticated', email: 'otro@ejemplo.es', aal: 'aal2', amr: totp(1) }, 'select count(*)::int as n from public.pedidos'); ok(!r.error && r.filas[0].n === 0, 'otra cuenta (sin permiso) no ve pedidos');
r = await como('authenticated', { role: 'authenticated', email: 'encargado@ejemplo.es', aal: 'aal1' }, 'select public.es_admin() as a'); ok(r.filas?.[0]?.a === false, 'el encargado sin el código de 6 cifras (aal1) no es admin');
r = await admin('select public.es_admin() as a, (select count(*)::int from public.pedidos) as n'); ok(r.filas?.[0]?.a === true && r.filas[0].n === 2, 'el encargado con aal2 ve los pedidos');
r = await admin("update public.pedidos set estado = 'preparando', pagado = true where id = $1", [p1.id]); ok(!r.error, 'el panel cambia estado y cobrado');
r = await admin('update public.pedidos set total = 1 where id = $1', [p1.id]); ok(r.error && /permission denied/.test(r.error), 'el panel no puede cambiar el total');
r = await admin("update public.pedidos set lineas = '[]' where id = $1", [p1.id]); ok(r.error && /permission denied/.test(r.error), 'ni las líneas');
r = await anon('select public.ver_pedido($1, $2) as v', [p1.id, p1.token]); ok(r.filas?.[0]?.v?.estado === 'preparando' && r.filas[0].v.pagado === true, 'el cliente ve «preparando» y cobrado');

console.log('Sesión, registro y limpieza:');
const quien = (email, aal, amr) => como('authenticated', { role: 'authenticated', email, aal, amr }, 'select public.es_admin() as a');
r = await quien('encargado@ejemplo.es', 'aal2', totp(15)); ok(r.filas?.[0]?.a === true, 'el código de hace 15 horas aún vale');
r = await quien('encargado@ejemplo.es', 'aal2', totp(17)); ok(r.filas?.[0]?.a === false, 'el de hace 17 horas ya no: hay que volver a escribirlo');
r = await quien('encargado@ejemplo.es', 'aal2', undefined); ok(r.filas?.[0]?.a === false, 'sin la hora del código no entra');
r = await quien('encargado@ejemplo.es', 'aal2', [{ method: 'password', timestamp: Math.floor(Date.now() / 1000) }]); ok(r.filas?.[0]?.a === false, 'solo con contraseña no entra');
r = await admin('select public.registra_entrada() as n'); ok(r.filas?.[0]?.n === 0, 'queda apuntado quién entra, aunque Supabase no tenga su tabla de sesiones', r.error);
{ // la contraseña de alguien, usada desde otro sitio sin llegar al código (tabla como la de Supabase)
  const U = '11111111-1111-4111-8111-111111111111', S = '22222222-2222-4222-8222-222222222222', T = { role: 'authenticated', email: 'encargado@ejemplo.es', aal: 'aal2', amr: totp(1), sub: U, session_id: S };
  await db.exec(`create type auth.aal_level as enum ('aal1', 'aal2', 'aal3'); create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null, created_at timestamptz default now(), aal auth.aal_level, user_agent text, ip inet);
    insert into auth.sessions (id, user_id, aal, ip) values ('${S}', '${U}', 'aal2', '10.0.0.1');
    insert into auth.sessions (user_id, aal, ip, created_at) values ('${U}', 'aal1', '10.0.0.1', now()), ('${U}', 'aal1', '203.0.113.9', now()), ('${U}', 'aal1', '198.51.100.7', now() - interval '6 days'), ('${U}', 'aal1', '203.0.113.9', now() - interval '8 days'), ('${U}', 'aal2', '203.0.113.9', now()), (gen_random_uuid(), 'aal1', '203.0.113.9', now())`);
  r = await como('authenticated', T, 'select public.registra_entrada() as n'); ok(r.filas?.[0]?.n === 2, 'avisa de las veces que han puesto su contraseña desde otro sitio sin el código (no las suyas, ni las viejas, ni las de otros)', JSON.stringify(r));
  ok((await db.query("select detalle from public.registro where que = 'contraseña usada sin código'")).rows[0]?.detalle.veces === 2, 'y queda en el registro');
  r = await como('authenticated', T, 'select * from auth.sessions'); ok(r.error && /permission denied/.test(r.error), 'pero nadie lee las sesiones desde el panel'); await db.exec('drop table auth.sessions; drop type auth.aal_level');
}
r = await como('authenticated', { role: 'authenticated', email: 'otro@ejemplo.es', aal: 'aal2', amr: totp(1) }, 'select public.registra_entrada()'); ok(r.error, 'otra cuenta no puede apuntarse');
const reg = (await db.query('select que, quien, detalle from public.registro order by n')).rows;
ok(reg.some((x) => x.que === 'entra' && x.quien === 'encargado@ejemplo.es') && reg.some((x) => x.que === 'cambia un pedido' && x.detalle.a === 'preparando' && x.detalle.cobrado === true) && reg.some((x) => x.que === 'da permiso'), 'el registro dice quién, qué y cuándo');
for (const t of ['registro', 'carta_historial', 'admins']) { r = await admin(`select * from public.${t}`); ok(r.error && /permission denied/.test(r.error), `desde el panel no se lee ${t}: no lo necesita`); }
r = await admin("insert into public.registro (que) values ('falso')"); ok(r.error && /permission denied/.test(r.error), 'nadie escribe en el registro a mano');
r = await admin('delete from public.registro'); ok(r.error && /permission denied/.test(r.error), 'ni lo borra');
// cuenta de camarero: pedidos y tomar nota, nada más
await db.exec("insert into public.admins (email, rol) values ('camarera@ejemplo.es', 'camarero')"); const camarera = (q) => como('authenticated', { role: 'authenticated', email: 'camarera@ejemplo.es', aal: 'aal2', amr: totp(1) }, q);
r = await camarera('select public.es_admin() as a, public.es_encargado() as e, (select count(*)::int from public.pedidos) as n, (select count(*)::int from public.mesas_claves) as c'); ok(r.filas?.[0]?.a === true && r.filas[0].e === false && r.filas[0].n > 0 && r.filas[0].c > 0, 'un camarero ve los pedidos y puede tomar nota', JSON.stringify(r));
r = await camarera("update public.carta set parche = '{\"ver\": 9}' returning id"); ok(!r.filas?.length, 'pero no puede cambiar la carta ni los precios', JSON.stringify(r));
for (const t of ['registro', 'carta_historial']) { r = await camarera(`select * from public.${t}`); ok(r.error && /permission denied/.test(r.error), `ni ver ${t}`, JSON.stringify(r)); }
r = await camarera("update public.admins set rol = 'encargado'"); ok(r.error && /permission denied/.test(r.error), 'ni ascenderse'); await db.exec("delete from public.admins where email = 'camarera@ejemplo.es'");
r = await admin('select public.es_encargado() as e'); ok(r.filas?.[0]?.e === true, 'el encargado sigue pudiendo todo');
r = await admin("insert into public.admins (email) values ('intruso@ejemplo.es')"); ok(r.error && /permission denied/.test(r.error), 'desde el panel nadie se da permisos');
for (const t of ['registro', 'admins', 'carta_historial', 'pedidos']) { r = await anon(`select * from public.${t}`); ok(r.error && /permission denied/.test(r.error), `anon no puede leer ${t}`); }
for (const f of ['limpieza()', 'es_admin()', 'es_encargado()', 'registra_entrada()']) { r = await anon(`select public.${f}`); ok(r.error && /permission denied/.test(r.error), `anon no puede llamar a ${f}`); }
r = await admin('select public.limpieza()'); ok(r.error && /permission denied/.test(r.error), 'ni el panel puede lanzar la limpieza');
await db.exec("insert into public.pedidos (codigo, mesa, pago, nota, lineas, total, creado) values ('VIEJO', '1', 'efectivo', 'soy alérgico', '[{\"id\":\"a\",\"nota\":\"sin nuez\",\"cant\":2},{\"id\":\"b\",\"nota\":\"\"}]', 5, now() - interval '25 hours'), ('HOYES', '1', 'efectivo', 'con hielo', '[]', 5, now() - interval '2 hours'), ('ANTIG', '1', 'efectivo', '', '[]', 5, now() - interval '91 days'); insert into public.registro (que, cuando) values ('antiguo', now() - interval '181 days')");
await db.exec('select public.limpieza()');
const tras = Object.fromEntries((await db.query("select codigo, nota, lineas from public.pedidos where codigo in ('VIEJO', 'HOYES', 'ANTIG')")).rows.map((x) => [x.codigo, x]));
ok(tras.VIEJO.nota === '' && tras.VIEJO.lineas.length === 2 && tras.VIEJO.lineas[0].nota === '' && tras.VIEJO.lineas[0].cant === 2, 'a las 24 horas se borran las notas y queda el pedido');
ok(tras.HOYES.nota === 'con hielo', 'las notas de hoy siguen'); ok(!tras.ANTIG, 'los pedidos de más de 90 días se borran');
ok((await db.query("select 1 from public.registro where que = 'antiguo'")).rows.length === 0, 'y el registro de más de 180');
await db.exec("delete from public.admins where email = 'encargado@ejemplo.es'");
r = await admin('select count(*)::int as n from public.pedidos'); ok(r.filas?.[0]?.n === 0, 'al quitar a alguien de la lista pierde el acceso en el acto, con la sesión abierta');
await db.exec("insert into public.admins (email) values ('encargado@ejemplo.es')");

console.log('Carta:');
await db.exec('delete from public.carta_historial');
const d = (await admin('select datos from public.carta')).filas[0].datos;
for (const s of d.secciones) for (const p of s.platos) if (p.id === 'red-velvet') p.agotado = true;
r = await admin("update public.carta set datos = $1::jsonb, parche = '{\"ver\":1}'::jsonb where id = 1", [JSON.stringify(d)]); ok(!r.error, 'el panel guarda la carta');
r = await pide('5', 'efectivo', [{ id: 'red-velvet', cant: 1 }]); ok(r.error && /no está disponible/.test(r.error), 'un producto agotado ya no se puede pedir');
r = { filas: (await db.query('select count(*)::int as n from public.carta_historial')).rows }; ok(r.filas[0].n === 1, 'queda la versión anterior en el historial');

console.log('Servidor y navegador calculan lo mismo (P21):');
const candidatos = MC.platos(F).filter((p) => !F.secciones.find((s) => s.id === p.sec)?.soloHasta && p.id !== 'red-velvet');
let iguales = 0, probados = 0, semilla = 7;
const azar = (n) => { semilla = (semilla * 16807) % 2147483647; return semilla % n; };
for (let k = 0; k < 40; k++) {
  const p = candidatos[azar(candidatos.length)]; const sel = {};
  for (const gid of p.grupos || []) {
    const g = MC.grupo(F, gid); const n = g.tipo === 'uno' ? (g.obligatorio ? 1 : azar(2)) : (g.min || 0) + azar(Math.max(1, (g.max || g.items.length) - (g.min || 0)) + 1);
    const ids = [...g.items].sort(() => azar(3) - 1).slice(0, Math.min(n, g.tipo === 'uno' ? 1 : g.max || g.items.length)).map((i) => i.id);
    if (ids.length) sel[gid] = ids;
  }
  const linea = { id: p.id, cant: 1 + azar(3), sel, nota: '' };
  const nav = MC.validaPedido(F, { mesa: 6, pago: 'efectivo', nota: '', lineas: [linea] }, { dia: 2, min: 18 * 60 });
  await db.exec("delete from public.pedidos where mesa = '6'");
  const srv = await pide('6', 'efectivo', [linea]);
  if (!nav.ok && srv.error) continue; // los dos lo rechazan
  probados++;
  if (nav.ok && !srv.error && Math.abs(nav.pedido.total - Number(srv.filas[0].r.total)) < 0.001) iguales++;
  else console.log(`    distinto: ${JSON.stringify(linea)} navegador=${nav.ok ? nav.pedido.total : nav.errores} servidor=${srv.error || srv.filas[0].r.total}`);
}
ok(probados >= 20 && iguales === probados, `${iguales} de ${probados} pedidos al azar con el mismo total`);
{ let mal = 0; for (const v of ['con', 'sin']) { const l = { id: 'sorbete', cant: 1, sel: { 'sabor-sorbete': ['limon'], vodka: [v] } }; await db.exec("delete from public.pedidos where mesa = '6'"); const s = await pide('6', 'efectivo', [l]); const a = (await db.query('select alcohol from public.pedidos where id = $1', [s.filas[0].r.id])).rows[0].alcohol; if (a !== (v === 'con') || MC.validaLinea(F, l).linea.alcohol !== a) mal++; }
  ok(!mal, 'el sorbete con vodka lleva alcohol, y sin vodka no: lo mismo en la web y en el servidor'); }
{ let dif = 0; for (let k = 0; k < 96; k++) { const t = new Date(Date.parse('2026-10-24T22:00:00Z') + k * 15 * 60e3); const s = (await db.query("select public.fuera_de_hora('12:30', $1::timestamptz) as f", [t.toISOString()])).rows[0].f; if (s !== !!MC.fueraDeHora({ soloHasta: '12:30' }, MC.ahora(t))) dif++; if ((await db.query('select public.fuera_de_hora(null, $1::timestamptz) as f', [t.toISOString()])).rows[0].f !== false) dif++; } // lo que no tiene hora se puede pedir siempre, también de madrugada
  ok(!dif, 'los desayunos acaban a la misma hora en la web y en el servidor, también el día que cambia la hora', dif); }

console.log('Lo que ya no tiene vuelta atrás y la carta estropeada:');
{ await db.exec("insert into public.admins (email) values ('encargado@ejemplo.es') on conflict do nothing; delete from public.pedidos"); const uno = [{ id: 'tarta-zanahoria', cant: 1 }], id = '99999999-2222-4333-8444-555555555555';
  const env = () => anon("select public.crear_pedido('3', 'efectivo', '', $1::jsonb, $2::uuid, null, $3) as r", [JSON.stringify(uno), id, K['3']]); const a = await env(); r = await admin("update public.pedidos set estado = 'cancelado' where id = $1 returning id", [id]); ok(!a.error && r.filas?.length === 1, 'la barra anula un pedido', r.error);
  r = await admin("update public.pedidos set estado = 'servido' where id = $1", [id]); ok(/ya está anulado/.test(r.error), 'y si otra persona pulsa «Listo» a la vez, no revive', r.error);
  r = await env(); ok(/ha anulado tu pedido/.test(r.error), 'al cliente que lo reintenta se le dice que está anulado, no que ya lo tienen', JSON.stringify(r));
  const buena = (await admin('select datos from public.carta')).filas[0].datos;
  for (const [t, f] of [['con un suplemento negativo', (c) => { c.grupos['tipo-cafe'].items[0].precio = -1; }], ['con las opciones rotas', (c) => { c.grupos['tipo-cafe'].items = 'x'; }], ['con una hora de desayuno que no existe', (c) => { c.secciones[0].soloHasta = '99:99'; }], ['con un producto con las opciones rotas', (c) => { c.secciones[0].platos[0].grupos = 'x'; }]]) { const c = JSON.parse(JSON.stringify(buena)); f(c); r = await admin('update public.carta set datos = $1::jsonb where id = 1', [JSON.stringify(c)]); ok(/carta_correcta/.test(r.error), `una carta ${t} no se guarda`, r.error); }
  r = await admin('update public.carta set datos = $1::jsonb where id = 1 returning id', [JSON.stringify(buena)]); ok(r.filas?.length === 1, 'la buena sí', r.error); }

console.log('Frenos:');
await db.exec("delete from public.pedidos where mesa = '9'");
let rechazado = null;
for (let k = 0; k < 16; k++) { r = await pide('9', 'efectivo', [{ id: 'tarta-zanahoria', cant: 1 }]); if (r.error) { rechazado = k + 1; break; } }
ok(rechazado === 16, `el pedido 16 de la misma mesa en 10 minutos se frena (${rechazado})`);
{ await db.exec('delete from public.pedidos'); let n = 0; for (let k = 0; k < 61; k++) { r = await pide('barra', 'efectivo', [{ id: 'tarta-zanahoria', cant: 1 }]); if (r.error) break; n++; }
  r = await pide('3', 'efectivo', [{ id: 'tarta-zanahoria', cant: 1 }]); ok(n === 20 && !r.error, `con el QR de la barra nadie deja sin pedir a las mesas (${n} seguidos)`, r.error); }

await db.close();
console.log(`\n${bien} bien, ${mal} mal`);
process.exit(mal ? 1 : 0);
