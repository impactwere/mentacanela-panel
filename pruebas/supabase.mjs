// Prueba supabase/instalar.sql en un PostgreSQL de verdad (PGlite, en memoria), con «anon», «authenticated» y auth.jwt()
// imitados como en Supabase. Comprueba permisos (RLS y columnas), el cálculo de precios del servidor (y que coincide con
// el del navegador, nucleo.js), mesas, formas de pago, avisos y frenos a abusos.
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
  grant usage on schema public to anon, authenticated;`);
const instalar = fs.readFileSync(path.join(RAIZ, 'supabase/instalar.sql'), 'utf8');
await db.exec(instalar);
await db.exec(instalar); // se puede ejecutar dos veces
ok(true, 'instalar.sql se ejecuta (y otra vez encima) sin errores');
await db.exec(fs.readFileSync(path.join(RAIZ, 'supabase/carta-inicial.sql'), 'utf8'));
await db.exec("insert into public.admins (email) values ('encargado@ejemplo.es')");

async function como(rol, claims, sql, params = []) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(claims || {})]);
  await db.exec(`set role ${rol}`);
  try { return { filas: (await db.query(sql, params)).rows }; } catch (e) { return { error: e.message }; } finally { await db.exec('reset role'); }
}
const anon = (sql, p) => como('anon', { role: 'anon' }, sql, p);
const admin = (sql, p) => como('authenticated', { role: 'authenticated', email: 'encargado@ejemplo.es', aal: 'aal2' }, sql, p);
const pide = (mesa, pago, lineas, nota = '') => anon('select public.crear_pedido($1, $2, $3, $4::jsonb) as r', [mesa, pago, nota, JSON.stringify(lineas)]);
const cafeLeche = (MC.grupo(F, 'tipo-cafe').items.find((i) => /leche/.test(i.id)) || MC.grupo(F, 'tipo-cafe').items[0]).id;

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

console.log('Permisos:');
r = await anon('select * from public.pedidos'); ok(r.error && /permission denied/.test(r.error), 'anon no puede leer pedidos');
r = await anon("insert into public.pedidos (codigo, mesa, pago, lineas, total) values ('X', '1', 'efectivo', '[]', 1)"); ok(r.error && /permission denied/.test(r.error), 'anon no puede escribir pedidos a mano');
r = await anon("update public.carta set datos = '{}'::jsonb"); ok(r.error && /permission denied/.test(r.error), 'anon no puede tocar la carta');
r = await anon('select datos from public.carta'); ok(!r.error && r.filas.length === 1, 'anon sí puede leer la carta');
r = await anon('select public.ver_pedido($1, $2) as v', [p1.id, p1.token]); ok(r.filas?.[0]?.v?.estado === 'nuevo', 'el cliente ve el estado de su pedido con su token');
r = await anon('select public.ver_pedido($1, gen_random_uuid()) as v', [p1.id]); ok(r.filas?.[0]?.v === null, 'con otro token no ve nada');
r = await como('authenticated', { role: 'authenticated', email: 'otro@ejemplo.es', aal: 'aal2' }, 'select count(*)::int as n from public.pedidos'); ok(!r.error && r.filas[0].n === 0, 'otra cuenta (sin permiso) no ve pedidos');
r = await como('authenticated', { role: 'authenticated', email: 'encargado@ejemplo.es', aal: 'aal1' }, 'select public.es_admin() as a'); ok(r.filas?.[0]?.a === false, 'el encargado sin el código de 6 cifras (aal1) no es admin');
r = await admin('select public.es_admin() as a, (select count(*)::int from public.pedidos) as n'); ok(r.filas?.[0]?.a === true && r.filas[0].n === 2, 'el encargado con aal2 ve los pedidos');
r = await admin("update public.pedidos set estado = 'preparando', pagado = true where id = $1", [p1.id]); ok(!r.error, 'el panel cambia estado y cobrado');
r = await admin('update public.pedidos set total = 1 where id = $1', [p1.id]); ok(r.error && /permission denied/.test(r.error), 'el panel no puede cambiar el total');
r = await admin("update public.pedidos set lineas = '[]' where id = $1", [p1.id]); ok(r.error && /permission denied/.test(r.error), 'ni las líneas');
r = await anon('select public.ver_pedido($1, $2) as v', [p1.id, p1.token]); ok(r.filas?.[0]?.v?.estado === 'preparando' && r.filas[0].v.pagado === true, 'el cliente ve «preparando» y cobrado');

console.log('Avisos:');
r = await anon("select public.crear_aviso('4', 'cuenta') as r"); ok(!r.error && r.filas[0].r.ok, 'mesa 4 pide la cuenta');
r = await anon("select public.crear_aviso('4', 'cuenta') as r"); ok(r.filas?.[0]?.r?.repetido === true, 'repetido en 2 minutos: no se duplica');
r = await anon("select public.crear_aviso('77', 'camarero') as r"); ok(r.error, 'mesa que no existe: rechazado');
r = await anon('select * from public.avisos'); ok(r.error, 'anon no puede leer avisos');
r = await admin("update public.avisos set atendido = true where mesa = '4' returning id"); ok(!r.error && r.filas.length === 1, 'el panel marca el aviso como atendido');

console.log('Carta:');
const d = (await admin('select datos from public.carta')).filas[0].datos;
for (const s of d.secciones) for (const p of s.platos) if (p.id === 'red-velvet') p.agotado = true;
r = await admin("update public.carta set datos = $1::jsonb, parche = '{\"ver\":1}'::jsonb where id = 1", [JSON.stringify(d)]); ok(!r.error, 'el panel guarda la carta');
r = await pide('5', 'efectivo', [{ id: 'red-velvet', cant: 1 }]); ok(r.error && /no está disponible/.test(r.error), 'un producto agotado ya no se puede pedir');
r = await admin('select count(*)::int as n from public.carta_historial'); ok(r.filas?.[0]?.n === 1, 'queda la versión anterior en el historial');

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

console.log('Frenos:');
await db.exec("delete from public.pedidos where mesa = '9'");
let rechazado = null;
for (let k = 0; k < 9; k++) { r = await pide('9', 'efectivo', [{ id: 'tarta-zanahoria', cant: 1 }]); if (r.error) { rechazado = k + 1; break; } }
ok(rechazado === 9, `el pedido 9 de la misma mesa en 10 minutos se frena (${rechazado})`);

await db.close();
console.log(`\n${bien} bien, ${mal} mal`);
process.exit(mal ? 1 : 0);
