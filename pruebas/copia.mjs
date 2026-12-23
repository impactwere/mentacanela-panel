// Copia de seguridad: se hace, se cifra, se abre y se restaura en OTRA base recién instalada, y se compara fila a fila.
//   PGLITE=<carpeta, como supabase.mjs> node pruebas/copia.mjs
//   PGLITE=… COPIA_CLAVE=… node pruebas/copia.mjs <archivo>   → restaura ESA copia y cuenta las filas (lo hace cada día la copia diaria)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { cifra, descifra, vuelta } from '../supabase/copia.mjs';
const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'); const PG = process.env.PGLITE; if (!PG) { console.error('Falta PGLITE'); process.exit(2); }
const { PGlite } = await import(pathToFileURL(path.join(PG, 'node_modules/@electric-sql/pglite/dist/index.js')));
const { pgcrypto } = await import(pathToFileURL(path.join(PG, 'node_modules/@electric-sql/pglite/dist/contrib/pgcrypto.js')));
let bien = 0, mal = 0; const ok = (c, t, x = '') => { if (c) { bien++; console.log(`  ✓ ${t}`); } else { mal++; console.log(`  ✗ ${t} ${x}`); } };
const lee = (f) => fs.readFileSync(path.join(RAIZ, 'supabase', f), 'utf8');
async function instala() {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`set client_min_messages = error; create role anon nologin; create role authenticated nologin; create schema auth;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    grant usage on schema auth, public to anon, authenticated; grant execute on function auth.jwt() to anon, authenticated;`);
  for (const f of ['instalar.sql', 'carta-inicial.sql']) await db.exec(lee(f));
  return db;
}
const falla = async (f) => { try { await f(); return null; } catch (e) { return e.message; } };
const como = async (db, rol, sql) => { await db.exec(`set role ${rol}`); try { return (await db.query(sql)).rows; } finally { await db.exec('reset role'); } };
const TABLAS = ['admins', 'mesas_claves', 'carta', 'carta_historial', 'pedidos', 'registro'], ORDEN = { admins: 'email', mesas_claves: 'mesa', carta: 'id', carta_historial: 'n', pedidos: 'id', registro: 'n' };
const foto = async (db) => Object.fromEntries(await Promise.all(TABLAS.map(async (t) => [t, JSON.stringify((await db.query(`select to_jsonb(x) - 'nota' as x from public.${t} x order by ${ORDEN[t]}`)).rows).replace(/"nota":"[^"]*"/g, '"nota":""')])));

if (process.argv[2]) {
  const d = descifra(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), process.env.COPIA_CLAVE); const b = await instala(); await b.exec(vuelta(d));
  const DIAS = { pedidos: ['creado', 90], registro: ['cuando', 180] }; // lo caducado no vuelve
  for (const t of TABLAS) { const [campo, dias] = DIAS[t] || []; const vivas = d.tablas[t].filter((x) => !campo || Date.now() - new Date(x[campo]) < dias * 864e5).length;
    const n = (await b.query(`select count(*)::int as n from public.${t}`)).rows[0].n; ok(n === vivas, `${t}: ${n}`, `en la copia hay ${vivas}`); }
  console.log(`\n${mal ? 'LA COPIA NO SIRVE' : 'La copia sirve: se ha restaurado entera'}`); process.exit(mal ? 1 : 0);
}

const a = await instala();
// siempre abierto, para que la prueba valga a cualquier hora
await a.exec(`update public.carta set datos = jsonb_set(datos, '{horario}', (select jsonb_agg(jsonb_build_object('tramos', '[["00:00","00:00"]]'::jsonb)) from generate_series(1, 7)));
  insert into public.admins (email) values ('jefa@ejemplo.es'), ('barra@ejemplo.es')`);
const K = Object.fromEntries((await a.query('select mesa, clave from public.mesas_claves')).rows.map((x) => [x.mesa, x.clave]));
const RARO = `Soy alérgica a las nueces; O'Brien «ñ» 😀 $json$ $$ \\ "'; drop table public.pedidos; --`;
for (let i = 1; i <= 25; i++) await a.query("select public.crear_pedido($1, 'efectivo', $2, $3::jsonb, p_clave => $4)", [String(1 + i % 12), RARO, JSON.stringify([{ id: 'red-velvet', cant: 1 + (i % 3), nota: 'alergia a la leche' }]), K[String(1 + i % 12)]]);
await a.exec("update public.pedidos set estado = 'servido', pagado = true where mesa in ('1', '2', '3')");

console.log('Permisos del usuario «copias»:');
const d = (await como(a, 'copias', 'select public.copia() as c'))[0].c;
ok(d.tablas.pedidos.length === 25 && d.tablas.admins.length === 2, 'puede sacar la copia');
for (const t of TABLAS) ok(/permission denied/.test(await falla(() => como(a, 'copias', `select * from public.${t}`)) || ''), `no puede leer ${t} por su cuenta`);
ok(/permission denied/.test(await falla(() => como(a, 'copias', 'delete from public.pedidos')) || ''), 'no puede borrar');
for (const r of ['anon', 'authenticated']) ok(/permission denied/.test(await falla(() => como(a, r, 'select public.copia()')) || ''), `«${r}» (la web y el panel) no puede sacarla`);
ok((await a.query("select rolcanlogin as x from pg_roles where rolname = 'copias'")).rows[0].x === false, 'nace sin poder entrar hasta que se le pone contraseña');

console.log('Cifrado:');
const CLAVE = 'clave-inventada-para-la-prueba-123'; const c = cifra(d, CLAVE); const txt = JSON.stringify(c);
ok(!/alergia|jefa@|red-velvet/.test(txt) && !txt.includes(K['4']), 'en el archivo no se lee nada: ni correos, ni pedidos, ni claves de los QR');
ok(!/nueces|a la leche/.test(JSON.stringify(d)), 'las notas de los clientes no están ni dentro de la copia');
ok(JSON.stringify(descifra(c, CLAVE)) === JSON.stringify(d), 'con la clave se abre igual que se guardó');
ok(/no se abre/i.test(await falla(async () => descifra(c, `${CLAVE}x`)) || ''), 'con otra clave no se abre');
const b2 = Buffer.from(c.datos, 'base64'); b2[100] ^= 1; ok(/no se abre/i.test(await falla(async () => descifra({ ...c, datos: b2.toString('base64') }, CLAVE)) || ''), 'si alguien cambia el archivo, se nota');
ok(/20 letras/.test(await falla(async () => cifra(d, 'corta')) || ''), 'no acepta una clave corta');
ok(/Falta la tabla/.test(await falla(async () => cifra({ hecha: 1, tablas: { ...d.tablas, pedidos: undefined } }, CLAVE)) || ''), 'una copia a medias se rechaza');

console.log('Restaurar en otra base recién instalada:');
const sql = vuelta(descifra(c, CLAVE)); const b = await instala(); await b.exec(sql);
const fa = await foto(a), fb = await foto(b);
for (const t of TABLAS) ok(fa[t] === fb[t], `${t}: igual que el original`, `${fa[t].slice(0, 150)} ≠ ${fb[t].slice(0, 150)}`);
const r = (await b.query("select public.crear_pedido('4', 'efectivo', '', '[{\"id\":\"red-velvet\",\"cant\":1}]', p_clave => $1) as r", [K['4']])).rows[0].r; ok(!!r.codigo, 'los QR ya impresos siguen valiendo y se puede pedir');
await b.exec("update public.pedidos set estado = 'preparando' where id = (select id from public.pedidos where mesa = '9' limit 1)"); ok((await b.query('select count(*)::int as n from public.registro')).rows[0].n === d.tablas.registro.length + 1, 'el registro sigue anotando los cambios, sin números repetidos');
ok(/permission denied/.test(await falla(() => como(b, 'anon', 'select * from public.pedidos')) || ''), 'los permisos son los de siempre');
ok(/ya tiene pedidos/.test(await falla(() => b.exec(sql)) || ''), 'no machaca una base que está en uso'); await b.exec('rollback');
const vieja = structuredClone(d); vieja.tablas.pedidos.forEach((p, i) => { if (i < 5) p.creado = '2026-01-01T10:00:00Z'; }); const e = await instala(); await e.exec(vuelta(vieja));
ok((await e.query('select count(*)::int as n from public.pedidos')).rows[0].n === 20, 'los pedidos que ya habían caducado no vuelven');
console.log(`\n${bien} bien, ${mal} mal`); process.exit(mal ? 1 : 0);
