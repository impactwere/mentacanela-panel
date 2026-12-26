// Aguante de la versión real: muchos clientes a la vez con una red que falla al azar en la mitad de las peticiones, tres paneles
// abiertos, miles de pedidos en pantalla y un turno entero acelerado. Todo en local, contra un servidor de mentira (falso.mjs).
//   python pruebas/servidor.py .. 8796   y   CHROME=<chrome.exe> node pruebas/aguante.mjs [http://127.0.0.1:8796]
import { espera } from './barrido.mjs';
import { BASE, cuenta, ok, servidor, nav, abre, vista, hasta, panel } from './falso.mjs';

const CARTA = `${BASE}/WEB_mentacanela/?mesa=4#k=${'a'.repeat(32)}`;
const est = (p) => p.evaluate(() => ({ conf: document.querySelector('#confirmacion').open, cod: document.querySelector('#okCodigo').textContent.trim(), err: document.querySelector('#pedidoError').hidden ? '' : document.querySelector('#pedidoError').textContent, b: document.querySelector('#pedidoEnviar').disabled }));
const mete = (p, k) => p.evaluate((n) => { const v = window.MC.platos(window.MCWeb.F()).filter((y) => !(y.grupos || []).length && !y.agotado); window.MCWeb.anadeLinea({ id: v[n % v.length].id, cant: 1, sel: {}, nota: '' }); }, k);
const envia = (p) => p.evaluate(() => { if (!document.querySelector('#pedido').open) window.MCWeb.abrePedido(); document.querySelector('#pagos input[value="efectivo"]').click(); document.querySelector('#pedidoEnviar').click(); });

