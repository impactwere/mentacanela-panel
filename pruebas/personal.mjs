// El personal del bar toca el panel como puede: horarios a medias, precios con un cero de más, nombres raros, muchos productos
// nuevos, cambios de opinión… En modo «local» (nada sale a internet), con la carta del cliente abierta al lado para comparar.
//   python pruebas/servidor.py .. 8796   y   CHROME=<chrome.exe> node pruebas/personal.mjs [--semilla 1] [--pasos 60]
import { requiere, espera } from './barrido.mjs';
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('base', 'http://127.0.0.1:8796'), SEMILLA = Number(arg('semilla', 1)), PASOS = Number(arg('pasos', 60));
let sem = SEMILLA * 48271 % 2147483647; const azar = (n) => { sem = (sem * 48271) % 2147483647; return sem % n; }; const uno = (v) => v[azar(v.length)];
let bien = 0, mal = 0; const ok = (c, t, x = '') => { if (c) { bien++; console.log(`  ✓ ${t}`); } else { mal++; console.log(`  ✗ ${t} ${x}`); } };
const nav = await requiere('puppeteer-core').launch({ protocolTimeout: 30000, executablePath: process.env.CHROME, headless: true, args: ['--no-sandbox', '--lang=es-ES'] });
const ctx = await nav.createBrowserContext(); let acepta = true; const dialogos = [];
async function abre(u, w, h) {
  const p = await ctx.newPage(); p.errores = []; await p.setViewport({ width: w, height: h }); await p.setRequestInterception(true);
  p.on('request', (r) => { const x = r.url(); if (/\/conexion\.js/.test(x)) return r.respond({ status: 200, contentType: 'text/javascript', body: `window.MC_CONEXION={modo:'local',canal:'personal-${SEMILLA}',supabase:{url:'',clave:''},web:'${BASE}/WEB_mentacanela/'};` }); if (!x.startsWith(BASE) && !/^(data|blob):/.test(x) || /\.mp4/.test(x)) return r.abort(); r.continue(); });
  p.on('pageerror', (e) => p.errores.push(String(e.stack || e).slice(0, 300))); p.on('dialog', (d) => { dialogos.push(d.message()); (acepta ? d.accept() : d.dismiss()).catch(() => {}); });
  await p.goto(u, { waitUntil: 'load' }); await espera(300); return p;
}
const p = await abre(`${BASE}/WEB_mentacanela-panel/`, uno([1366, 1024, 768, 390]), 850);
const toca = (s, k = 0) => p.evaluate((x, i) => { const e = document.querySelectorAll(x)[i]; if (!e || e.disabled) return false; e.click(); return true; }, s, k);
const pon = (s, v, k = 0) => p.evaluate((x, val, i) => { const e = document.querySelectorAll(x)[i]; e.focus(); e.value = val; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); e.blur(); }, s, v, k);
const toast = () => p.$eval('#toast', (e) => (e.hidden ? '' : e.textContent));
const guardada = () => p.evaluate(() => JSON.parse(JSON.stringify(MCPanel.guardada())));
const publicada = () => p.evaluate((c) => { const P = JSON.parse(localStorage.getItem(`mc-carta-${c}`) || 'null'); return MC.aplicaParche(FICHA, P); }, `personal-${SEMILLA}`);
const guarda = async () => { await toca('#b-guardar'); await espera(250); };
const plato = (C, id) => { for (const s of C.secciones) for (const x of s.platos) if (x.id === id) return x; return null; };
await espera(400);

console.log('Comandas:');
for (let k = 0; k < 3; k++) { await toca('#b-probar'); await espera(200); }
{ const estados = () => p.evaluate(() => [...MCPanel.pedidos.values()].map((x) => x.estado).sort().join());
  const b = await p.evaluateHandle(() => [...document.querySelectorAll('.comanda .com-acciones button')].find((x) => x.textContent === 'Listo')); await b.evaluate((e) => e.scrollIntoView({ block: 'center' })); await espera(150);
  const r = await b.boundingBox(); await p.evaluate(() => { window.toques = []; addEventListener('click', () => window.toques.push(Math.round(performance.now())), true); }); for (let k = 0; k < 3; k++) { await p.mouse.click(r.x + r.width / 2, r.y + r.height / 2); await espera(120); } await espera(300);
  ok(await estados() === 'nuevo,nuevo,servido', 'tocar tres veces seguidas «Listo» solo mueve ese pedido', `${await estados()} · toques en ${await p.evaluate(() => window.toques.map((x) => x - window.toques[0]).join(', '))} ms`);
  await espera(400); const c = await p.evaluateHandle(() => [...document.querySelectorAll('.comanda .com-acciones button')].find((x) => x.textContent === 'Listo')); await c.evaluate((e) => e.click()); await espera(500);
  ok(await estados() === 'nuevo,servido,servido', 'y un momento después se puede con el siguiente', await estados()); }

