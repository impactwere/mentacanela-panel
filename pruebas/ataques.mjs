// Ataques a la base de datos real (instalar.sql) en un PostgreSQL local: permisos exactos de cada rol, funciones, y miles de
// pedidos deformes. Nada sale a internet.   PGLITE=<carpeta, como supabase.mjs> node pruebas/ataques.mjs [semilla] [cuántos]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'); const PG = process.env.PGLITE;
const { PGlite } = await import(pathToFileURL(path.join(PG, 'node_modules/@electric-sql/pglite/dist/index.js')));
const { pgcrypto } = await import(pathToFileURL(path.join(PG, 'node_modules/@electric-sql/pglite/dist/contrib/pgcrypto.js')));
const MC = createRequire(import.meta.url)(path.join(RAIZ, 'nucleo.js'));
let sem = Number(process.argv[2] || 1) * 48271 % 2147483647; const N = Number(process.argv[3] || 3000);
const azar = (n) => { sem = (sem * 48271) % 2147483647; return sem % n; }; const uno = (v) => v[azar(v.length)];
let bien = 0, mal = 0; const ok = (c, t, x = '') => { if (c) { bien++; console.log(`  ✓ ${t}`); } else { mal++; console.log(`  ✗ ${t} ${x}`); } };
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`set client_min_messages = error; drop schema if exists public cascade; create schema public; drop schema if exists auth cascade;
  do $$ begin create role anon nologin; exception when duplicate_object then null; end $$; do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
  create schema auth; create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  grant usage on schema auth, public to anon, authenticated; grant execute on function auth.jwt() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated; alter default privileges in schema public grant execute on functions to anon, authenticated; alter default privileges in schema public grant all on sequences to anon, authenticated;`);
for (const f of ['instalar.sql', 'carta-inicial.sql']) await db.exec(fs.readFileSync(path.join(RAIZ, 'supabase', f), 'utf8'));
await db.query("update public.carta set datos = jsonb_set(datos, '{horario}', $1::jsonb)", [JSON.stringify(Array.from({ length: 7 }, () => ({ tramos: [['00:00', '00:00']] })))]);
await db.exec("insert into public.admins (email) values ('jefa@ejemplo.es')");
const K = Object.assign(Object.create(null), Object.fromEntries((await db.query('select mesa, clave from public.mesas_claves')).rows.map((x) => [x.mesa, x.clave]))); // las claves de los QR (sin prototipo: una mesa «__proto__» daba un objeto)
const como = async (rol, claims, sql, ps = []) => { await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(claims)]); await db.exec(`set role ${rol}`); try { return { filas: (await db.query(sql, ps)).rows }; } catch (e) { return { error: e.message }; } finally { await db.exec('reset role'); } };

console.log('Permisos exactos (nada de más):');
const fun = (rol) => db.query(`select p.proname as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prolang <> (select oid from pg_language where lanname = 'c') and has_function_privilege('${rol}', p.oid, 'execute') order by 1`).then((r) => r.rows.map((x) => x.f).join());
ok(await fun('anon') === 'crear_pedido,pago_a_efectivo,pasarela_estado,ver_pedido', 'sin cuenta solo se puede pedir, ver el propio pedido y pasarlo a efectivo', await fun('anon'));
ok(await fun('authenticated') === 'carta_correcta,crear_pedido,es_admin,es_encargado,pago_a_efectivo,pago_devuelto,pasarela_estado,registra_entrada,ver_pedido', 'con cuenta, además, solo entrar y apuntar una devolución', await fun('authenticated'));
const tab = (rol) => db.query(`select c.relname || ':' || string_agg(p, '+' order by p) as t from pg_class c join pg_namespace n on n.oid = c.relnamespace, unnest(array['select', 'insert', 'update', 'delete', 'truncate']) p where n.nspname = 'public' and c.relkind = 'r' and has_table_privilege('${rol}', c.oid, p) group by c.relname order by 1`).then((r) => r.rows.map((x) => x.t).join());
ok(await tab('anon') === '' && !(await como('anon', { role: 'anon' }, 'select id, datos, actualizado from public.carta')).error && /denied/.test((await como('anon', { role: 'anon' }, 'select parche from public.carta')).error || ''), 'sin cuenta solo se lee la carta, sin los apuntes del panel', await tab('anon'));
ok(await tab('authenticated') === 'carta:select+update,mesas_claves:select,pagos:select,pedidos:select', 'con cuenta: leer y cambiar la carta; en pedidos, solo dos columnas; los pagos, solo leerlos; ni el registro ni el historial', await tab('authenticated'));
let r = (await db.query("select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where nspname = 'public' and relkind = 'r' and not relrowsecurity")).rows; ok(!r.length, 'todas las tablas tienen RLS', JSON.stringify(r));
r = (await db.query("select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where nspname = 'public' and prosecdef and not coalesce(array_to_string(proconfig, ','), '') like '%search_path%'")).rows; ok(!r.length, 'las funciones con permisos propios fijan su search_path', JSON.stringify(r));

