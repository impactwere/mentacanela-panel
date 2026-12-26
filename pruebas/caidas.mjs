// Caídas y confidencialidad en la versión real (modo «supabase»), con la librería de Supabase de verdad (vendor/supabase.js) y un
// servidor de mentira que falla de muchas maneras: cortes, errores 500, páginas HTML con código 200, respuestas vacías o colgadas.
//   python pruebas/servidor.py .. 8796   y   CHROME=<chrome.exe> node pruebas/caidas.mjs [http://127.0.0.1:8796]
import crypto from 'node:crypto';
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
    let mentira = false; { const id = await p.$eval('#l-nuevo .comanda', (e) => e.dataset.id); await p.evaluate(() => document.querySelector('#l-nuevo .com-listo').click()); const libre = await hasta(async () => !await p.$eval(`#l-nuevo .comanda[data-id="${id}"] .com-listo`, (b) => b.disabled), 14000); mentira = !libre || !await p.$(`#l-nuevo .comanda[data-id="${id}"]`); }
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
/** La jefa escribe un precio justo cuando se juntan los cambios de otra persona: lo que se ve escrito es lo que se guarda. */
async function aLaVez() {
  const E = await servidor(); const p = await panel(E); const F = await p.evaluate(() => JSON.parse(JSON.stringify(window.MCPanel.guardada()))); E.datos = F; E.parche = { ver: 1000, platos: {}, nuevos: [] };
  const [a, b, c] = F.secciones.flatMap((s) => s.platos).filter((x) => !x.agotado && !x.oculto).slice(0, 3).map((x) => x.id); const fila = (id) => `.fila-ed[data-id="${id}"]`;
  await p.click('[data-pestana="carta"]'); await espera(200);
  let otra = 0; E.antesDeGuardar = async () => { if (!otra++) { E.parche = { ver: 2000, platos: { [c]: { agotado: true } }, nuevos: [] }; await p.focus(`${fila(b)} .fe-precio input`); } }; // la otra persona, en medio
  // se busca y se pulsa en el mismo paso: en dos, con los relojes acelerados, la carta se repintaba en medio y el toque iba a un botón que ya no estaba
  await p.evaluate((s) => document.querySelector(s).click(), `${fila(a)} .interruptor input`); await hasta(async () => ((E.parche.platos || {})[a] || {}).agotado === true); await espera(300);
  await p.$eval(`${fila(b)} .fe-precio input`, (x) => { x.select(); }); await p.keyboard.type('4.35'); await p.$eval(`${fila(b)} .fe-nombre textarea`, (x) => { x.focus(); x.select(); }); await p.keyboard.type('Nombre nuevo');
  await p.evaluate(() => document.querySelector('#b-guardar').click()); await hasta(async () => ((E.parche.platos || {})[b] || {}).precio === 4.35); const P = E.parche.platos || {};
  ok(otra > 1 && (P[a] || {}).agotado === true && (P[c] || {}).agotado === true && (P[b] || {}).precio === 4.35 && P[b].nombre === 'Nombre nuevo' && !p.errores.length, 'carta · el precio y el nombre escritos mientras se juntan los cambios de otra persona se guardan', JSON.stringify([otra, a, P[a], b, P[b], c, P[c], p.errores]));
  await p.browserContext().close(); E.srv.close(); E.srv.closeAllConnections();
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
// Cambiar la contraseña con la librería de verdad: la primera vez, contraseña de ahora mal puesta, filtrada, sin red, aviso de que alguien la sabe
async function clave() {
  const E = await servidor(); E.user.user_metadata = {}; E.ajenas = 2; E.filtrada = 'cuatro-perros-verdes-juntos'; const buena = 'lluvia tren melocoton faro';
  const p = await abre(E, `${BASE}/WEB_mentacanela-panel/`, { ancho: 1280, rapido: 15 }); await hasta(async () => await vista(p) === 'entrar'); const di = () => p.$eval('#m-clave', (e) => e.textContent);
  await p.evaluate((c) => { document.querySelector('#e-correo').value = 'barra@ejemplo.es'; document.querySelector('#e-clave').value = c; document.querySelector('#f-entrar button[type=submit]').click(); }, CLAVE); await hasta(async () => await vista(p) === 'codigo');
  await p.$eval('#c-codigo', (e) => { e.value = '123456'; e.dispatchEvent(new Event('input', { bubbles: true })); }); ok(await hasta(async () => await vista(p) === 'clave') && !E.urls.some((u) => /rest\/v1\/pedidos/.test(u)), 'contraseña · la primera vez obliga a poner la propia antes de ver ningún pedido', await vista(p));
  const pon = async (a, n) => { await p.evaluate((x, y) => { document.querySelector('#m-clave').textContent = ''; document.querySelector('#k-actual').value = x; document.querySelector('#k-nueva').value = y; document.querySelector('#f-clave button[type=submit]').click(); }, a, n); await hasta(async () => !!await di() || await vista(p) === 'app', 9000); return di().catch(() => ''); };
  const r = [await pon('otra', buena), await pon(CLAVE, E.filtrada)]; E.falla = '500'; r.push(await pon(CLAVE, buena)); E.falla = 'corte'; r.push(await pon(CLAVE, buena)); E.falla = '';
  ok(/no es esa/.test(r[0]) && /filtración/.test(r[1]) && /No hay conexión/.test(r[2]) && /No hay conexión/.test(r[3]) && !E.cambios.length, 'contraseña · la de ahora mal, una filtrada, el servidor roto y sin red: lo explica sin detalles internos y no la cambia', JSON.stringify(r));
  await pon(CLAVE, buena); const dentro = await hasta(async () => await vista(p) === 'app'); const g = await guardado(p);
  ok(dentro && E.cambios.length === 1 && E.cierra.includes('others') && !g.includes(buena) && !E.urls.some((u) => /lluvia/.test(u)), 'contraseña · al cambiarla entra, se cierran las demás sesiones y no queda guardada en el aparato', JSON.stringify([dentro, E.cambios.length, E.cierra]));
  ok(await p.$eval('#claveAviso', (e) => !e.hidden && /desde otro sitio 2 veces/.test(e.textContent)), 'contraseña · si alguien la ha usado sin poner el código, el panel lo avisa', await p.$eval('#claveAviso', (e) => e.textContent));
  await p.click('#claveAviso button'); await hasta(async () => await vista(p) === 'clave'); E.mete(); await p.click('#claveVolver'); ok(await vista(p) === 'app' && await hasta(async () => await p.$$eval('.comanda', (v) => v.length) === 1), 'contraseña · mientras se cambia siguen llegando pedidos y se puede volver', await vista(p));
  await p.click('#claveAviso button').catch(() => p.evaluate(() => document.querySelector('#miCuenta button').click())); const abierta = await hasta(async () => await vista(p) === 'clave'); await p.evaluate(() => sessionStorage.setItem('salto', '125000')); ok(abierta && await hasta(async () => await vista(p) === 'app'), 'contraseña · si se queda abierta sin tocar, vuelve sola a las comandas', await vista(p));
  ok(!p.errores.length, 'contraseña · sin errores de JavaScript', p.errores.join(' | ')); await p.browserContext().close(); E.srv.close(); E.srv.closeAllConnections();
  // sin red al entrar: no es una contraseña mala ni gasta intentos
  const E2 = await servidor(); const q = await abre(E2, `${BASE}/WEB_mentacanela-panel/`, { ancho: 1280 }); await hasta(async () => await vista(q) === 'entrar'); E2.falla = 'corte'; let t = ''; for (let i = 0; i < 6; i++) { await q.evaluate((c) => { document.querySelector('#m-entrar').textContent = ''; document.querySelector('#e-correo').value = 'barra@ejemplo.es'; document.querySelector('#e-clave').value = c; document.querySelector('#f-entrar button[type=submit]').click(); }, CLAVE); await hasta(async () => !!await q.$eval('#m-entrar', (e) => e.textContent) && !await q.$eval('#f-entrar button[type=submit]', (b) => b.disabled)); t = await q.$eval('#m-entrar', (e) => e.textContent); }
  ok(/No hay conexión/.test(t) && !await q.evaluate(() => localStorage.getItem('mc-panel-freno')), 'entrar sin red · dice que no hay conexión, no «contraseña incorrecta», y no gasta intentos', t); await q.browserContext().close(); E2.srv.close(); E2.srv.closeAllConnections();
}
// La wifi se cae a mitad de respuesta: esas peticiones no pueden quedarse abiertas para siempre. El navegador solo deja seis a la vez por
// servidor, y con seis atascadas el panel no volvía a recibir un pedido hasta recargarlo.
// El canal en directo se abre con el pase que da el código (aal2), no con el provisional de la contraseña (aal1): con ese, Supabase acepta la
// suscripción pero no manda ni un pedido, y solo se veían al releer, hasta 15 segundos después. Se vio con el proyecto real el 23/12/2026.
async function enDirecto() {
  const E = await servidor(); const pases = [];
  E.srv.on('upgrade', (q, s) => {
    s.on('error', () => {}); s.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${crypto.createHash('sha1').update(`${q.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')}\r\n\r\n`);
    let b = Buffer.alloc(0); s.on('data', (d) => { b = Buffer.concat([b, d]);
      while (b.length > 1) { const n = b[1] & 127, c = n === 126 ? 4 : 2, l = n === 126 ? (b.length < 4 ? Infinity : b.readUInt16BE(2)) : n; if (b.length < c + 4 + l) break; // los mensajes del panel caben en 64 KB
        const m = b.subarray(c, c + 4), x = Buffer.from(b.subarray(c + 4, c + 4 + l)).map((v, i) => v ^ m[i % 4]).toString(); b = b.subarray(c + 4 + l);
        const pase = (x.match(/"access_token":"[^".]*\.([^".]*)\./) || [])[1]; if (pase) pases.push(JSON.parse(Buffer.from(pase, 'base64url')).aal); } }); });
  const p = await panel(E); await hasta(async () => pases.length > 0); await espera(500);
  ok(pases.at(-1) === 'aal2', 'panel · recién escrito el código, los pedidos llegan en directo (sin esperar a releer ni recargar la página)', JSON.stringify(pases)); await p.browserContext().close(); E.srv.closeAllConnections(); E.srv.close();
}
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
const TODAS = [carta, sesion, clave, aLaVez, () => panelCaidas(['corte', '500', 'objeto', 'nulo']), () => panelCaidas(['503', 'html', 'vacio']), () => panelCaidas(['cuelga']), confidencial, entradaDoble, enDirecto, aMedias, aMediasCliente]; // SOLO=entradaDoble: una sola
await Promise.all(TODAS.filter((f) => !process.env.SOLO || f.name === process.env.SOLO).map((f) => f().catch((e) => { cuenta.mal++; console.log(`  ✗ ${e.stack}`); })));
console.log(`${cuenta.bien} bien, ${cuenta.mal} mal`); nav.process()?.kill(); process.exit(cuenta.mal ? 1 : 0);