console.log('Precios:');
await toca('[data-pestana="carta"]'); const id = await p.$eval('.fila-ed', (f) => f.dataset.id); const F = `.fila-ed[data-id="${id}"]`; const p0 = plato(await guardada(), id).precio;
acepta = false; dialogos.length = 0; await pon(`${F} .fe-precio input`, String(p0 * 10)); await guarda();
ok(dialogos.some((d) => /€/.test(d)) && plato(await publicada(), id).precio === p0, 'un cero de más: pregunta antes de publicar y, si dice que no, no cambia', JSON.stringify([dialogos, plato(await publicada(), id).precio]));
acepta = true; await pon(`${F} .fe-precio input`, (p0 + 0.1).toFixed(2)); dialogos.length = 0; await guarda();
ok(!dialogos.length && Math.abs(plato(await publicada(), id).precio - p0 - 0.1) < 0.001, 'una subida normal se guarda sin preguntar', JSON.stringify(dialogos));
await pon(`${F} .fe-precio input`, ''); await guarda(); ok(/precio/i.test(await toast()), 'un precio vacío: avisa y no dice «Guardado»', await toast()); await pon(`${F} .fe-precio input`, (p0 + 0.1).toFixed(2)); await guarda();

{ const s = `${F} .fe-precio input`, antes = await p.$eval(s, (e) => e.value); await p.$eval(s, (e) => e.scrollIntoView({ block: 'center' })); await p.focus(s); await p.hover(s); for (const d of [300, 300, -200]) { await p.mouse.wheel({ deltaY: d }); await espera(150); }
  ok(await p.$eval(s, (e) => e.value) === antes, 'la rueda del ratón encima de un precio no lo cambia', await p.$eval(s, (e) => e.value)); }

console.log('Nombres:');
await pon(`${F} .fe-nombre textarea`, '   '); await guarda(); ok(/nombre/i.test(await toast()) && plato(await publicada(), id).nombre.trim(), 'un nombre vacío: avisa', await toast());
await pon(`${F} .fe-nombre textarea`, 'Café de la casa'); await guarda();
const cl = await abre(`${BASE}/WEB_mentacanela/?mesa=2`, 390, 844);
ok(await cl.evaluate((x) => { const r = MC.validaLinea(MC.aplicaParche(FICHA, JSON.parse(localStorage.getItem(x[0]))), { id: x[1], cant: 1, sel: Object.fromEntries((MC.plato(FICHA, x[1]).grupos || []).map((g) => [g, FICHA.grupos[g].items.slice(0, FICHA.grupos[g].min || 1).map((i) => i.id)])) }, { dia: 2, min: 600 }); return r.ok && r.linea.nombre === 'Café de la casa'; }, [`mc-carta-personal-${SEMILLA}`, id]), 'el nombre nuevo sale también en el pedido y en la comanda');

console.log('Horario y ajustes:');
await toca('[data-pestana="ajustes"]'); const horas = '.dia-ed[data-dia="2"] input[type=time]'; const h0 = JSON.stringify((await publicada()).horario);
await pon(horas, '10:00'); await pon(horas, '', 1); await guarda(); ok(/miércoles|horario/i.test(await toast()) && JSON.stringify((await publicada()).horario) === h0, 'un horario a medias: avisa y no cierra el día', await toast());
await pon(horas, '10:00'); await pon(horas, '10:00', 1); await guarda(); ok(/miércoles|horario/i.test(await toast()), 'abrir y cerrar a la misma hora: avisa', await toast());
await pon(horas, '09:00'); await pon(horas, '14:00', 1); await pon(horas, '13:00', 2); await pon(horas, '20:00', 3); await guarda(); ok(/miércoles|horario/i.test(await toast()), 'dos turnos que se pisan: avisa', await toast());
await pon(horas, '18:00', 2); await pon(horas, '01:30', 3); await guarda(); ok(JSON.stringify((await publicada()).horario[2].tramos) === '[["09:00","14:00"],["18:00","01:30"]]', 'dos turnos, el segundo hasta la 1:30, bien', JSON.stringify((await publicada()).horario[2]));
acepta = false; dialogos.length = 0; for (let d = 0; d < 7; d++) if (!await p.$eval(`.dia-ed[data-dia="${d}"] input[type=checkbox]`, (e) => e.checked)) await toca(`.dia-ed[data-dia="${d}"] input[type=checkbox]`); await guarda();
ok(dialogos.some((d) => /cerrado/i.test(d)) && (await publicada()).horario.some((h) => h.tramos.length), 'los siete días cerrados: pregunta antes', JSON.stringify(dialogos)); acepta = true; await toca('#b-descartar'); await espera(100);
for (const m of ['0', '-1', '999', '', '2.7']) { await pon('#ajMesas', m); } await guarda(); ok((await publicada()).mesas >= 1 && (await publicada()).mesas <= 80 && Number.isInteger((await publicada()).mesas), 'un número de mesas imposible no se guarda', (await publicada()).mesas);
await toca('#ajEfectivo'); if (await p.$eval('#ajMovil', (e) => e.checked)) await toca('#ajMovil'); await guarda(); ok(/forma de pago/.test(await toast()), 'sin ninguna forma de pago: no deja', await toast()); await toca('#b-descartar'); await espera(100);