console.log('Suplantaciones:');
const seg = Math.floor(Date.now() / 1000), totp = [{ method: 'totp', timestamp: seg }];
const p0 = (await como('anon', { role: 'anon' }, "select public.crear_pedido('3', 'efectivo', '', '[{\"id\":\"red-velvet\",\"cant\":1}]', p_clave => $1) as r", [K['3']])).filas[0].r;
for (const [t, c] of Object.entries({ 'sin cuenta': {}, 'solo contraseña': { email: 'jefa@ejemplo.es', aal: 'aal1', amr: [{ method: 'password', timestamp: seg }] }, 'aal2 sin código': { email: 'jefa@ejemplo.es', aal: 'aal2' }, 'código caducado': { email: 'jefa@ejemplo.es', aal: 'aal2', amr: [{ method: 'totp', timestamp: seg - 17 * 3600 }] },
  'otro correo': { email: 'otra@ejemplo.es', aal: 'aal2', amr: totp }, 'correo en metadatos': { email: 'otra@ejemplo.es', user_metadata: { email: 'jefa@ejemplo.es', admin: true }, aal: 'aal2', amr: totp }, 'comodín': { email: '%', aal: 'aal2', amr: totp }, 'espacios': { email: ' jefa@ejemplo.es', aal: 'aal2', amr: totp }, 'amr raro': { email: 'jefa@ejemplo.es', aal: 'aal2', amr: 'totp' }, 'amr de textos': { email: 'jefa@ejemplo.es', aal: 'aal2', amr: ['totp'] } })) {
  const a = await como('authenticated', { role: 'authenticated', ...c }, 'select count(*)::int as n from public.pedidos'), b = await como('authenticated', { role: 'authenticated', ...c }, "update public.carta set datos = '{}'::jsonb where id = 1 returning id"), d = await como('authenticated', { role: 'authenticated', ...c }, "update public.pedidos set pagado = true returning id");
  ok(!(a.filas?.[0]?.n) && !(b.filas?.length) && !(d.filas?.length), `${t}: ni lee ni cambia nada`, JSON.stringify([a, b, d])); }
const jefa = { role: 'authenticated', email: 'jefa@ejemplo.es', aal: 'aal2', amr: totp };
for (const [t, q] of Object.entries({ 'borrar un pedido': 'delete from public.pedidos', 'cambiar la mesa': "update public.pedidos set mesa = '9'", 'cambiar la nota': "update public.pedidos set nota = 'x'", 'ver la clave de otro para suplantarlo y cambiarla': 'update public.pedidos set token = gen_random_uuid()', 'meter un estado inventado': "update public.pedidos set estado = 'gratis'", 'borrar la carta': 'delete from public.carta', 'vaciar el historial': 'delete from public.carta_historial', 'ver quién administra': 'select * from public.admins', 'crear una segunda carta': "insert into public.carta (id, datos) values (2, '{}')" })) { const x = await como('authenticated', jefa, q); ok(!!x.error, `ni la jefa puede ${t}`, JSON.stringify(x)); }

