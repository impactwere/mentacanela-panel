// Acceso real al panel (modo «supabase») en un navegador, con un Supabase de mentira: contraseña + código, permiso, cierre
// por inactividad, pantalla fija, tope de 16 horas y marcos ajenos. Nada sale a internet.
//   python pruebas/servidor.py .. 8796   y   CHROME=<chrome.exe> node pruebas/acceso.mjs [http://127.0.0.1:8796]
import { requiere, espera } from './barrido.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = (process.argv[2] || 'http://127.0.0.1:8796').replace(/\/$/, ''); const PANEL = `${BASE}/WEB_mentacanela-panel/`;
let bien = 0, mal = 0;
const ok = (c, t, x = '') => { if (c) { bien++; console.log(`  ✓ ${t}`); } else { mal++; console.log(`  ✗ ${t} ${x}`); } };

// la CSP solo deja hablar con el proyecto de conexion.js
const html = fs.readFileSync(path.join(RAIZ, 'index.html'), 'utf8'), con = fs.readFileSync(path.join(RAIZ, 'conexion.js'), 'utf8');
const urls = [...new Set([...con.matchAll(/https:\/\/[a-z0-9]+\.supabase\.co/g)].map((m) => m[0]))];
const csp = html.match(/connect-src ([^;]*)/)[1].split(' ').filter((x) => /supabase/.test(x));
ok(!/\*/.test(csp.join()) && urls.length > 0 && urls.every((u) => csp.includes(u) && csp.includes(u.replace('https', 'wss'))) && csp.length === urls.length * 2, 'la CSP solo permite el Supabase de conexion.js', csp.join(' '));

