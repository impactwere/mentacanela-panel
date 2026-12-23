// Ataques al registro de la demo pública (supabase/demo-nube.sql) en un PostgreSQL local. Nunca contra la demo publicada.
//   PGLITE=<carpeta> node pruebas/demo-sql.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const { PGlite } = await import(pathToFileURL(path.join(process.env.PGLITE, 'node_modules/@electric-sql/pglite/dist/index.js')));
let bien = 0, mal = 0; const ok = (c, t, x = '') => { if (c) { bien++; console.log(`  ✓ ${t}`); } else { mal++; console.log(`  ✗ ${t} ${x}`); } };
const db = new PGlite(); const sql = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../supabase/demo-nube.sql'), 'utf8').split('-- limpieza: cada hora')[0]; // sin pg_cron
await db.exec(`set client_min_messages = error; drop schema if exists public cascade; create schema public; do $$ begin create role anon nologin; exception when duplicate_object then null; end $$; do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$; grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated; alter default privileges in schema public grant all on sequences to anon, authenticated;`);
await db.exec(sql); await db.exec(sql); ok(true, 'se instala, y otra vez encima');
const anon = async (q, p = []) => { await db.exec('set role anon'); try { return { filas: (await db.query(q, p)).rows }; } catch (e) { return { error: e.message }; } finally { await db.exec('reset role'); } };
const emite = (ev) => anon('select public.demo_emitir($1::jsonb) as n', [JSON.stringify(ev)]); const n = async (w = 'true') => (await db.query(`select count(*)::int as n from public.demo_eventos where ${w}`)).rows[0].n; const atras = () => db.exec("update public.demo_eventos set creado = creado - interval '61 seconds'");
let r = await emite({ t: 'pedido', id: 'a', pago: 'movil' }); ok(Number(r.filas?.[0]?.n) > 0 && (await db.query("select ev ->> 'pagoDemo' as p from public.demo_eventos")).rows[0].p === 'true', 'un pedido entra y su pago queda como simulado', r.error);
for (const [t, e] of [['tipo inventado', { t: 'x' }], ['no es un objeto', [1]], ['pedido de 40 KB', { t: 'pedido', x: 'x'.repeat(40000) }], ['estado de 2 KB', { t: 'estado', x: 'x'.repeat(2000) }], ['carta de 150 KB', { t: 'carta', x: 'x'.repeat(150000) }]]) ok((await emite(e)).error, `${t}: rechazado`);
for (const q of ["update public.demo_eventos set ev = '{}'", 'delete from public.demo_eventos', "insert into public.demo_eventos (ev) values ('{}')", 'truncate public.demo_eventos', "select nextval('public.demo_eventos_n_seq')"]) ok(/denied/.test((await anon(q)).error || ''), `nadie de fuera puede: ${q.slice(0, 40)}`);
await db.exec('delete from public.demo_eventos'); let k = 0; for (; k < 20; k++) if ((await emite({ t: 'carta', datos: {} })).error) break; ok(k === 10, 'como mucho 10 cambios de carta por minuto', String(k));
for (k = 0; k < 200; k++) if ((await emite({ t: 'estado', id: `${k}` })).error) break; ok(await n() === 120, 'como mucho 120 eventos por minuto', String(await n())); await atras(); ok(!(await emite({ t: 'estado', id: 'z' })).error, 'y al minuto se puede seguir');
await db.exec("insert into public.demo_eventos (ev, creado) select '{\"t\":\"estado\"}', now() - interval '2 minutes' from generate_series(1, 30000)"); r = await emite({ t: 'pedido', id: 'tras-llenarla' }); ok(!r.error && await n() <= 2600 && await n("ev ->> 'id' = 'tras-llenarla'") === 1, 'si alguien la llena, sigue funcionando', JSON.stringify([r.error, await n()]));
if (process.env.PGPUERTO) { await db.exec('delete from public.demo_eventos'); const cs = await Promise.all(Array.from({ length: 40 }, async () => { const c = new PGlite(); await c.exec('set role anon'); return c; })); await Promise.all(cs.map(async (c) => { for (let j = 0; j < 8; j++) await c.query("select public.demo_emitir('{\"t\":\"estado\"}')").catch(() => {}); })); ok(await n() === 120, '320 envíos a la vez: el freno deja 120 justos', String(await n())); }
console.log(`${bien} bien, ${mal} mal`); process.exit(mal ? 1 : 0);