console.log('Importes, notas y registro:');
{ const n = 'NOTA-PRIVADA soy alérgico'; const q = (await como('anon', { role: 'anon' }, "select public.crear_pedido('3', 'efectivo', $1, '[{\"id\":\"red-velvet\",\"cant\":1,\"nota\":\"NOTA-PRIVADA\"}]', p_clave => $2) as r", [n, K['3']])).filas[0].r;
  const v = (await como('anon', { role: 'anon' }, 'select public.ver_pedido($1::uuid, $2::uuid) as v', [q.id, q.token])).filas[0].v; ok(Object.keys(v).sort().join() === 'banco,esperando,estado,pagado,prueba', 'quien sigue su pedido solo recibe el estado, ni importes ni notas', JSON.stringify(v));
  const rep = (await como('anon', { role: 'anon' }, "select public.crear_pedido('5', 'efectivo', '', '[]', $1::uuid) as r", ['99999999-9999-4999-8999-999999999999'])); ok(rep.error && !/NOTA|public\.|relation/.test(rep.error), 'inventar el identificador de un pedido no enseña nada', JSON.stringify(rep));
  await como('authenticated', jefa, "update public.pedidos set estado = 'servido', pagado = true where id = $1::uuid", [q.id]); await db.exec("update public.pedidos set creado = now() - interval '25 hours' where nota <> ''; select public.limpieza()");
  const todo = JSON.stringify((await db.query('select * from public.registro')).rows); ok(/cambia un pedido/.test(todo) && !/NOTA-PRIVADA/.test(todo), 'el registro apunta el cambio sin copiar notas del cliente', todo.slice(0, 200));
  ok(!(await db.query("select 1 as x from public.pedidos where nota like '%PRIVADA%' or lineas::text like '%PRIVADA%'")).rows.length, 'pasadas 24 horas no queda la nota en ningún sitio del pedido');
  const sec = (await db.query("select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and ((c.relkind = 'S' and (has_sequence_privilege('anon', c.oid, 'select') or has_sequence_privilege('anon', c.oid, 'usage'))) or c.relkind in ('v', 'm'))")).rows; ok(!sec.length, 'ni contadores (cuántos pedidos hay) ni vistas abiertas a cualquiera', JSON.stringify(sec));
  for (const t of ['pedidos', 'registro', 'mesas_claves', 'carta_historial']) { const x = await como('authenticated', { role: 'authenticated', email: 'otra@ejemplo.es', aal: 'aal2', amr: totp }, `select count(*)::int as n from public.${t}`); ok(x.error ? /permission denied/.test(x.error) : x.filas[0].n === 0, `una cuenta ajena no ve nada en ${t}`, JSON.stringify(x)); } }

console.log('Notas tramposas:');
for (const [t, n, espero] of [['texto del revés', '\u202eodagap ay\u202c', 'odagap ay'], ['invisibles', 'sin\u200b azúcar\ufeff', 'sin  azúcar'], ['acentos apilados', `a${'\u0301'.repeat(200)}b`, 'a\u0301\u0301b'], ['veinte saltos', `a${'\n'.repeat(20)}b`, 'a\n\nb'], ['normal, con emoji y otros idiomas', 'niño 👨‍👩‍👧 مرحبا 茶\nrápido', 'niño 👨‍👩‍👧 مرحبا 茶\nrápido']]) {
  await db.exec('delete from public.pedidos'); const x = await como('anon', { role: 'anon' }, "select public.crear_pedido('4', 'efectivo', $1, $2::jsonb, p_clave => $3) as r", [n, JSON.stringify([{ id: 'red-velvet', cant: 1, nota: n.slice(0, 140) }]), K['4']]);
  const g = (await db.query('select nota, lineas from public.pedidos')).rows[0]; ok(!x.error && g.nota === espero, t, JSON.stringify([x.error, g?.nota])); }
console.log('Una carta estropeada no se guarda:');
{ const D = (await db.query('select datos from public.carta')).rows[0].datos; const con = (f) => { const x = JSON.parse(JSON.stringify(D)); f(x); return x; };
  for (const [t, x] of Object.entries({ 'vacía': {}, 'sin productos': con((d) => { d.secciones = []; }), 'precio 0': con((d) => { d.secciones[0].platos[0].precio = 0; }), 'precio en texto': con((d) => { d.secciones[0].platos[0].precio = '3'; }), 'precio 9999': con((d) => { d.secciones[0].platos[0].precio = 9999; }), 'horario roto': con((d) => { d.horario[5].tramos = [null]; }), 'hora 25:99': con((d) => { d.horario[5].tramos = [['25:99', '26:00']]; }), 'sin mesas': con((d) => { d.mesas = 0; }), 'de 2 MB': con((d) => { d.x = 'x'.repeat(2e6); }) })) {
    const y = await como('authenticated', jefa, 'update public.carta set datos = $1::jsonb where id = 1', [JSON.stringify(x)]); ok(/carta_correcta/.test(y.error || ''), t, y.error || 'guardada'); }
  const y = await como('authenticated', jefa, 'update public.carta set datos = $1::jsonb where id = 1 returning id', [JSON.stringify(D)]); ok(y.filas?.length === 1, 'y la buena sí', y.error); }