const falso = `(() => {
  const S = JSON.parse(sessionStorage.getItem('falso') || '{}'); const guarda = () => sessionStorage.setItem('falso', JSON.stringify(S));
  window.__S = S; const ll = window.__ll = []; const consulta = { select() { return this; }, gte() { return this; }, eq() { return this; }, order: async () => (window.__cuelga-- > 0 ? new Promise(() => {}) : (window.__leidas = (window.__leidas || 0) + 1, { data: [] })), update() { return this; }, maybeSingle: async () => ({ data: null }) };
  window.supabase = { createClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: S.dentro ? { user: { email: S.correo, user_metadata: sessionStorage.getItem('sinclave') ? {} : { clave_propia: '2026-01-01' } } } : null } }),
      updateUser: async (x) => { ll.push(['cambia', x]); sessionStorage.removeItem('sinclave'); return {}; },
      signInWithPassword: async ({ email, password, options }) => { ll.push(['entra', password, options]); if (password !== 'tres-patos-azules' && password !== 'buena') return { error: { status: 400, code: 'invalid_credentials', message: 'invalid' } }; S.dentro = true; S.correo = email; S.aal = 'aal1'; guarda(); return {}; },
      signOut: async (o) => { ll.push(['sale', o && o.scope]); if (!o) sessionStorage.removeItem('falso'); return {}; },
      mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: S.aal, currentAuthenticationMethods: S.t ? [{ method: 'totp', timestamp: S.t }, { method: 'password', timestamp: S.t }] : [] } }),
        listFactors: async () => ({ data: { totp: [{ id: 'f', status: 'verified' }], all: [{ id: 'f', status: 'verified' }] } }),
        challengeAndVerify: async ({ code }) => { if (code !== '123456') return { error: { status: 422, code: 'mfa_verification_failed', message: 'mal' } }; S.aal = 'aal2'; S.t = Math.floor((Date.now() - Number(sessionStorage.getItem('desfase') || 0)) / 1000); guarda(); return {}; } } },
    rpc: async (f) => { ll.push(f); return { data: f === 'es_admin' ? S.aal === 'aal2' : null }; },
    from: (t) => (t === 'pagos' ? { select() { return this; }, eq() { return this; }, order: async () => ({ data: [] }) } : consulta), // aquí se cuentan las lecturas de pedidos
    channel: () => ({ on() { return this; }, subscribe() {} }),
  }) };
})();`;
const nav = await requiere('puppeteer-core').launch({ executablePath: process.env.CHROME, headless: true, args: ['--no-sandbox', '--lang=es-ES'] });
const visible = (p) => p.evaluate(() => ['config', 'demo', 'entrar', 'alta', 'codigo', 'clave', 'nopermiso', 'app'].filter((v) => !document.querySelector(`#v-${v}`).hidden).join());
async function abre({ captcha = '' } = {}) {
  const c = await nav.createBrowserContext(); const p = await c.newPage(); p.errores = [];
  await p.setRequestInterception(true);
  p.on('request', (r) => {
    const u = r.url(); const js = (body) => r.respond({ status: 200, contentType: 'text/javascript', body });
    if (/\/conexion\.js/.test(u)) return js("window.MC_CONEXION={modo:'supabase',canal:'x',supabase:{url:'https://falso.supabase.co',clave:'x'" + (captcha ? `,captcha:'${captcha}'` : '') + '}};');
    if (captcha && u === PANEL) return r.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: html.replace("script-src 'self'", "script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com") }); // la CSP que dice PANEL.md
    if (captcha && u.startsWith('https://challenges.cloudflare.com/')) return js("window.turnstile={render(s,o){window.__robot=o;return 'w1'},reset(){window.__resets=(window.__resets||0)+1}}");
    if (/vendor\/supabase\.js/.test(u)) return js(falso);
    if (!u.startsWith(BASE) && !/^(data|blob):/.test(u)) return r.abort();
    r.continue();
  });
  p.on('pageerror', (e) => p.errores.push(String(e.message || e)));
  await p.evaluateOnNewDocument(() => { // reloj que se puede adelantar, y los temporizadores van 100 veces más rápido
    const real = Date.now.bind(Date); Date.now = () => real() + Number(sessionStorage.getItem('salto') || 0);
    const si = window.setInterval.bind(window); window.setInterval = (f, ms, ...a) => si(f, ms / 100, ...a);
  });
  await p.goto(PANEL, { waitUntil: 'load' }); await espera(300); return p;
}
async function entra(p, fija) {
  await p.type('#e-correo', 'encargado@ejemplo.es'); await p.type('#e-clave', 'tres-patos-azules'); if (fija) await p.click('#e-fija');
  await p.click('#f-entrar button[type=submit]'); await espera(300); const v = await visible(p);
  await p.type('#c-codigo', '123456'); await espera(500); return v;
}
const salta = async (p, horas) => { await p.evaluate((h) => sessionStorage.setItem('salto', String(h * 3600e3)), horas); await espera(1200); };
// lo que tiene que cerrarse se espera hasta 15 s (con el ordenador cargado, recargar la página tarda más de 1 s); si no se cierra, falla igual
const cerrado = async (p, motivo) => { for (let i = 0; i < 60; i++) { try { if (await visible(p) === 'entrar' && motivo.test(await p.$eval('#m-entrar', (e) => e.textContent))) return true; } catch (_) { /* recargando */ } await espera(250); } return false; };
try {
  let p = await abre();
  ok(await visible(p) === 'entrar', 'pide correo y contraseña, no hay demo');
  await p.type('#e-correo', 'encargado@ejemplo.es'); await p.type('#e-clave', 'mala'); await p.click('#f-entrar button[type=submit]'); await espera(300);
  ok(await visible(p) === 'entrar' && /incorrectos/.test(await p.$eval('#m-entrar', (e) => e.textContent)), 'contraseña mala: no pasa y no dice cuál de las dos falla');
  await p.$eval('#e-correo', (e) => { e.value = ''; }); await p.$eval('#e-clave', (e) => { e.value = ''; });
  ok(await entra(p) === 'codigo', 'con la contraseña sola no entra: pide el código');
  ok(await visible(p) === 'app', 'con contraseña y código entra');
  ok(await p.evaluate(() => window.__ll.filter((x) => x === 'registra_entrada').length) === 1, 'apunta la entrada una vez');
  await p.reload(); await espera(400);
  ok(await visible(p) === 'app' && !(await p.evaluate(() => window.__ll.includes('registra_entrada'))), 'al recargar sigue dentro y no la apunta otra vez');
  await salta(p, 0.4); ok(await visible(p) === 'app', 'a los 24 minutos sin tocar sigue dentro');
  await salta(p, 0.6); ok(await cerrado(p, /30 minutos/), 'a los 30 minutos sin tocar se cierra y lo explica');
  ok(!p.errores.length, 'sin errores de JavaScript', p.errores.join(' | '));
  p = await abre(); await entra(p, true);
  await salta(p, 3); ok(await visible(p) === 'app', 'la pantalla fija de la barra no se cierra por estar parada');
  await salta(p, 17); ok(await cerrado(p, /16 horas/), 'pero a las 16 horas pide entrar otra vez');
  p = await abre(); await p.type('#e-correo', 'a@ejemplo.es'); await p.type('#e-clave', 'tres-patos-azules'); await p.click('#f-entrar button[type=submit]'); await espera(300); await p.type('#c-codigo', '000000'); await espera(300);
  ok(await visible(p) === 'codigo', 'con un código malo no entra');
  for (const h of [30, -30]) { p = await abre(); await p.evaluate((x) => sessionStorage.setItem('desfase', String(x * 3600e3)), h); await entra(p); await espera(500);
    ok(await visible(p) === 'entrar' && /mal la fecha o la hora/.test(await p.$eval('#m-entrar', (e) => e.textContent)), `con el reloj del aparato ${h > 0 ? 'adelantado' : 'atrasado'}, lo dice`, await p.$eval('#m-entrar', (e) => e.textContent)); }
  p = await abre(); await entra(p, true); await p.evaluate(() => { window.__cuelga = 1; }); await espera(400); const l0 = await p.evaluate(() => window.__leidas); await espera(400); const l1 = await p.evaluate(() => window.__leidas);
  await salta(p, 0.01); ok(l0 === l1 && await p.evaluate(() => window.__leidas) > l1, 'una lectura colgada no deja el panel sin pedidos para siempre', JSON.stringify([l0, l1, await p.evaluate(() => window.__leidas)]));
  await p.evaluate(() => { window.__S.aal = 'aal1'; }); for (let i = 0; i < 40 && await visible(p).catch(() => null) !== 'entrar'; i++) await espera(250); // la página se recarga mientras se mira
  ok(await visible(p) === 'entrar' && /ya no tiene permiso/.test(await p.$eval('#m-entrar', (e) => e.textContent)), 'si pierde el permiso a mitad de servicio, lo dice en vez de quedarse sin pedidos', await visible(p));
  // ------------------------------------------------ intentos: cinco fallos y a esperar, aunque se recargue
  const di = (q, id) => q.$eval(id, (e) => e.textContent); const pulsa = async (q, clave) => { await q.evaluate((c) => { document.querySelector('#e-correo').value = 'encargado@ejemplo.es'; document.querySelector('#e-clave').value = c; document.querySelector('#f-entrar button[type=submit]').click(); }, clave); await espera(150); };
  const intentos = (q) => q.evaluate(() => window.__ll.filter((x) => x[0] === 'entra').length);
  p = await abre(); for (let i = 0; i < 4; i++) await pulsa(p, `mala${i}`); const t4 = await di(p, '#m-entrar'); await pulsa(p, 'mala5'); const t5 = await di(p, '#m-entrar'); await pulsa(p, 'tres-patos-azules');
  ok(/incorrectos/.test(t4) && /Espera 1 minuto /.test(t5) && await visible(p) === 'entrar' && await intentos(p) === 5, 'al quinto fallo hay que esperar, y mientras tanto ni la buena se envía', JSON.stringify([t4, t5, await intentos(p)]));
  await p.reload(); await espera(300); await pulsa(p, 'tres-patos-azules'); ok(await intentos(p) === 0 && /Espera/.test(await di(p, '#m-entrar')), 'recargar no quita la espera');
  await p.evaluate(() => sessionStorage.setItem('salto', '61000')); await pulsa(p, 'mala6'); const t6 = await di(p, '#m-entrar'); ok(/Espera 5 minutos/.test(t6), 'si vuelve a fallar, la espera es de 5 minutos', t6);
  await p.evaluate(() => sessionStorage.setItem('salto', String(61000 + 301e3))); await pulsa(p, 'tres-patos-azules'); await espera(200); await p.type('#c-codigo', '123456'); await espera(400); ok(await visible(p) === 'app' && await p.evaluate(() => localStorage.getItem('mc-panel-freno')) === null, 'pasada la espera entra, y la cuenta vuelve a cero', await visible(p));
  p = await abre(); await pulsa(p, 'tres-patos-azules'); await espera(200); for (let i = 0; i < 5; i++) { await p.evaluate((c) => { const e = document.querySelector('#c-codigo'); e.value = c; e.dispatchEvent(new Event('input', { bubbles: true })); }, `00000${i}`); await espera(200); }
  ok(await visible(p) === 'entrar' && /Espera 1 minuto /.test(await di(p, '#m-entrar')) && await p.evaluate(() => !sessionStorage.getItem('falso')), 'cinco códigos malos: cierra la sesión y vuelve a pedir la contraseña', await visible(p));
  // ------------------------------------------------ contraseña propia y larga
  const nueva = async (q, a, n) => { await q.evaluate((x, y) => { document.querySelector('#k-actual').value = x; document.querySelector('#k-nueva').value = y; document.querySelector('#f-clave button[type=submit]').click(); }, a, n); await espera(150); return di(q, '#m-clave'); };
  p = await abre(); await p.evaluate(() => sessionStorage.setItem('sinclave', '1')); await entra(p); ok(await visible(p) === 'clave' && !await p.evaluate(() => window.__ll.includes('registra_entrada')), 'la primera vez pide poner la contraseña propia antes de entrar', await visible(p));
  await p.reload(); await espera(400); ok(await visible(p) === 'clave', 'recargar no se lo salta');
  const malas = ['corta', 'mentacanela2026', 'MentaCanela-123456', 'encargado12345', 'Contraseña1234', '123456789012', 'aaaaaaaaaaaa', 'abcabcabcabc', 'abcdefghijklmn', 'qwertyuiop123', 'ñ'.repeat(40)]; const cuela = []; for (const m of malas) { const t = await nueva(p, 'x', m); if (!/corta|larga|adivinar/.test(t)) cuela.push(m, t); }
  ok(!cuela.length && !await p.evaluate(() => window.__ll.some((x) => x[0] === 'cambia')), `no acepta contraseñas cortas ni fáciles (${malas.length} probadas)`, cuela.join(' | '));
  ok(/distinta/.test(await nueva(p, 'lluvia tren faro mesa', 'lluvia tren faro mesa')), 'ni la misma que tenía');
  await nueva(p, 'provisional', 'lluvia tren faro mesa'); await espera(400); const c1 = await p.evaluate(() => window.__ll.find((x) => x[0] === 'cambia')?.[1]); ok(await visible(p) === 'app' && c1?.password === 'lluvia tren faro mesa' && c1.current_password === 'provisional' && !!c1.data.clave_propia && await p.evaluate(() => window.__ll.some((x) => x[0] === 'sale' && x[1] === 'others')), 'con una buena entra, manda también la de antes y cierra las demás sesiones', JSON.stringify(c1));
  p = await abre(); await pulsa(p, 'buena'); await espera(200); await p.type('#c-codigo', '123456'); await espera(400); ok(await visible(p) === 'clave' && /corta/.test(await di(p, '#claveSub')), 'quien tenga una contraseña corta tiene que cambiarla para entrar', await visible(p));
  // ------------------------------------------------ contra robots
  p = await abre({ captcha: 'clave-de-sitio' }); await pulsa(p, 'tres-patos-azules'); const s0 = await intentos(p), m0 = await di(p, '#m-entrar'); await p.evaluate(() => window.__robot.callback('prueba-1')); await pulsa(p, 'mala'); await pulsa(p, 'mala'); const s1 = await intentos(p); await p.evaluate(() => window.__robot.callback('prueba-2')); await pulsa(p, 'tres-patos-azules'); await espera(200);
  const l = await p.evaluate(() => window.__ll.filter((x) => x[0] === 'entra').map((x) => x[2]?.captchaToken)); ok(s0 === 0 && /robot/.test(m0) && s1 === 1 && l.join() === 'prueba-1,prueba-2' && await visible(p) === 'codigo', 'con la protección contra robots no se envía nada sin su prueba, y cada prueba vale una vez', JSON.stringify([s0, m0, s1, l, await visible(p)]));
  ok(!p.errores.length, 'sin errores de JavaScript en todo lo anterior', p.errores.join(' | '));
  // marco ajeno: la misma web dentro de otra página (otro origen: una página en blanco)
  const m = await (await nav.createBrowserContext()).newPage();
  await m.setContent(`<iframe src="${PANEL}" sandbox="allow-scripts allow-same-origin" width="800" height="600"></iframe>`); await espera(1500);
  const f = m.frames().find((x) => x !== m.mainFrame()); ok(f && await f.evaluate(() => document.documentElement.style.display) === 'none', 'dentro de una web ajena no se enseña');
} catch (e) { ok(false, 'la prueba termina', e.stack); }
console.log(`\n${bien} bien, ${mal} mal`);
nav.process()?.kill(); process.exit(mal ? 1 : 0);
