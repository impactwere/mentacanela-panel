// Como un atacante, en local: la carta de la base de datos envenenada en todos sus textos o destrozada al azar, pedidos envenenados en el
// panel, direcciones trucadas y objetos con claves peligrosas. Nada puede ejecutar código, romper la página ni impedir que se pida.
//   python pruebas/servidor.py .. 8796   y   CHROME=<chrome.exe> node pruebas/hacker.mjs [http://127.0.0.1:8796]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { espera } from './barrido.mjs';
import { BASE, cuenta, ok, servidor, nav, abre, hasta, vista, panel } from './falso.mjs';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'); const MC = createRequire(import.meta.url)(path.join(RAIZ, 'nucleo.js'));
const t0 = fs.readFileSync(path.join(RAIZ, 'ficha.js'), 'utf8'), F0 = JSON.parse(t0.slice(t0.indexOf('=') + 1).trim().replace(/;\s*$/, ''));
const copia = (x) => JSON.parse(JSON.stringify(x)); const CARTA = `${BASE}/WEB_mentacanela/?mesa=4#k=${'a'.repeat(32)}`;
const S0 = Number(process.env.SEMILLA || 0); let sem = Number(process.env.SEMILLA || 7) * 48271; const azar = (n) => { sem = (sem * 48271) % 2147483647; return sem % n; };
const VENENOS = ['"><img src=x onerror="window.__h=1">', "'><svg onload=window.__h=1>", '<script>window.__h=1</script>', 'javascript:window.__h=1', '"><iframe srcdoc="<script>parent.__h=1</script>">', '" onmouseover="window.__h=1" x="', '</textarea></title></style><img src=x onerror=window.__h=1>', '${window.__h=1}{{constructor.constructor("window.__h=1")()}}'];
const sano = (p) => p.evaluate(() => ({ h: window.__h, malos: [...document.querySelectorAll('*')].filter((e) => e.matches('img[src="x"],iframe,script:not([src]):not([type])') || [...e.attributes].some((a) => /^on/i.test(a.name) || (/^(href|src|action|formaction)$/.test(a.name) && /^\s*javascript:/i.test(a.value)))).map((e) => e.outerHTML.slice(0, 120)), contamina: ({}).peligro })).then((x) => (!x.h && !x.malos.length && !x.contamina ? '' : JSON.stringify(x)));
const usa = async (p) => { // recorre lo que pinta datos: fichas, pedido, buscador y asistente
  await p.evaluate(async () => { const e = (ms) => new Promise((r) => setTimeout(r, ms)); for (const b of [...document.querySelectorAll('[data-abre]')].slice(0, 6)) { b.click(); await e(40); document.querySelector('#fichaAnadir')?.click(); await e(30); document.querySelectorAll('dialog[open]').forEach((d) => d.close()); }
    const q = document.querySelector('#buscar'); q.value = 'a'; q.dispatchEvent(new Event('input', { bubbles: true })); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#asisBtn')?.click(); for (const t of ['que hay de dulces', 'horario', 'donde estais', 'alergenos del gofre']) { const i = document.querySelector('#asisForm input, #asisForm textarea'); if (i) { i.value = t; document.querySelector('#asisForm').requestSubmit(); await e(120); } } window.MCWeb.abrePedido(); await e(100); }); };

async function envenena() {
  const r = []; for (const v of VENENOS) { const E = await servidor(); const pon = (o) => { for (const k of Object.keys(o)) { if (typeof o[k] === 'string' && !(k === 'id' && azar(2)) && !['tipo', 'soloHasta', 'desayunosHasta'].includes(k) && !/^\d\d:\d\d$/.test(o[k])) o[k] = k === 'id' ? `${o[k]}${v}` : v; else if (o[k] && typeof o[k] === 'object') pon(o[k]); } }; E.datos = copia(F0); pon(E.datos);
    const p = await abre(E, CARTA); if (!await hasta(() => p.evaluate((x) => document.querySelector('#cartaBloques').textContent.includes(x) && window.MCWeb.F().direccion === x, v), 20000)) r.push(`${v}: la prueba no ha llegado a usar la carta envenenada`); await usa(p).catch((e) => r.push(`${v}: ${e.message}`)); await espera(200); const s = await sano(p); if (s) r.push(`${v}: ${s}`); await p.browserContext().close(); }
  ok(!r.length, `carta envenenada de ${VENENOS.length} formas en todos sus textos: no se ejecuta nada`, r.slice(0, 2).join(' || ').slice(0, 700));
}
async function destroza(n, semilla) {
  const RAROS = [null, undefined, '', 'x', 0, -1, 1e9, NaN, [], {}, [null], [[]], true, { __proto__: null }, 'x'.repeat(5000)]; const malos = []; let usadas = 0; const E = await servidor(); sem = semilla * 48271;
  for (let k = 0; k < n; k++) { const D = copia(F0); const cambios = []; for (let j = 0; j < 1 + azar(4); j++) { let o = D, ruta = ''; for (let h = 0; h < 1 + azar(6); h++) { const ks = Object.keys(o); if (!ks.length) break; const x = ks[azar(ks.length)]; ruta += `.${x}`; if (o[x] && typeof o[x] === 'object' && h < 5 && azar(4)) o = o[x]; else { const v = RAROS[azar(RAROS.length)]; if (v === undefined) delete o[x]; else o[x] = v; cambios.push(`${ruta}=${JSON.stringify(v)?.slice(0, 20)}`); break; } } }
    E.datos = D; const p = await abre(E, CARTA); if (await p.evaluate((x) => JSON.stringify(window.MCWeb.F()) === x, JSON.stringify(D))) usadas++; await usa(p).catch((x) => p.errores.push(`usa: ${x.message.slice(0, 160)}`)); await p.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close())); const v = await p.evaluate(async () => { const b = document.querySelectorAll('#cartaBloques [data-anade]:not([disabled])').length; let e = ''; try { const x = window.MC.platos(window.MCWeb.F()).find((y) => !(y.grupos || []).length && !y.agotado && !y.oculto); window.MCWeb.anadeLinea({ id: x.id, cant: 1, sel: {}, nota: '' }); window.MCWeb.abrePedido(); await new Promise((r) => setTimeout(r, 60)); document.querySelector('#pagos input[value="efectivo"]').click(); } catch (z) { e = z.message; } return { b, e, tot: document.querySelector('#pedidoTotal').textContent, abierto: document.querySelector('#pedido').open }; });
    if (v.b < 1 || v.e || p.errores.length || !v.abierto || !/\d,\d\d/.test(v.tot)) malos.push(`${cambios} → ${JSON.stringify(v)} ${p.errores[0] || ''}`); await p.browserContext().close(); }
  ok(!malos.length && usadas > 0, `carta destrozada al azar ${n} veces (semilla ${semilla}, ${usadas} se usan y el resto se descartan): siempre se ve y se puede pedir`, `${malos.length} mal: ${malos.slice(0, 4).join(' || ').slice(0, 1100)}`);
}
async function panelVeneno() {
  const E = await servidor(); for (const v of VENENOS) E.mete({ nota: v, codigo: v.slice(0, 40), mesa: v, lineas: [{ id: v, nombre: v, cant: v, eleccion: v, nota: v, importe: v, unidad: 1 }] });
  for (const l of [null, 'x', [null], [[]], {}, [{ nombre: { a: 1 } }]]) E.mete({ lineas: l }); E.mete({ total: 'NaN', estado: 'otro', creado: 'ayer' }); E.mete({ codigo: 'BUENO', nota: 'pedido normal' });
  const p = await panel(E); await p.waitForFunction(() => document.body.innerHTML.includes('pedido normal'), { timeout: 8000 }).catch(() => {}); await espera(500); const s = await sano(p); ok(!s && !p.errores.length && (await p.content()).includes('pedido normal'), 'panel con pedidos envenenados o rotos: no se ejecuta nada y los buenos se ven', s.slice(0, 500) + p.errores[0]);
}
async function direcciones() {
  const E = await servidor(); const r = []; for (const u of ['?mesa=<script>window.__h=1</script>', '?mesa=4&mesa=5#k=x', '?mesa=1e1', '?mesa=__proto__', '?__proto__[peligro]=1&constructor[prototype][peligro]=1', '#plato-<img src=x onerror=window.__h=1>', '#plato-__proto__', '#plato-constructor', '#k=' + 'f'.repeat(99999), '?mesa=' + '9'.repeat(5000), '?mesa=%00%ff', '#javascript:window.__h=1'])
  { const p = await abre(E, `${BASE}/WEB_mentacanela/${u}`); const s = await sano(p); if (s || p.errores.length || !await p.$('#cartaBloques [data-anade]')) r.push(`${u.slice(0, 50)}: ${s} ${p.errores[0]}`); await p.browserContext().close(); }
  ok(!r.length, 'direcciones trucadas: la carta abre igual y no ejecuta nada', r.slice(0, 3).join(' || '));
}
function objetos() {
  const malo = JSON.parse('{"ver":1,"platos":{"__proto__":{"precio":0.01},"constructor":{"prototype":{"peligro":1}},"cafe":{"precio":-5,"nombre":{"toString":1}}},"nuevos":[{"sec":"__proto__","plato":{"id":"n-x","nombre":"x","precio":1}}],"borrados":["__proto__"],"horario":"x","mesas":1e9,"pagos":{"__proto__":{"movil":true}}}');
  const C = MC.aplicaParche(F0, malo); ok(({}).peligro === undefined && ({}).precio === undefined && MC.cartaValida(C) && JSON.stringify(C.secciones) === JSON.stringify(F0.secciones), 'cambios de carta con claves peligrosas (__proto__): se ignoran');
}
objetos(); const N = Number(process.env.VECES || 14);
await Promise.all([envenena, () => destroza(N, S0 + 3), () => destroza(N, S0 + 4), panelVeneno, direcciones].map((f) => f().catch((e) => { cuenta.mal++; console.log(`  ✗ ${e.stack}`); })));
console.log(`${cuenta.bien} bien, ${cuenta.mal} mal`); nav.process()?.kill(); process.exit(cuenta.mal ? 1 : 0);