console.log(`Pedidos deformes (${N}):`);
const F = (await db.query('select datos from public.carta')).rows[0].datos; const ids = MC.platos(F).map((p) => p.id); const grupos = Object.keys(F.grupos);
const basura = () => uno([null, true, false, 0, -1, 1, 3, 21, 1.5, 1e309, 1e15, '', '1', '01', '٣', ' 2', '2 ', '1e1', '0x1', "'; drop table pedidos; --", '\u202e', '😀', 'x'.repeat(200), [], {}, [[]], [null], { a: 1 }, ['x'], '__proto__', ids[0]]);
const linea = () => { const l = { id: quiza(85) ? uno(ids) : basura(), cant: quiza(80) ? 1 + azar(20) : basura() }; if (quiza(70)) { l.sel = {}; for (let k = 0; k < azar(4); k++) l.sel[uno(grupos)] = quiza(70) ? F.grupos[uno(grupos)].items.slice(0, azar(6)).map((x) => x.id) : basura(); } else if (quiza(30)) l.sel = basura(); if (quiza(40)) l.nota = basura(); if (quiza(20)) l.unidad = 0.01; return quiza(96) ? l : basura(); };
const quiza = (p) => azar(100) < p; const internos = new Map(); let entran = 0, malos = 0, lento = 0;
const hora = MC.ahora();
for (let k = 0; k < N; k++) {
  if (k % 10 === 0) await db.exec('delete from public.pedidos');
  const ls = quiza(95) ? Array.from({ length: 1 + azar(4) }, linea) : basura(); const mesa = quiza(85) ? String(1 + azar(12)) : String(basura()); const t0 = Date.now();
  let x; try { x = await como('anon', { role: 'anon' }, 'select public.crear_pedido($1, $2, $3, $4::jsonb, p_clave => $5) as r', [mesa, quiza(90) ? 'efectivo' : String(basura()), quiza(80) ? '' : String(basura()), JSON.stringify(ls), K[mesa.replace(/^0(?=[1-9]$)/, '')] || null]); } catch (e) { x = { error: e.message }; }
  lento = Math.max(lento, Date.now() - t0);
  if (x.error) { if (!/Mesa no válida|Forma de pago|Pedido vacío|nota es demasiado|Demasiados pedidos|Cantidad no válida|Nota demasiado|ya no está en la carta|no está disponible|se sirven hasta|elige|pago con el móvil/.test(x.error)) internos.set(x.error.slice(0, 90), JSON.stringify([mesa, ls]).slice(0, 250)); continue; }
  entran++; const g = (await db.query('select * from public.pedidos where id = $1::uuid', [x.filas[0].r.id])).rows[0];
  const nav = MC.validaPedido(F, { mesa, pago: 'efectivo', lineas: g.lineas }, hora); if (!nav.ok || Math.abs(nav.pedido.total - Number(g.total)) > 0.001 || !(Number(g.total) > 0)) { malos++; if (malos < 4) console.log('    ', JSON.stringify(ls), g.total, nav.errores || nav.pedido.total); }
}
ok(entran > N / 20 && !malos, `${entran} entran y todos con el precio de la carta`, `${malos} mal`);
ok(!internos.size, 'los demás se rechazan con un mensaje claro, sin errores internos', JSON.stringify([...internos]));
ok(lento < 1500, `ninguno atasca la base de datos (el más lento, ${lento} ms)`);
await db.exec('delete from public.pedidos');
for (const [t, ls, nota] of [['40 líneas con 20.000 opciones cada una', Array.from({ length: 40 }, () => ({ id: 'gofre', cant: 1, sel: { 'ingredientes-2': Array.from({ length: 20000 }, (_, i) => `x${i}`) } })), ''], ['un producto con 5 MB dentro', [{ id: 'red-velvet', cant: 1, x: 'x'.repeat(5e6) }], '']]) {
  // leer el JSON lo hace PostgreSQL antes de llegar a la función: se mide aparte, y lo que cuenta es lo que añade la función (el mejor de 3)
  const j = JSON.stringify(ls); let mas = Infinity, x; for (let v = 0; v < 3; v++) {
    let t0 = Date.now(); await db.query('select pg_column_size(p) from (select $1::jsonb as p offset 0) t', [j]); const leer = Date.now() - t0;
    t0 = Date.now(); x = await como('anon', { role: 'anon' }, "select public.crear_pedido('4', 'efectivo', $1, $2::jsonb, p_clave => $3) as r", [nota, j, K['4']]); mas = Math.min(mas, Date.now() - t0 - leer); if (!x.error) break; }
  ok(/demasiado largo/.test(x.error || '') && mas < 1500, `${t}: se rechaza rápido (${Math.max(0, mas)} ms además de leerlo)`, x.error || 'aceptado'); }
