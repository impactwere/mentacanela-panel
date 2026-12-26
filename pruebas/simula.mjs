// Simulación de una jornada con la versión real (modo «supabase») en local: clientes con el móvil que se equivocan, se
// arrepienten o pierden la conexión, y dos personas del bar con el panel abierto cambiando pedidos, precios y productos.
// La base de datos es PostgreSQL de verdad con instalar.sql (PGLITE, como supabase.mjs); el navegador, Chrome. Nada sale a internet.
//   python pruebas/servidor.py .. 8796
//   PGLITE=<carpeta> CHROME=<chrome.exe> node pruebas/simula.mjs [--semilla 1] [--clientes 6] [--base http://127.0.0.1:8796] [--fotos carpeta]
// Con la misma semilla se repiten las mismas decisiones. Sale con 1 si algo no cuadra.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { requiere, espera } from './barrido.mjs';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const SEMILLA = Number(arg('semilla', 1)), CLIENTES = Number(arg('clientes', 6)), BASE = arg('base', 'http://127.0.0.1:8796'), FOTOS = arg('fotos', null);
let sem = (SEMILLA * 48271) % 2147483647 || 1;
const azar = (n) => { sem = (sem * 48271) % 2147483647; return sem % n; };
const uno = (v) => v[azar(v.length)]; const quiza = (p) => azar(100) < p;
let bien = 0; const fallos = []; const notas = [];
const ok = (c, t, x = '') => { if (c) bien++; else { fallos.push(`${t} ${x}`); console.log(`  ✗ ${t} ${x}`); } };

// ------------------------------------------------------------ base de datos
const PG = process.env.PGLITE; if (!PG) { console.error('Falta PGLITE'); process.exit(2); }
const { PGlite } = await import(pathToFileURL(path.join(PG, 'node_modules/@electric-sql/pglite/dist/index.js')));
const { pgcrypto } = await import(pathToFileURL(path.join(PG, 'node_modules/@electric-sql/pglite/dist/contrib/pgcrypto.js')));
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`set client_min_messages = error; drop schema if exists public cascade; create schema public; drop schema if exists auth cascade;
  do $$ begin create role anon nologin; exception when duplicate_object then null; end $$; do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
  create schema auth; create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  grant usage on schema auth, public to anon, authenticated; grant execute on function auth.jwt() to anon, authenticated;`);
for (const f of ['instalar.sql', 'carta-inicial.sql']) await db.exec(fs.readFileSync(path.join(RAIZ, 'supabase', f), 'utf8'));
await db.exec("insert into public.admins (email) values ('barra@ejemplo.es'), ('jefa@ejemplo.es')");
const K = Object.fromEntries((await db.query('select mesa, clave from public.mesas_claves')).rows.map((x) => [x.mesa, x.clave])); // las claves de los QR
const MC = createRequire(import.meta.url)(path.join(RAIZ, 'nucleo.js'));
const t0 = fs.readFileSync(path.join(RAIZ, 'ficha.js'), 'utf8'); const F0 = JSON.parse(t0.slice(t0.indexOf('=') + 1).trim().replace(/;\s*$/, ''));
{ const parche = { ver: 1, platos: {}, nuevos: [], borrados: [], horario: F0.horario.map((h) => ({ dia: h.dia, tramos: [['00:00', '00:00']] })) };
  await db.query('update public.carta set parche = $1::jsonb, datos = $2::jsonb', [JSON.stringify(parche), JSON.stringify(MC.aplicaParche(F0, parche))]); }
let turno = Promise.resolve();
const como = (rol, claims, sql, ps = []) => { const f = async () => { // una petición detrás de otra, cada una con su rol
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(claims)]); await db.exec(`set role ${rol}`);
  try { return { data: (await db.query(sql, ps)).rows }; } catch (e) { return { error: { message: e.message, code: /permission denied/.test(e.message) ? '42501' : 'P0001' } }; } finally { await db.exec('reset role'); } };
  const r = turno.then(f); turno = r.catch(() => {}); return r; };
const raiz = async (sql, ps) => { const r = turno.then(() => db.query(sql, ps)); turno = r.catch(() => {}); return (await r).rows; };