async function caos() {
  const E = await servidor(); const paneles = [await panel(E), await panel(E), await panel(E)]; const visto = []; let intentos = 0, atascados = 0;
  const cl = await Promise.all(Array.from({ length: 10 }, () => abre(E, CARTA))); E.azar = 0.5;
  await Promise.all(cl.map(async (p, k) => { for (let r = 0; r < 4; r++) { await mete(p, k + r); let dado = false;
    for (let v = 0; v < 25 && !dado; v++) { await envia(p); intentos++; if (!await hasta(async () => { const x = await est(p); return x.conf || !x.b; }, 14000)) atascados++; const x = await est(p); if (x.conf) { visto.push(x.cod); dado = true; await p.evaluate(() => document.querySelector('#confirmacion').close()); } }
    if (!dado) atascados++; } }));
  const toca = async (p) => { for (let k = 0; k < 15; k++) { await p.evaluate(() => { const b = [...document.querySelectorAll('.com-acciones button')].filter((x) => !x.disabled && !/Anular/.test(x.textContent)); if (b.length) b[Math.floor(Math.random() * b.length)].click(); }); await espera(300); } }; await Promise.all(paneles.map(toca));
  E.azar = 0; E.falla = ''; const cods = E.pedidos.map((x) => x.codigo);
  ok(!atascados && visto.length === 40 && cods.length === 40 && new Set(visto).size === 40 && visto.every((c) => cods.includes(c)), `10 clientes y una red que falla la mitad de las veces: 40 pedidos en ${intentos} intentos, cada uno una sola vez`, JSON.stringify([visto.length, cods.length, atascados]));
  const igual = async (p) => p.evaluate((b) => { const m = window.MCPanel.pedidos; return m.size === b.length && b.every(([i, e, g]) => m.get(i) && m.get(i).estado === e && !!m.get(i).pagado === g); }, E.pedidos.map((x) => [x.id, x.estado, x.pagado]));
  const r = []; for (const p of paneles) r.push(await hasta(() => igual(p), 20000)); ok(r.every(Boolean), 'al volver la red, los tres paneles enseñan lo mismo que el servidor', JSON.stringify(r));
  ok(![...cl, ...paneles].some((p) => p.errores.length) && (await Promise.all(paneles.map(vista))).every((v) => v === 'app'), `nadie se queda fuera ni con errores (${E.falladas} respuestas rotas)`, JSON.stringify([...cl, ...paneles].flatMap((p) => p.errores).slice(0, 2)));
}
async function avalancha() {
  const E = await servidor(); for (let k = 0; k < 1000; k++) E.mete({ estado: k < 45 ? 'nuevo' : k < 90 ? 'preparando' : 'servido', creado: new Date(Date.now() - (k % 600) * 60e3).toISOString() });
  const p = await panel(E); const s = await p.createCDPSession(); await s.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const t0 = Date.now(); await p.reload({ waitUntil: 'load', timeout: 30000 }); await hasta(async () => await p.evaluate(() => window.MCPanel.pedidos.size) === 1000, 30000); const abreMs = Date.now() - t0;
  await hasta(async () => p.$('.mas-servidos'), 15000); const pulsa = await p.evaluate(async () => { const a = performance.now(); document.querySelector('[data-pestana=listos]').click(); document.querySelector('.mas-servidos').click(); document.querySelector('[data-pestana=comandas]').click(); await new Promise((r) => requestAnimationFrame(() => setTimeout(r))); return performance.now() - a; });
  for (let k = 0; k < 60; k++) E.mete(); const llegan = await hasta(async () => await p.evaluate(() => window.MCPanel.pedidos.size) === 1060, 15000);
  ok(abreMs < 12000 && pulsa < 3000 && llegan && !p.errores.length, `panel con 1.000 pedidos (90 abiertos) en una tablet lenta: abre en ${(abreMs / 1000).toFixed(1)} s, enseña los 910 listos en ${(pulsa / 1000).toFixed(1)} s y siguen entrando`, p.errores[0]);
}
async function turno() { // un turno de horas: entran y salen pedidos sin parar; la memoria no puede crecer sin fin
  const E = await servidor(); const p = await panel(E); const s = await p.createCDPSession(); await s.send('HeapProfiler.enable'); const mb = async () => { await s.send('HeapProfiler.collectGarbage'); return (await s.send('Runtime.getHeapUsage')).usedSize / 1e6; };
  const nodos = () => p.evaluate(() => document.querySelectorAll('*').length); const vuelta = async (n) => { for (let k = 0; k < n; k++) { E.pedidos = E.pedidos.slice(-30); for (let j = 0; j < 10; j++) E.mete({ estado: 'servido', pagado: true }); await p.evaluate(() => { const b = document.querySelectorAll('[data-pestana]'); b[Math.floor(Math.random() * b.length)].click(); for (const x of window.MCPanel.pedidos.values()) x.ts -= 3600e3; }); await espera(700); } };
  await vuelta(12); const a = await mb(), na = await nodos(); await vuelta(30); const b = await mb(), nb = await nodos();
  ok(b < a * 1.5 + 3 && nb < na * 2 + 500 && await p.evaluate(() => window.MCPanel.pedidos.size) < 400 && !p.errores.length, `turno largo acelerado: la memoria no se dispara (${a.toFixed(1)} → ${b.toFixed(1)} MB)`, JSON.stringify([na, nb, await p.evaluate(() => window.MCPanel.pedidos.size), p.errores[0]]));
}
async function parpadeo() { // la wifi del bar va y viene cada segundo
  const E = await servidor(); const p = await panel(E), c = await abre(E, CARTA); let sigue = true; const wifi = (async () => { while (sigue) { E.falla = 'corte'; await espera(900); E.falla = ''; await espera(700); } })(); let n = 0;
  for (let k = 0; k < 6; k++) { await mete(c, k); for (let v = 0; v < 12; v++) { await envia(c); await hasta(async () => { const x = await est(c); return x.conf || !x.b; }, 14000); if ((await est(c)).conf) { n++; await c.evaluate(() => document.querySelector('#confirmacion').close()); break; } await espera(300); } }
  sigue = false; await wifi; ok(n === 6 && E.pedidos.length === 6 && await hasta(async () => await p.evaluate(() => window.MCPanel.pedidos.size) === 6, 20000) && await vista(p) === 'app', 'wifi que se corta cada segundo: los 6 pedidos entran una vez y el panel los enseña', JSON.stringify([n, E.pedidos.length]));
}
const lanza = (f) => f().catch((e) => { cuenta.mal++; console.log(`  ✗ ${f.name}: ${e.stack}`); });
await lanza(avalancha); // mide tiempos: va sola
await Promise.all([caos, turno, parpadeo].map(lanza));
console.log(`${cuenta.bien} bien, ${cuenta.mal} mal`); nav.process()?.kill(); process.exit(cuenta.mal ? 1 : 0);