r = await como('anon', { role: 'anon' }, "select public.crear_pedido('04', 'efectivo', '', '[{\"id\":\"red-velvet\",\"cant\":1}]', p_clave => $1) as r", [K['4']]); ok(!r.error && (await db.query('select mesa from public.pedidos')).rows.every((x) => x.mesa === '4'), 'la mesa «04» cuenta como la 4');
ok((await db.query("select count(*)::int as n from pg_tables where schemaname = 'public'")).rows[0].n === 8, 'la base de datos sigue entera');
r = await como('anon', { role: 'anon' }, 'select public.ver_pedido($1::uuid, $2::uuid) as v', [p0.id, '00000000-0000-0000-0000-000000000000']); ok(r.filas?.[0]?.v === null, 'con la clave a cero no se ve un pedido ajeno');

console.log('Horarios: la base de datos y la web dicen lo mismo:');
{ const hm = () => `${String(azar(24)).padStart(2, '0')}:${uno(['00', '15', '30', '59'])}`; let distintas = 0, n = 0, ej = '';
  const saltos = ['2026-10-25T00:30Z', '2026-10-25T01:30Z', '2027-03-28T00:59Z', '2027-03-28T01:01Z', '2026-12-31T23:30Z', '2027-02-28T23:59Z'].map((x) => Date.parse(x));
  for (let k = 0; k < 60; k++) {
    const H = Array.from({ length: 7 }, (_, i) => ({ dia: MC.DIAS ? MC.DIAS[i] : String(i), tramos: Array.from({ length: azar(3) }, () => [hm(), hm()]).sort() }));
    const ts = Array.from({ length: 40 }, () => (quiza(30) ? uno(saltos) + azar(7200) * 1000 : Date.now() + azar(400 * 86400) * 1000));
    const v = (await db.query('select x::float8 as x, public.local_abierto($1::jsonb, to_timestamp(x::float8 / 1000)) as a from unnest($2::text[]) x', [JSON.stringify({ horario: H }), `{${ts.join()}}`])).rows;
    for (const r1 of v) { n++; const w = MC.estado({ horario: H }, MC.ahora(Number(r1.x))).abierto; if (w !== r1.a) { distintas++; ej = JSON.stringify([new Date(Number(r1.x)).toISOString(), H, w, r1.a]); } }
  }
  ok(!distintas, `${n} momentos al azar, con madrugadas y cambios de hora`, `${distintas} distintos: ${ej}`); }

if (process.env.PGPUERTO) { // hace falta un PostgreSQL de verdad: PGlite solo tiene una conexión
  console.log('A la vez, con 30 conexiones:');
  const cs = []; for (let k = 0; k < 30; k++) { const c = new PGlite({ extensions: { pgcrypto } }); await c.query("select set_config('request.jwt.claims', '{}', false)"); await c.exec('set role anon'); cs.push(c); }
  const pide = (c, mesa, id) => c.query("select public.crear_pedido($1, 'efectivo', '', '[{\"id\":\"red-velvet\",\"cant\":1}]', $2::uuid, p_clave => $3) as r", [mesa, id, K[mesa]]).then((x) => x.rows[0].r, (e) => ({ error: e.message }));
  await db.exec('delete from public.pedidos'); const id = '11111111-1111-4111-8111-111111111111';
  let v = await Promise.all(cs.map((c) => pide(c, '5', id))); let t = (await db.query('select count(*)::int as n from public.pedidos')).rows[0].n;
  ok(t === 1 && v.every((x) => x.id === id && x.codigo === v[0].codigo), 'el mismo pedido enviado 30 veces a la vez: uno solo y nadie ve un error', JSON.stringify([t, v.filter((x) => x.error).slice(0, 1)]));
  await db.exec('delete from public.pedidos'); v = await Promise.all(cs.map((c) => pide(c, '6', crypto.randomUUID()))); t = (await db.query('select count(*)::int as n from public.pedidos')).rows[0].n;
  ok(t === 15, '30 pedidos a la vez de una mesa: el freno deja 15 justos', JSON.stringify([t, v.find((x) => x.error)]));
  await db.exec('delete from public.pedidos'); const t0 = Date.now(); for (let k = 0; k < 4; k++) await Promise.all(cs.map((c, i) => pide(c, String(1 + (i % 12)), crypto.randomUUID()))); t = (await db.query('select count(*)::int as n from public.pedidos')).rows[0].n;
  ok(t === 60, `120 pedidos de golpe entre todas las mesas: el freno deja 60 (${Date.now() - t0} ms)`, String(t));
  const cod = (await db.query('select count(distinct codigo)::int as n from public.pedidos')).rows[0].n; ok(cod === t, 'todos con código distinto', String(cod));
  for (const c of cs) await c.close();
}
await db.close(); console.log(`\n${bien} bien, ${mal} mal`); process.exit(mal ? 1 : 0);
