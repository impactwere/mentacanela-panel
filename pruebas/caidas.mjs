// Caídas y confidencialidad en la versión real (modo «supabase»), con la librería de Supabase de verdad (vendor/supabase.js) y un
// servidor de mentira que falla de muchas maneras: cortes, errores 500, páginas HTML con código 200, respuestas vacías o colgadas.
//   python pruebas/servidor.py .. 8796   y   CHROME=<chrome.exe> node pruebas/caidas.mjs [http://127.0.0.1:8796]
import { espera } from './barrido.mjs';
import { BASE, NOTA, CLAVE, cuenta, ok, servidor, nav, abre, vista, hasta, panel } from './falso.mjs';

const guardado = (p) => p.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
const limpio = (g) => !/refresco-secreto|access_token|eyJ|nota-secreta|Red Velvet.{0,40}cant/.test(g);

async function carta() {
  for (const falla of ['corte', '500', '503', '429', 'html', 'vacio', 'objeto', 'nulo', 'medias', 'guarda-500', 'guarda-html', 'guarda-vacio', 'guarda-medias']) {
    const E = await servidor(); const p = await abre(E, `${BASE}/WEB_mentacanela/?mesa=4#k=${'a'.repeat(32)}`);
    const envia = () => p.evaluate(() => { if (!document.querySelector('#pedido').open) window.MCWeb.abrePedido(); document.querySelector('#pagos input[value="efectivo"]').click(); document.querySelector('#pedidoEnviar').click(); });
    const est = () => p.evaluate(() => ({ conf: document.querySelector('#confirmacion').open, cod: document.querySelector('#okCodigo').textContent, err: document.querySelector('#pedidoError').hidden ? '' : document.querySelector('#pedidoError').textContent, b: document.querySelector('#pedidoEnviar').disabled, carro: window.MCWeb.carro().length }));
    await p.evaluate(() => { const x = window.MC.platos(window.MCWeb.F()).find((y) => !(y.grupos || []).length && !y.agotado); window.MCWeb.anadeLinea({ id: x.id, cant: 1, sel: {}, nota: '' }); });
    E.falla = falla; await envia(); await hasta(async () => { const x = await est(); return x.conf || (x.err && !x.b); }, 5000); const a = await est(); E.falla = ''; if (!a.conf) { await espera(100); await envia(); await hasta(async () => (await est()).conf, 5000); } const b = await est();
    ok(!a.conf && a.err && !/relation|10\.0\.0|undefined|JSON/.test(a.err) && !a.b && a.carro === 1 && b.conf && /^[A-Z0-9]{5}$/.test(b.cod.trim()) && E.pedidos.length === 1 && !p.errores.length, `carta · ${falla}: no lo da por enviado, lo explica sin detalles internos y al repetir entra una vez`, JSON.stringify([a, b, E.pedidos.length, p.errores[0]]));
    await p.browserContext().close(); E.srv.close(); E.srv.closeAllConnections();
  }
}
async function panelCaidas(fallas) {
  const E = await servidor(); E.mete(); const p = await panel(E); const n = () => p.$$eval('.comanda', (v) => v.length); const con = () => p.$eval('#conexion', (e) => e.dataset.ok);
  await hasta(async () => await n() === 1); ok(await vista(p) === 'app' && await n() === 1, 'panel · entra con la librería real y ve el pedido', await vista(p));
  for (const falla of fallas) {
    const antes = await n(); E.falla = falla; const avisa = await hasta(async () => await con() === 'no', 25000); const siguen = await n();
    let mentira = false; { const id = await p.$eval('#l-nuevo .comanda', (e) => e.dataset.id); await p.evaluate(() => document.querySelector('#l-nuevo .com-acciones button').click()); const libre = await hasta(async () => !await p.$eval(`#l-nuevo .comanda[data-id="${id}"] .com-acciones button`, (b) => b.disabled), 14000); mentira = !libre || !await p.$(`#l-nuevo .comanda[data-id="${id}"]`); }
    E.mete(); E.falla = ''; const vuelve = await hasta(async () => await n() === antes + 1 && await con() === 'si', 16000);
    ok(avisa && siguen === antes && !mentira && vuelve && await vista(p) === 'app', `panel · ${falla}: avisa, no pierde pedidos ni miente al tocar, y al volver aparece lo que entró`, JSON.stringify({ avisa, siguen, antes, mentira, vuelve, v: await vista(p), n: await n() }));
  }
  E.falla = '503'; await p.reload({ waitUntil: 'load' }); await hasta(async () => /No hay conexión/.test(await p.$eval('#m-entrar', (e) => e.textContent)), 20000); const v1 = await vista(p), t1 = await p.$eval('#m-entrar', (e) => e.textContent); E.falla = '';
  ok(v1 === 'entrar' && /No hay conexión/.test(t1) && await hasta(async () => await vista(p) === 'app', 9000), 'panel · recargar con el servidor caído: lo dice, no echa a nadie y entra solo al volver', JSON.stringify([v1, t1, await vista(p)]));
  ok(!p.errores.length, 'panel · sin errores de JavaScript en las caídas', p.errores.slice(0, 2).join(' | ')); await p.browserContext().close(); E.srv.close(); E.srv.closeAllConnections();
}
async function confidencial() {
  for (const [t, falla] of [['con red', ''], ['sin red', 'corte'], ['con el servidor caído', '500']]) {
    const E = await servidor(); E.mete(); const p = await panel(E); const dentro = await guardado(p);
    if (!falla) { ok(!/nota-secreta/.test(dentro) && !dentro.includes(CLAVE), 'dentro del panel · ni pedidos ni contraseña se guardan en el aparato', dentro.slice(0, 300));
      ok(!E.urls.some((u) => /nota-secreta|contrase|eyJ|123456/.test(decodeURIComponent(u))) && !p.dicho.some((x) => /nota-secreta|eyJ|refresco/.test(x)) && !p.fuera.length, 'dentro del panel · nada sensible en direcciones, consola ni hacia otros sitios', JSON.stringify(p.fuera.slice(0, 2))); }
    E.falla = falla; await p.evaluate(() => document.querySelector('#v-app [data-salir]').click()); await hasta(async () => await vista(p) === 'entrar', 15000); await espera(300);
    E.falla = ''; const g = await guardado(p); await p.reload({ waitUntil: 'load' }); await espera(700); const v = await vista(p); const html = await p.content();
    ok(v === 'entrar' && limpio(g) && !html.includes(NOTA), `salir ${t} · la sesión se cierra de verdad y no queda nada en el aparato`, JSON.stringify([v, limpio(g), html.includes(NOTA)])); await p.browserContext().close(); E.srv.close(); E.srv.closeAllConnections();
  }
  { const E = await servidor(); E.mete(); const p = await panel(E); E.falla = 'corte'; await p.evaluate(() => sessionStorage.setItem('salto', String(31 * 60e3))); await hasta(async () => await vista(p) === 'entrar', 15000); const g = await guardado(p); E.falla = ''; await p.reload({ waitUntil: 'load' }); await espera(700);
    ok(await vista(p) === 'entrar' && limpio(g), 'inactividad sin red · a los 30 minutos también se cierra', await vista(p)); await p.browserContext().close(); E.srv.close(); E.srv.closeAllConnections(); }
  { const E = await servidor(); E.mete(); const p = await panel(E); E.permiso = false; const f = await hasta(async () => ['entrar', 'nopermiso'].includes(await vista(p)), 9000); await espera(300); ok(f && !(await p.content()).includes(NOTA) && limpio(await guardado(p)), 'si se le quita el permiso, los pedidos desaparecen de su pantalla'); await p.browserContext().close(); E.srv.close(); E.srv.closeAllConnections(); }
  { const E = await servidor(); E.mete({ creado: new Date(Date.now() - 11.9 * 3600e3).toISOString() }); const p = await panel(E); const a = await p.$$eval('.comanda', (v) => v.length); E.pedidos = []; await p.evaluate(() => { sessionStorage.setItem('mc-panel-fija', '1'); sessionStorage.setItem('salto', String(3600e3)); }); await espera(4000);
    ok(a === 1 && await vista(p) === 'app' && !(await p.content()).includes(NOTA) && await p.evaluate(() => window.MCPanel.pedidos.size) === 0, 'pantalla siempre abierta · los pedidos de más de 12 horas se quitan, con sus notas', JSON.stringify([a, await vista(p)])); await p.browserContext().close(); E.srv.close(); E.srv.closeAllConnections(); }
}
async function sesion() {
  { const E = await servidor(); const p = await abre(E, `${BASE}/WEB_mentacanela-panel/`, { ancho: 1280, rapido: 15 }); await hasta(async () => await vista(p) === 'entrar'); const cod = async (c) => { await p.$eval('#c-codigo', (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, c); await espera(500); };
    await p.evaluate((c) => { document.querySelector('#e-correo').value = '  Barra@Ejemplo.ES '; document.querySelector('#e-clave').value = c; const b = document.querySelector('#f-entrar button[type=submit]'); b.click(); b.click(); }, CLAVE); await hasta(async () => await vista(p) === 'codigo');
    await cod('999999'); await hasta(async () => !!await p.$eval('#m-codigo', (e) => e.textContent)); const m = await p.$eval('#m-codigo', (e) => e.textContent); await cod('123 456'); await hasta(async () => await vista(p) === 'app');
    ok(E.correos.length === 1 && E.correos[0] === 'barra@ejemplo.es' && /incorrecto/.test(m) && await vista(p) === 'app', 'entrar · correo con mayúsculas y espacios, doble toque, código equivocado y código con un espacio', JSON.stringify([E.correos, m, await vista(p)])); await p.browserContext().close(); }
  { const E = await servidor(); E.vida = 60; E.mete(); const p = await panel(E); await p.evaluate(() => sessionStorage.setItem('mc-panel-fija', '1')); await espera(2500); const r = E.renovadas; E.falla = 'corte'; await espera(6000); const v = await vista(p); E.falla = ''; E.mete(); const vuelve = await hasta(async () => await p.$$eval('.comanda', (x) => x.length) === 2, 20000);
    ok(r > 0 && v === 'app' && vuelve, 'la sesión se renueva sola, y si coincide con un corte de red sigue dentro al volver', JSON.stringify([r, v, vuelve]));
    E.vida = 6; const r2 = E.renovadas; await hasta(async () => E.renovadas > r2 + 1); E.renueva = false; const sale = await hasta(async () => await vista(p) === 'entrar', 20000); const t = await p.$eval('#m-entrar', (e) => e.textContent);
    ok(sale && /Entra otra vez/.test(t), 'si el servidor anula la sesión en pleno servicio, el panel lo dice y pide entrar (no se queda en «sin conexión»)', JSON.stringify([await vista(p), t, await p.$eval('#conexion', (e) => e.textContent.trim())])); await p.browserContext().close(); }
}
// Con la wifi mala, una comprobación de entrada se queda a medias y mientras tanto la persona entra a mano. Cuando la primera falla, no puede
// sacar del panel a quien ya está dentro: se quedaba en la pantalla de entrar, con los pedidos llegando sin que nadie los viera.
async function entradaDoble() {
  const E = await servidor(); E.mete(); const p = await panel(E); E.falla = '503'; await p.reload({ waitUntil: 'load' }); const aviso = () => p.$eval('#m-entrar', (e) => e.textContent); await hasta(async () => /No hay conexión/.test(await aviso()), 20000);
  E.falla = 'cuelga'; await espera(6000); E.falla = ''; // el reintento de los 5 segundos se queda colgado (se corta a los 12)
  await p.evaluate((c) => { document.querySelector('#e-correo').value = 'barra@ejemplo.es'; document.querySelector('#e-clave').value = c; document.querySelector('#f-entrar button[type=submit]').click(); }, CLAVE);
  await hasta(async () => ['codigo', 'app'].includes(await vista(p)), 10000); if (await vista(p) === 'codigo') await p.$eval('#c-codigo', (e) => { e.value = '123456'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  const entra = await hasta(async () => await vista(p) === 'app', 20000); let echado = false; for (let i = 0; i < 70 && !echado; i++) { await espera(250); echado = await vista(p) !== 'app'; }
  ok(entra && !echado && await p.$$eval('.comanda', (v) => v.length) === 1, 'panel · una comprobación vieja que falla tarde no echa a quien ya ha entrado', JSON.stringify([entra, await vista(p), await aviso()])); await p.browserContext().close(); E.srv.close(); E.srv.closeAllConnections();
}
// La wifi se cae a mitad de respuesta: esas peticiones no pueden quedarse abiertas para siempre. El navegador solo deja seis a la vez por
// servidor, y con seis atascadas el panel no volvía a recibir un pedido hasta recargarlo.
async function aMedias() {
  const E = await servidor(); E.mete(); const p = await panel(E); const n = () => p.$$eval('.comanda', (v) => v.length); await hasta(async () => await n() === 1);
  E.falla = 'atasca'; await espera(20000); E.falla = ''; E.mete(); const t0 = Date.now(), vuelve = await hasta(async () => await n() === 2, 35000);
  ok(vuelve, `panel · respuestas que se quedan a medias: al volver la red entra el pedido (${Date.now() - t0} ms)`, JSON.stringify(await n())); await p.browserContext().close(); E.srv.closeAllConnections(); E.srv.close();
}
async function aMediasCliente() {
  const E = await servidor(); const p = await abre(E, `${BASE}/WEB_mentacanela/?mesa=4#k=${'a'.repeat(32)}`); await p.evaluate(() => { const x = window.MC.platos(window.MCWeb.F()).find((y) => !(y.grupos || []).length && !y.agotado); window.MCWeb.anadeLinea({ id: x.id, cant: 1, sel: {}, nota: '' }); });
  E.falla = 'atasca'; await p.evaluate(() => { window.MCWeb.abrePedido(); document.querySelector('#pagos input[value="efectivo"]').click(); document.querySelector('#pedidoEnviar').click(); });
  const libre = await hasta(() => p.evaluate(() => !document.querySelector('#pedidoError').hidden && !document.querySelector('#pedidoEnviar').disabled), 25000);
  ok(libre, 'carta · la respuesta del pedido se queda a medias: lo dice y deja volver a enviar (no se queda en «Enviando…»)', await p.$eval('#pedidoEnviar', (b) => b.textContent)); await p.browserContext().close(); E.srv.closeAllConnections(); E.srv.close();
}
const TODAS = [carta, sesion, () => panelCaidas(['corte', '500', 'objeto', 'nulo']), () => panelCaidas(['503', 'html', 'vacio']), () => panelCaidas(['cuelga']), confidencial, entradaDoble, aMedias, aMediasCliente]; // SOLO=entradaDoble: una sola
await Promise.all(TODAS.filter((f) => !process.env.SOLO || f.name === process.env.SOLO).map((f) => f().catch((e) => { cuenta.mal++; console.log(`  ✗ ${e.stack}`); })));
console.log(`${cuenta.bien} bien, ${cuenta.mal} mal`); nav.process()?.kill(); process.exit(cuenta.mal ? 1 : 0);