console.log('Muchos productos nuevos:');
await toca('[data-pestana="carta"]');
for (let k = 0; k < 64; k++) { await toca('.sec-ed-cab button', k % 3); await p.evaluate((x) => { document.querySelector('#n-nombre').value = x[0]; document.querySelector('#n-precio').value = x[1]; }, [uno([`Producto ${k}`, `🍰 ${k}`, `<i>${k}</i>`, `Ñoño "${k}" & cía`]), '2.5']); await toca('#b-nuevoOk'); await p.waitForFunction(() => !document.querySelector('#dlgNuevo').open); }
await guarda(); const enPanel = await p.$$eval('.fila-ed', (v) => v.length), enCarta = (await publicada()).secciones.reduce((n, s) => n + s.platos.length, 0);
ok(enPanel === enCarta, 'los que se ven en el panel son los que hay en la carta', `${enPanel} contra ${enCarta} · ${await toast()}`);

console.log(`Al azar (${PASOS} toques):`);
const raros = ['0', '-1', '1e9', '3,5', '3.555', '', ' ', '🍰', '<b>x</b>', 'x'.repeat(300), '25:99', '2.20'];
for (let k = 0; k < PASOS; k++) {
  acepta = azar(2) === 0; const t = azar(10);
  if (t < 2) await toca('[data-pestana]', azar(5));
  else if (t < 5) { const n = await p.$$eval('main:not([hidden]) button, main:not([hidden]) input[type=checkbox], dialog[open] button', (v) => v.length); if (n) await p.evaluate((i) => { const v = [...document.querySelectorAll('dialog[open]')].length ? document.querySelectorAll('dialog[open] button, dialog[open] input[type=checkbox]') : document.querySelectorAll('main:not([hidden]) button, main:not([hidden]) input[type=checkbox]'); const e = v[i % v.length]; if (e && !/imprimir/i.test(e.id + e.textContent)) e.click(); }, azar(5000)); }
  else if (t < 8) await p.evaluate((i, v) => { const c = [...document.querySelectorAll('dialog[open]')].length ? 'dialog[open]' : 'main:not([hidden])'; const x = document.querySelectorAll(`${c} input:not([type=checkbox])`); const e = x[i % (x.length || 1)]; if (!e) return; e.value = e.maxLength > 0 ? v.slice(0, e.maxLength) : v; /* como el teclado */ e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, azar(5000), uno(raros));
  else if (t === 8) await guarda(); else await p.keyboard.press('Escape');
  await espera(15);
}
await p.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close())); acepta = true; await toca('#b-descartar'); await espera(200);
const g = await guardada(), q = await publicada();
ok(JSON.stringify(g.secciones.map((s) => s.platos.map((x) => [x.id, x.nombre, x.precio, !!x.agotado, !!x.oculto]))) === JSON.stringify(q.secciones.map((s) => s.platos.map((x) => [x.id, x.nombre, x.precio, !!x.agotado, !!x.oculto]))) && JSON.stringify(g.horario) === JSON.stringify(q.horario), 'lo que cree el panel es lo que ve el cliente', JSON.stringify([g.secciones.flatMap((s, i) => { const m = new Map(q.secciones[i].platos.map((x) => [x.id, x])); const n = new Set(s.platos.map((x) => x.id)); return [...s.platos.filter((x) => !m.has(x.id)).map((x) => ['solo panel', x.id]), ...q.secciones[i].platos.filter((x) => !n.has(x.id)).map((x) => ['solo carta', x.id]), ...s.platos.filter((x) => { const y = m.get(x.id); return y && ['nombre', 'precio'].some((k) => x[k] !== y[k]) || y && ['agotado', 'oculto'].some((k) => !!x[k] !== !!y[k]); }).map((x) => [x, m.get(x.id)])]; }), JSON.stringify(g.horario) === JSON.stringify(q.horario) ? 'horario igual' : [g.horario, q.horario], g.secciones.map((s, i) => s.platos.map((x) => x.id).join() === q.secciones[i].platos.map((x) => x.id).join())]).slice(0, 1500));
ok(q.secciones.every((s) => s.platos.every((x) => x.precio >= 0.05 && x.precio <= 500 && x.nombre.trim())), 'ningún producto sin nombre ni con precio imposible');
await cl.reload({ waitUntil: 'load' }); await espera(400); ok(!cl.errores.length && await cl.$$eval('#cartaBloques [data-anade], #cartaBloques article, #cartaBloques li', (v) => v.length) > 20, 'la carta del cliente se abre bien con todo eso', cl.errores[0]);
ok(!await cl.$('#cartaBloques b > b, #cartaBloques i'), 'los nombres con HTML salen como texto');
ok(!p.errores.length, 'el panel no da errores de JavaScript', p.errores.slice(0, 2).join(' | '));
console.log(`\nsemilla ${SEMILLA}: ${bien} bien, ${mal} mal`); nav.process()?.kill(); process.exit(mal ? 1 : 0);
