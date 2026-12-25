// Copia de seguridad diaria y cifrada de la versión real, FUERA de Supabase, y su restauración.
// Lee con el usuario «copias» de la base de datos, que solo puede llamar a public.copia(): ni tablas, ni cambios (instalar.sql).
// Las notas de los clientes no salen en la copia: se borran a las 24 horas y una copia las guardaría más tiempo.
//   COPIA_BD=postgres://copias.<ref>:<contraseña>@<pooler de sesión>:5432/postgres COPIA_CLAVE=<20 letras o más> \
//     node supabase/copia.mjs guarda <carpeta>          → <carpeta>/mentacanela-AAAA-MM-DD.cifrada.json (se quedan las 30 últimas)
//   COPIA_CLAVE=… node supabase/copia.mjs comprueba <archivo>            → la abre y enseña fecha y número de filas
//   COPIA_CLAVE=… node supabase/copia.mjs restaura <archivo> > vuelta.sql → SQL para una base recién instalada (instalar.sql) y vacía
// «guarda» necesita el paquete pg (npm i pg@8). COPIA_CA: certificado de Supabase (Database Settings → SSL) para comprobar el servidor.
// La hace cada día .github/workflows/copia-mentacanela.yml del repositorio privado impactwere/impactwere.
import crypto from 'node:crypto'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

const FORMATO = 'mentacanela-copia-1';
const TABLAS = ['admins', 'mesas_claves', 'carta', 'carta_historial', 'pedidos', 'pagos', 'pasarela', 'registro'];
const NUEVAS = ['pagos', 'pasarela']; // las copias de antes del 25/12/2026 no las traen: valen igual
const deriva = (clave, sal) => { if (String(clave || '').length < 20) throw new Error('COPIA_CLAVE debe tener 20 letras o más'); return crypto.scryptSync(clave, sal, 32, { N: 2 ** 15, r: 8, maxmem: 64 * 1024 * 1024 }); };

export function revisa(d) { // una copia a medias es peor que ninguna: parece que está y no está
  if (!d || !d.hecha || !d.tablas) throw new Error('La base de datos no ha devuelto una copia');
  for (const t of NUEVAS) d.tablas[t] ??= [];
  for (const t of TABLAS) if (!Array.isArray(d.tablas[t])) throw new Error(`Falta la tabla ${t}`);
  if (d.tablas.carta.length !== 1 || !d.tablas.mesas_claves.length) throw new Error('Falta la carta o las claves de los QR');
  return Object.fromEntries(TABLAS.map((t) => [t, d.tablas[t].length]));
}
export function cifra(d, clave) {
  const filas = revisa(d); const sal = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', deriva(clave, sal), iv); c.setAAD(Buffer.from(FORMATO));
  const datos = Buffer.concat([c.update(JSON.stringify(d), 'utf8'), c.final()]);
  return { formato: FORMATO, hecha: d.hecha, filas, sal: sal.toString('base64'), iv: iv.toString('base64'), etiqueta: c.getAuthTag().toString('base64'), datos: datos.toString('base64') };
}
export function descifra(copia, clave) {
  if (copia?.formato !== FORMATO) throw new Error('No es una copia de MentaCanela');
  const k = deriva(clave, Buffer.from(copia.sal, 'base64')); const d = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(copia.iv, 'base64'), { authTagLength: 16 });
  d.setAAD(Buffer.from(FORMATO)); d.setAuthTag(Buffer.from(copia.etiqueta, 'base64'));
  let v; try { v = JSON.parse(Buffer.concat([d.update(Buffer.from(copia.datos, 'base64')), d.final()]).toString('utf8')); } catch (_) { throw new Error('No se abre: la clave no es esa o el archivo está cambiado'); }
  revisa(v); return v;
}
// Todo o nada, y solo sobre una base sin pedidos: así no se machaca por error una que está en uso.
export function vuelta(d) {
  revisa(d); if (!d.tablas.pasarela.length) d.tablas.pasarela = [{ id: 1, activa: false, prueba: true, comercio: '999008881', terminal: '1' }];
  d.tablas.pedidos = d.tablas.pedidos.map((p) => ({ esperando: false, pago_prueba: false, ...p })); const cita = (v) => { const s = JSON.stringify(v); let m; do m = `$c${crypto.randomBytes(6).toString('hex')}$`; while (s.includes(m)); return `${m}${s}${m}::jsonb`; };
  return ['begin;',
    "do $$ begin if exists (select 1 from public.pedidos) then raise exception 'Esta base ya tiene pedidos: restaura en una recién instalada'; end if; end $$;",
    ...TABLAS.map((t) => `alter table public.${t} disable trigger user;`),
    ...TABLAS.flatMap((t) => [`delete from public.${t};`, `insert into public.${t} select * from jsonb_populate_recordset(null::public.${t}, ${cita(d.tablas[t])});`]),
    ...TABLAS.map((t) => `alter table public.${t} enable trigger user;`),
    ...['registro', 'carta_historial'].map((t) => `select setval(pg_get_serial_sequence('public.${t}', 'n'), greatest((select coalesce(max(n), 0) from public.${t}), 1));`),
    'select public.limpieza();', // lo que ya había caducado no vuelve
    'commit;', `select ${TABLAS.map((t) => `(select count(*) from public.${t}) as ${t}`).join(', ')};`, ''].join('\n');
}

async function guarda(carpeta) {
  const url = process.env.COPIA_BD; if (!url) throw new Error('Falta COPIA_BD'); deriva(process.env.COPIA_CLAVE, Buffer.alloc(16));
  const { default: pg } = await import('pg');
  const ca = process.env.COPIA_CA; const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  if (!ca && !local) throw new Error('Falta COPIA_CA: sin el certificado no se puede saber si el servidor es el de Supabase');
  const cli = new pg.Client({ connectionString: url, ssl: local ? false : { ca, rejectUnauthorized: true }, statement_timeout: 60000, connectionTimeoutMillis: 20000 });
  await cli.connect(); let d; try { d = (await cli.query('select public.copia() as c')).rows[0].c; } finally { await cli.end(); }
  const copia = cifra(d, process.env.COPIA_CLAVE); descifra(copia, process.env.COPIA_CLAVE);
  fs.mkdirSync(carpeta, { recursive: true }); const f = path.join(carpeta, `mentacanela-${new Date().toISOString().slice(0, 10)}.cifrada.json`); fs.writeFileSync(f, JSON.stringify(copia));
  const viejas = fs.readdirSync(carpeta).filter((x) => /^mentacanela-\d{4}-\d\d-\d\d\.cifrada\.json$/.test(x)).sort().slice(0, -30); for (const x of viejas) fs.unlinkSync(path.join(carpeta, x));
  return [f, copia.filas];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [que, donde] = process.argv.slice(2); const abre = () => descifra(JSON.parse(fs.readFileSync(donde, 'utf8')), process.env.COPIA_CLAVE);
  try {
    if (que === 'guarda' && donde) { const [f, n] = await guarda(donde); console.log(`Copia guardada: ${f} ${JSON.stringify(n)}`); }
    else if (que === 'comprueba' && donde) { const d = abre(); console.log(`Se abre bien. Hecha: ${d.hecha} ${JSON.stringify(revisa(d))}`); }
    else if (que === 'restaura' && donde) process.stdout.write(vuelta(abre()));
    else { console.error('Uso: node supabase/copia.mjs guarda <carpeta> | comprueba <archivo> | restaura <archivo>'); process.exitCode = 2; }
  } catch (e) { console.error(`ERROR: ${e.message}`); process.exitCode = 1; }
}