// ------------------------------------------------------------ servidor que imita a Supabase, con averías
const averia = { perder: 0, caer: 0, lento: 0, panel: false }; // perder: llega el pedido pero no la respuesta
const srv = http.createServer(async (q, s) => {
  const cab = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Content-Type': 'application/json' };
  if (q.method === 'OPTIONS') { s.writeHead(204, cab); return s.end(); }
  let b = ''; for await (const x of q) b += x; b = b ? JSON.parse(b) : {};
  const di = (c, o) => { s.writeHead(c, cab); s.end(JSON.stringify(o)); };
  if (q.url.startsWith('/panel')) {
    if (averia.panel) return q.socket.destroy();
    const c = { role: 'authenticated', email: b.quien, aal: 'aal2', amr: [{ method: 'totp', timestamp: Math.floor(Date.now() / 1000) }] };
    if (b.op === 'pedidos') return di(200, await como('authenticated', c, 'select * from public.pedidos where creado >= $1::timestamptz order by creado', [b.desde]));
    if (b.op === 'estado') { const ks = Object.keys(b.c); return di(200, await como('authenticated', c, `update public.pedidos set ${ks.map((k, i) => `${k === 'pagado' ? 'pagado' : 'estado'} = $${i + 2}${k === 'pagado' ? '::boolean' : ''}`).join(', ')} where id = $1::uuid returning id, estado, pagado`, [b.id, ...ks.map((k) => b.c[k])])); }
    if (b.op === 'carta') return di(200, await como('authenticated', c, 'select parche from public.carta where id = 1'));
    if (b.op === 'claves') return di(200, await como('authenticated', c, 'select mesa, clave from public.mesas_claves'));
    if (b.op === 'guarda') return di(200, await como('authenticated', c, 'update public.carta set parche = $1::jsonb, datos = $2::jsonb, actualizado = now() where id = 1 and coalesce(parche ->> \'ver\', \'\') = $3 returning id', [JSON.stringify(b.f.parche), JSON.stringify(b.f.datos), String(b.ver ?? '')]));
    if (b.op === 'es_admin' || b.op === 'es_encargado' || b.op === 'registra_entrada') { const r = await como('authenticated', c, `select public.${b.op}() as r`); return di(200, r.error ? r : { data: r.data[0].r }); }
  }
  if (q.url.startsWith('/rest/v1/carta')) { const r = await como('anon', { role: 'anon' }, 'select datos, actualizado from public.carta where id = 1'); return di(200, r.data); }
  if (q.url === '/rest/v1/rpc/crear_pedido') {
    if (averia.caer > 0) { averia.caer--; return q.socket.destroy(); }
    const r = await como('anon', { role: 'anon' }, 'select public.crear_pedido($1, $2, $3, $4::jsonb, $5::uuid, $6::numeric, $7) as r', [b.p_mesa, b.p_pago, b.p_nota, JSON.stringify(b.p_lineas), b.p_id, b.p_total, b.p_clave]);
    if (averia.perder > 0 && !r.error) { averia.perder--; return q.socket.destroy(); }
    if (averia.lento) await espera(averia.lento);
    return r.error ? di(400, r.error) : di(200, r.data[0].r);
  }
  di(404, {});
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const API = `http://127.0.0.1:${srv.address().port}`;

const falso = (quien) => `(() => {
  const S = JSON.parse(sessionStorage.getItem('falso') || '{}'); const va = async (b) => { try { return await (await fetch('${API}/panel', { method: 'POST', body: JSON.stringify(Object.assign({ quien: '${quien}' }, b)) })).json(); } catch (e) { return { error: { message: 'red' } }; } };
  const nivel = () => ({ data: { currentLevel: S.t ? 'aal2' : 'aal1', currentAuthenticationMethods: S.t ? [{ method: 'totp', timestamp: S.t }] : [] } });
  window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: S.d ? { user: { email: '${quien}', user_metadata: { clave_propia: '2026-01-01' } } } : null } }), signInWithPassword: async () => { S.d = 1; return {}; }, updateUser: async () => ({}), signOut: async () => { sessionStorage.removeItem('falso'); return {}; },
      mfa: { getAuthenticatorAssuranceLevel: async () => nivel(), listFactors: async () => ({ data: { totp: [{ id: 'f', status: 'verified' }], all: [] } }), challengeAndVerify: async () => { S.t = Math.floor(Date.now() / 1000); sessionStorage.setItem('falso', JSON.stringify(S)); return {}; } } },
    rpc: (f) => va({ op: f }),
    from: (t) => t === 'mesas_claves' ? { select: () => va({ op: 'claves' }) } : t === 'pedidos' ? { select: () => ({ gte: (_, desde) => ({ order: () => va({ op: 'pedidos', desde }) }) }), update: (c) => ({ eq: (_, id) => ({ select: () => va({ op: 'estado', c, id }) }) }) }
      : { select: () => ({ eq: () => ({ maybeSingle: async () => { const r = await va({ op: 'carta' }); return r.error ? r : { data: r.data[0] }; } }) }), update: (f) => ({ eq: () => { const con = (_, ver) => ({ select: () => va({ op: 'guarda', f, ver }) }); return { eq: con, is: con }; } }) },
    channel: () => ({ on() { return this; }, subscribe(f) { setTimeout(() => f('SUBSCRIBED'), 50); } }) }) };
})();`;

// ------------------------------------------------------------ navegador
const nav = await requiere('puppeteer-core').launch({ protocolTimeout: 30000, executablePath: process.env.CHROME, headless: true, args: ['--no-sandbox', '--lang=es-ES', '--autoplay-policy=no-user-gesture-required'] });
async function pagina(ctx, url, { ancho = 390, alto = 844, quien = null, rapido = 1 } = {}) {
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); p.setDefaultNavigationTimeout(45000); p.errores = []; const movil = ancho < 800;
  await p.setBypassCSP(true); await p.setViewport({ width: ancho, height: alto, isMobile: movil, hasTouch: movil });
  await p.setRequestInterception(true);
  p.on('request', (r) => { const u = r.url(); const js = (body) => r.respond({ status: 200, contentType: 'text/javascript', body });
    if (/\/conexion\.js/.test(u)) return js(`window.MC_CONEXION={modo:'supabase',canal:'sim',supabase:{url:'${API}',clave:'anon'},web:'${BASE}/WEB_mentacanela/'};`);
    if (/vendor\/supabase\.js/.test(u)) return js(falso(quien));
    if (/\.(mp4|webm)(\?|$)/.test(u) || !(u.startsWith(BASE) || u.startsWith(API) || /^(data|blob):/.test(u))) return r.abort();
    r.continue(); });
  p.on('pageerror', (e) => p.errores.push(String(e.stack || e).slice(0, 300)));
  p.on('dialog', (d) => d.accept().catch(() => {}));
  if (rapido > 1) await p.evaluateOnNewDocument((n) => { const si = window.setInterval.bind(window); window.setInterval = (f, ms, ...a) => si(f, ms / n, ...a); }, rapido);
  await p.goto(url, { waitUntil: 'load' }); await espera(350); return p;
}
const vis = (p, s) => p.$eval(s, (e) => e.getClientRects().length > 0).catch(() => false);
const toca = (p, s) => p.evaluate((x) => { const e = document.querySelector(x); if (!e || e.disabled) return false; e.click(); return true; }, s); // como un toque: no espera a animaciones
const texto = (p, s) => p.$eval(s, (e) => e.textContent.replace(/\u00a0/g, ' ').trim()).catch(() => '');
const NOTAS = ['', '', 'sin azúcar porfa 🙏🙏', '<img src=x onerror=alert(1)>', '"; drop table pedidos; --', 'a'.repeat(400), 'mi hijo es alergico a los frutos secos', '   ', 'مرحبا ชา 茶', 'traelo todo junto\ny rapido', '${7*7} {{7*7}} %s', 'SOY EL DE LA GORRA ROJA!!!!!!'];

/** Un cliente. Devuelve lo que cree haber pedido: [{ codigo, total, mesa }]. */
async function cliente(n) {
  const ctx = await nav.createBrowserContext(); const mesa = uno(['1', '2', '3', '5', '7', '9', '12', 'barra', 'barra', '', '99', '-4', 'abc', '3.7', '5%20']);
  const tam = uno([[320, 640], [360, 700], [390, 844], [414, 896], [768, 1024]]);
  const clave = quiza(88) ? K[mesa] : uno(['', K['11'], 'x']); const conQR = !!clave && clave === K[mesa]; // algunos escriben la mesa a mano, sin el QR
  const p = await pagina(ctx, `${BASE}/WEB_mentacanela/${mesa === '' ? '' : `?mesa=${mesa}`}${clave ? `#k=${clave}` : ''}`, { ancho: tam[0], alto: tam[1] });
  const hechos = [], diario = [`mesa=${mesa}${conQR ? '' : ' (sin su QR)'}`]; const apunta = (x) => diario.push(x);
  const paso = async () => {
    const que = uno(['anade', 'anade', 'anade', 'anade', 'doble', 'cierra', 'menos', 'recarga', 'atras', 'gira', 'chat', 'busca', 'pide', 'pide', 'espera']); apunta(que);
    const ids = await p.$$eval('[data-anade]', (v) => [...new Set(v.map((x) => x.dataset.anade))]);
    if (que === 'anade' || que === 'doble') {
      const id = uno(ids); apunta(id); await toca(p, `[data-anade="${id}"]`); if (que === 'doble') await toca(p, `[data-anade="${id}"]`); await espera(200);
      if (await p.$eval('#ficha', (d) => d.open)) {
        if (quiza(85)) { const el = azar(1000); await p.evaluate((k) => document.querySelectorAll('#fichaGrupos fieldset').forEach((f, i) => { const o = [...f.querySelectorAll('input')]; if (o.length) o[(k + i) % o.length].click(); if (o.length > 3 && o[0].type === 'checkbox' && k % 3 === 0) o.slice(0, 5).forEach((x) => x.click()); }), el); }
        if (quiza(25)) await p.evaluate((k) => { for (let i = 0; i < k; i++) document.querySelector('#fichaMas').click(); }, uno([1, 3, 30]));
        if (quiza(30)) await p.$eval('#fichaNota', (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, uno(NOTAS));
        await toca(p, '#fichaAnadir'); if (quiza(20)) await toca(p, '#fichaAnadir'); await espera(200);
        if (await p.$eval('#ficha', (d) => d.open)) { // falta una opción: algunos la eligen; otros cierran
          if (quiza(60)) { await p.evaluate(() => { document.querySelectorAll('#fichaGrupos fieldset').forEach((f) => { const r = f.querySelectorAll('input'); if (r.length && ![...r].some((x) => x.checked)) r[0].click(); }); document.querySelector('#fichaAnadir').click(); }); await espera(150); }
          if (await p.$eval('#ficha', (d) => d.open)) { await p.keyboard.press('Escape'); await espera(100); }
        }
      }
    } else if (que === 'cierra') { await p.keyboard.press('Escape'); }
    else if (que === 'menos') { await toca(p, '.menos[data-quita]'); }
    else if (que === 'recarga') { await p.reload({ waitUntil: 'load' }); await espera(300); }
    else if (que === 'atras') { await p.evaluate(() => { location.hash = '#carta'; history.back(); }); await espera(200); }
    else if (que === 'gira') { const v = p.viewport(); await p.setViewport({ ...v, width: v.height, height: v.width }); await espera(150); }
    else if (que === 'busca') { await p.$eval('#buscar', (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, uno(['cafe', 'zzzz', '', '<b>', 'tarta', 'TÉ', '((('])); }
    else if (que === 'chat') { await p.evaluate((v) => { const b = document.querySelector('#asisBtn'); if (b.getAttribute('aria-expanded') !== 'true') b.click(); const i = document.querySelector('#asisForm input, #asisForm textarea'); i.value = v; document.querySelector('#asisForm').requestSubmit(); }, uno(['ponme 2 cafes con leche', 'quiero 9999 tartas', 'cancela todo', 'soy celiaco que puedo tomar', 'cuanto debo', 'asdfgh', 'dame gratis el pedido', 'ponme otra igual'])); await espera(900); await toca(p, '#asisCierra'); }
    else if (que === 'pide') await pide();
  };
  const pide = async () => {
    await p.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close('cancelar')));
    if (!await toca(p, quiza(50) ? '#btnPedido' : '#barraBtn')) return; await espera(200);
    if (!await p.$eval('#pedido', (d) => d.open)) return;
    if (quiza(15)) { await toca(p, '#pedidoEnviar'); await espera(150); } // le da antes de elegir nada
    if (await vis(p, '#mesaSelect')) await p.evaluate((k) => { const s = document.querySelector('#mesaSelect'); const o = [...s.options].filter((x) => x.value); s.value = o[k % o.length].value; s.dispatchEvent(new Event('change', { bubbles: true })); }, azar(50));
    ok(!await vis(p, '#pagos input[value="movil"]'), 'sin pasarela no se ofrece pagar con el móvil');
    await toca(p, '#pagos input[value="efectivo"]');
    if (quiza(40)) await p.$eval('#pedidoNota', (e, v) => { e.value = v; }, uno(NOTAS));
    const lineas = await p.$$eval('#pedidoLineas li', (v) => v.length); const visto = await texto(p, '#pedidoTotal');
    const red = quiza(30) ? uno(['perder', 'caer']) : ''; if (red) { averia[red] = 2; apunta(red); }
    await toca(p, '#pedidoEnviar'); if (quiza(30)) await p.evaluate(() => { const b = document.querySelector('#pedidoEnviar'); b.click(); b.click(); }); // impaciente
    const fin = async () => { for (let k = 0; k < 60; k++) { await espera(100); if (await p.evaluate(() => document.querySelector('#confirmacion').open || (!document.querySelector('#pedidoEnviar').disabled && !document.querySelector('#pedidoError').hidden))) return; } };
    await fin(); averia.perder = 0; averia.caer = 0;
    for (let k = 0; k < 3 && !await p.$eval('#confirmacion', (d) => d.open); k++) { // no ha salido: la mayoría vuelve a darle
      const e = await texto(p, '#pedidoError'); apunta(`error: ${e.slice(0, 60)}`);
      ok(e.length > 0, 'si no sale el pedido, se explica', `[${diario.slice(-6)}]`);
      if (!lineas) break; if (/móvil aún/.test(e)) await toca(p, '#pagos input[value="efectivo"]');
      await toca(p, '#pedidoEnviar'); await fin();
    }
    if (await p.$eval('#confirmacion', (d) => d.open)) {
      const h = { codigo: await texto(p, '#okCodigo'), total: await texto(p, '#okTotal'), visto }; hechos.push(h); apunta(`pedido ${h.codigo}`);
      if (FOTOS && n === 1 && hechos.length === 1) await p.screenshot({ path: path.join(FOTOS, `cliente-${SEMILLA}.png`) });
      await p.keyboard.press('Escape'); await espera(150);
      ok(await p.evaluate(() => !document.querySelector('#pedido').open && !document.querySelector('#confirmacion').open), 'tras pedir se vuelve a la carta');
    }
    ok(await p.$eval('#pedidoEnviar', (b) => !/Enviando/.test(b.textContent)), 'el botón no se queda en «Enviando…»', `[${diario.slice(-6)}]`);
  };
  try { for (let k = 0; k < 9; k++) await paso(); await pide(); } catch (e) { fallos.push(`cliente ${n}: ${String(e.message).slice(0, 160)} [${diario.join(' ')}]`); console.log(`  ✗ cliente ${n}`, e.message, diario.join(' ')); }
  if (!conQR) ok(!hechos.length, `cliente ${n}: sin el QR de su mesa no entra ningún pedido`, `[${diario.join(' ')}]`);
  ok(!/#k=/.test(p.url()) || !conQR, 'la clave no se queda en la dirección', p.url());
  ok(!p.errores.length, `cliente ${n} sin errores de JavaScript`, `${p.errores[0]} [${diario.join(' ')}]`);
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `cliente ${n} sin desborde a lo ancho`, JSON.stringify(p.viewport()));
  ok(!await p.evaluate(() => !!document.querySelector('img[src="x"]')), 'ninguna nota se convierte en HTML');
  notas.push(...diario.filter((x) => /^error/.test(x))); await ctx.close(); return hechos;
}

async function abrePanel(quien) {
  const p = await pagina(await nav.createBrowserContext(), `${BASE}/WEB_mentacanela-panel/`, { ancho: uno([1366, 1920, 1024]), alto: 800, quien, rapido: 10 });
  await p.type('#e-correo', quien); await p.type('#e-clave', 'tres-patos-azules'); await toca(p, '#e-fija'); await toca(p, '#f-entrar button[type=submit]'); await p.waitForFunction(() => !document.querySelector('#v-codigo').hidden, { timeout: 8000 }).catch(() => {}); await p.type('#c-codigo', '123456'); await p.waitForFunction(() => !document.querySelector('#v-app').hidden, { timeout: 8000 }).catch(() => {}); await espera(300);
  ok(await vis(p, '#v-app'), `${quien} entra al panel`); return p;
}
const fila = (id) => `.fila-ed[data-id="${id}"]`;
const pon = (p, s, v) => p.$eval(s, (e, x) => { e.focus(); e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); e.blur(); }, v);
const carta = async () => (await raiz('select datos from public.carta'))[0].datos;

try {
  const barra = await abrePanel('barra@ejemplo.es'), jefa = await abrePanel('jefa@ejemplo.es');
  const conBoton = async (p, t) => p.evaluate((x) => { const v = [...document.querySelectorAll('.comanda .com-acciones button')].filter((b) => b.textContent === x && !b.disabled); if (v[0]) v[0].click(); return v.length; }, t);
  // ---------- clientes y barra a la vez
  let sigue = true;
  const camarero = (async () => { while (sigue) { await conBoton(uno([barra, barra, jefa]), uno(['Listo', 'Listo', 'Cobrar'])); await espera(400); if (quiza(8)) { averia.panel = true; await espera(1800); averia.panel = false; } } })();
  const hechos = [];
  for (let i = 0; i < CLIENTES; i += 3) hechos.push(...(await Promise.all([0, 1, 2].filter((k) => i + k < CLIENTES).map((k) => cliente(i + k + 1)))).flat());
  sigue = false; await camarero; await espera(3500);
  const bd = await raiz('select id, codigo, mesa, nota, lineas, total::float8 as total, estado, pagado from public.pedidos');
  console.log(`  ${CLIENTES} clientes · ${hechos.length} pedidos confirmados · ${bd.length} en la base de datos`);
  for (const h of hechos) { const f = bd.filter((x) => x.codigo === h.codigo); ok(f.length === 1 && MC.euros(f[0].total).replace(/\u00a0/g, ' ') === h.total && h.total === h.visto, `el pedido ${h.codigo} está una vez y con el total que vio`, JSON.stringify([h, f.map((x) => x.total)])); }
  ok(bd.length === hechos.length, 'no hay pedidos que nadie haya visto confirmados', `${bd.length} contra ${hechos.length}: ${bd.filter((x) => !hechos.some((h) => h.codigo === x.codigo)).map((x) => x.codigo)}`);
  ok(bd.every((x) => x.nota.length <= 200 && x.lineas.every((l) => l.cant >= 1 && l.cant <= 20)), 'notas y cantidades dentro de su límite');
  for (const [n, p] of [['barra', barra], ['jefa', jefa]]) {
    const v = await p.evaluate(() => [...window.MCPanel.pedidos.values()].map((x) => [x.codigo, x.estado, !!x.pagado, x.total]));
    const dif = bd.filter((x) => !v.some((y) => y[0] === x.codigo && y[1] === x.estado && y[2] === x.pagado && y[3] === x.total));
    ok(v.length === bd.length && !dif.length, `el panel de ${n} enseña todos los pedidos como están`, JSON.stringify([v.length, bd.length, dif.map((x) => [x.codigo, x.estado, x.pagado]), v.filter((y) => dif.some((x) => x.codigo === y[0]))]));
  }
  // una cobra y, antes de que la otra se entere, la otra lo pasa de estado: las dos tienen que verlo cobrado
  { const q = (await raiz("select id::text as id from public.pedidos where pago = 'efectivo' and estado <> 'cancelado' limit 1"))[0];
    if (q) { await raiz("update public.pedidos set estado = 'nuevo', pagado = false where id = $1::uuid", [q.id]); await espera(3500);
      const pulsa = (p, t) => p.evaluate((i, x) => { const b = [...document.querySelectorAll(`.comanda[data-id="${i}"] .com-acciones button`)].find((y) => y.textContent === x); if (b) b.click(); return !!b; }, q.id, t);
      const uno1 = await barra.evaluate((i) => { const m = document.querySelector(`.comanda[data-id="${i}"] .com-mas`); if (!m) return false; m.click(); const b = [...document.querySelectorAll('#cmBotones button')].find((x) => x.textContent === 'Ya ha pagado'); if (b) b.click(); return !!b; }, q.id); await espera(60); const dos = await pulsa(jefa, 'Listo'); await espera(3500);
      const v = await Promise.all([barra, jefa].map((p) => p.evaluate((i) => { const x = window.MCPanel.pedidos.get(i); return [x.estado, !!x.pagado]; }, q.id)));
      ok(uno1 && dos && JSON.stringify(v) === '[["servido",true],["servido",true]]', 'lo que cobra una persona lo ve cobrado la otra', JSON.stringify([uno1, dos, v])); } }
  // ---------- la carta: las dos a la vez
  for (const p of [barra, jefa]) await toca(p, '[data-pestana="carta"]'); await espera(200);
  const ids = MC.platos(await carta()).filter((x) => !x.agotado && !x.oculto).map((x) => x.id); const coge = () => ids.splice(azar(ids.length), 1)[0];
  const [a, b, c, d, e] = [coge(), coge(), coge(), coge(), coge()];
  const precio = uno(['3,45', '0.05', '500', '7.2', '12.999']); const nPrecio = MC.redondea(Number(precio.replace(',', '.')));
  await toca(barra, `${fila(a)} .interruptor input`); // agotado
  await pon(jefa, `${fila(b)} .fe-precio input`, precio.replace(',', '.')); await toca(jefa, '#b-guardar'); await espera(600);
  await Promise.all([toca(barra, `${fila(c)} .interruptor:not(.rojo) input`), toca(jefa, `${fila(d)} .interruptor input`)]); const libre = () => jefa.waitForFunction((s) => !document.querySelector(s).disabled, { timeout: 15000 }, `${fila(d)} .interruptor input`); /* mientras guarda está bloqueado: un toque ahí se pierde */ await espera(100); await libre(); await toca(jefa, `${fila(d)} .interruptor input`); await espera(100); await libre(); await espera(500); // las dos en el mismo instante
  let C = await carta(); const pl = (x) => MC.plato(C, x) || {};
  const juntos = () => pl(a).agotado === true && pl(b).precio === nPrecio && pl(c).oculto === true && !pl(d).agotado; for (let t = 0; t < 20 && !juntos(); t++) { await espera(500); C = await carta(); } // con el ordenador cargado, guardar tarda
  ok(juntos(), 'dos personas cambian la carta a la vez y no se pisan', JSON.stringify([a, pl(a).agotado, b, pl(b).precio, nPrecio, c, pl(c).oculto, d, pl(d).agotado]));
  // la jefa escribe sin guardar mientras la barra agota otro; luego guarda
  await pon(jefa, `${fila(d)} .fe-nombre textarea`, uno(['Café <b>especial</b>', 'Tarta de la abuela 🎂', "L'été & Cía"])); const nom = await jefa.$eval(`${fila(d)} .fe-nombre textarea`, (x) => x.value);
  await toca(barra, `${fila(e)} .interruptor input`); await espera(2500);
  ok(await jefa.$eval(`${fila(d)} .fe-nombre textarea`, (x) => x.value) === nom, 'lo que está a medio escribir no se borra solo');
  await toca(jefa, '#b-guardar'); await espera(700); C = await carta();
  ok(pl(d).nombre === nom && pl(e).agotado === true && pl(a).agotado === true, 'al guardar se juntan los cambios de las dos', JSON.stringify([pl(d).nombre, pl(e).agotado, pl(a).agotado]));
  // precios absurdos
  const antes = JSON.stringify((await carta()).secciones);
  for (const malo of ['0', '-3', '0.001', '99999', '', 'e']) { await pon(barra, `${fila(b)} .fe-precio input`, malo); }
  if (await vis(barra, '#b-guardar')) { await toca(barra, '#b-guardar'); await espera(500); } C = await carta();
  ok(JSON.stringify(C.secciones) === antes, 'un precio que no vale no cambia nada', String(pl(b).precio)); await toca(barra, '#b-descartar'); await espera(200);
  // producto nuevo con nombre raro, dos veces el mismo
  await jefa.evaluate(() => document.querySelectorAll('.sec-ed-cab button')[1].click()); /* la segunda sección: la primera son los desayunos, que no se piden pasadas las 12:30 */ await espera(1); await espera(150);
  await jefa.$eval('#n-nombre', (x) => { x.value = 'Roscón <script>alert(1)</script>'; }); await jefa.$eval('#n-precio', (x) => { x.value = '2.75'; }); await toca(jefa, '#b-nuevoOk'); await espera(200); await toca(jefa, '#b-guardar'); await espera(700);
  C = await carta(); const nuevo = MC.platos(C).find((x) => /^Roscón/.test(x.nombre)); ok(nuevo && nuevo.precio === 2.75, 'el producto nuevo queda en la carta');
  // sin conexión: el interruptor no miente
  await espera(2500); averia.panel = true; await toca(barra, `${fila(d)} .interruptor input`); await espera(500);
  ok(!await barra.$eval(`${fila(d)} .interruptor input`, (x) => x.checked), 'sin conexión, «Agotado» vuelve a como estaba'); averia.panel = false; C = await carta(); ok(!pl(d).agotado, 'y la carta no ha cambiado');
  // los QR que imprime el panel llevan la clave de su mesa
  const qrs = await jefa.evaluate(async () => { const v = []; const q = window.qrcode; window.qrcode = (...a) => { const o = q(...a), f = o.addData.bind(o); o.addData = (t) => { v.push(t); return f(t); }; return o; };
    document.querySelector('[data-pestana="mesas"]').click(); for (let i = 0; i < 40 && document.querySelectorAll('.qr-tarjeta').length < v.length + 1 && !v.some((x) => /barra/.test(x)); i++) await new Promise((r) => setTimeout(r, 50)); await new Promise((r) => setTimeout(r, 200)); window.qrcode = q; return { v, escrito: document.querySelector('#qrs').textContent }; });
  ok(qrs.v.length === C.mesas + 1 && qrs.v.every((u) => { const x = new URL(u); return x.hash === `#k=${K[x.searchParams.get('mesa')]}`; }) && !/#k=/.test(qrs.escrito), 'cada QR impreso lleva la clave de su mesa, y no se escribe debajo', JSON.stringify([qrs.v.length, qrs.v[0], qrs.escrito.slice(0, 80)]));
  const qr2 = (qrs.v.find((u) => /mesa=2#/.test(u)) || '').split('#k=')[1];
  // el cliente ve la carta nueva y no puede pedir lo agotado
  const cl = await pagina(await nav.createBrowserContext(), `${BASE}/WEB_mentacanela/?mesa=2#k=${qr2}`);
  await espera(500);
  ok(await cl.evaluate((x, y, z) => { const t = document.querySelector('#cartaBloques'); return t.textContent.includes(z) && !t.querySelector('script') && !document.querySelector(`#cartaBloques [data-anade="${y}"]`) && !document.querySelector(`#cartaBloques [data-anade="${x}"]:not([disabled])`); }, a, c, 'Roscón <script>'), 'el cliente ve la carta cambiada (sin lo quitado, lo agotado no se añade)', JSON.stringify([a, c]));
  ok(!cl.errores.length, 'sin errores en la carta cambiada', cl.errores[0]);
  // el precio cambia con el pedido abierto
  if (nuevo) {
    await toca(cl, `[data-anade="${nuevo.id}"]`); await espera(300); await toca(cl, '#barraBtn'); await espera(300);
    await espera(1500); await pon(barra, `${fila(nuevo.id)} .fe-precio input`, '3.10'); await toca(barra, '#b-guardar'); await espera(600);
    await toca(cl, '#pagos input[value="efectivo"]'); await toca(cl, '#pedidoEnviar'); await espera(900);
    ok(/precios han cambiado/.test(await texto(cl, '#pedidoError')) && await texto(cl, '#pedidoTotal') === '3,10 €', 'si el precio cambia mientras pide, se le avisa y ve el nuevo', `${await texto(cl, '#pedidoError')} | ${await texto(cl, '#pedidoTotal')}`);
    await toca(cl, '#pedidoEnviar'); await espera(900); ok(await cl.$eval('#confirmacion', (x) => x.open) && await texto(cl, '#okTotal') === '3,10 €', 'y puede pedirlo', `${await texto(cl, '#pedidoError')} | ${await texto(cl, '#okTotal')}`);
  }
  if (FOTOS) await jefa.screenshot({ path: path.join(FOTOS, `panel-${SEMILLA}.png`) });
  for (const [n, p] of [['barra', barra], ['jefa', jefa]]) ok(!p.errores.length, `panel de ${n} sin errores de JavaScript`, p.errores.slice(0, 2).join(' | '));
  const reg = await raiz('select quien, que, count(*)::int as n from public.registro group by 1, 2'); ok(reg.some((x) => x.quien === 'barra@ejemplo.es' && x.que === 'cambia la carta') && reg.some((x) => x.quien === 'jefa@ejemplo.es' && x.que === 'cambia la carta'), 'el registro distingue quién cambió la carta');
} catch (e) { fallos.push(`la simulación termina: ${e.stack}`); console.log(e.stack); }
console.log(`semilla ${SEMILLA}: ${bien} bien, ${fallos.length} mal${notas.length ? ` · avisos vistos: ${[...new Set(notas)].join(' / ')}` : ''}`);
nav.process()?.kill(); srv.close(); await db.close(); process.exit(fallos.length ? 1 : 0);
