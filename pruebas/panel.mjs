// Panel + carta juntos en un navegador de verdad, en modo «local» (nada sale a internet). Hay que servir la carpeta que
// contiene los dos repositorios, como en GitHub Pages (mismo origen):
//   python pruebas/servidor.py .. 8796
//   CHROME=<chrome.exe> node pruebas/panel.mjs [http://127.0.0.1:8796] [--fotos carpeta]
import { requiere, espera, PERMITIDOS } from './barrido.mjs';
import fs from 'node:fs';
import path from 'node:path';

const BASE = (process.argv.find((a) => /^https?:/.test(a)) || 'http://127.0.0.1:8796').replace(/\/$/, '');
const WEB = `${BASE}/WEB_mentacanela/`, PANEL = `${BASE}/WEB_mentacanela-panel/`;
const iF = process.argv.indexOf('--fotos'); const FOTOS = iF > 0 ? process.argv[iF + 1] : null;
const puppeteer = requiere('puppeteer-core');
const CANAL = `prueba-panel-${Date.now().toString(36)}`;
const HORA = Date.parse('2026-12-16T09:00:00Z'); // miércoles 10:00 en Madrid
let bien = 0, mal = 0;
const ok = (c, t, x = '') => { if (c) { bien++; console.log(`  ✓ ${t}`); } else { mal++; console.log(`  ✗ ${t} ${x}`); } };
const nav = await puppeteer.launch({ protocolTimeout: 20000, executablePath: process.env.CHROME, headless: true, args: ['--no-sandbox', '--lang=es-ES', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await nav.createBrowserContext();
async function abre(url, ancho = 1366, alto = 860) {
  const p = await ctx.newPage(); const errores = [];
  await p.setViewport({ width: ancho, height: alto, isMobile: ancho < 800, hasTouch: ancho < 800 });
  await p.setRequestInterception(true);
  p.on('request', (r) => {
    const u = r.url();
    if (/\/conexion\.js(\?|$)/.test(u)) return r.respond({ status: 200, contentType: 'text/javascript', body: `window.MC_CONEXION={modo:'local',canal:'${CANAL}',supabase:{url:'',clave:''},web:'${WEB}',panel:'${PANEL}'};` });
    if (!PERMITIDOS.test(u)) return r.abort();
    r.continue();
  });
  p.on('pageerror', (e) => errores.push(String(e.message || e)));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) errores.push(m.text()); });
  p.on('dialog', (d) => d.accept());
  await p.evaluateOnNewDocument((t) => { let mc; Object.defineProperty(window, 'MC', { configurable: true, get: () => mc, set: (v) => { mc = v; v.fijaReloj(t); } }); }, HORA);
  await p.goto(url, { waitUntil: 'networkidle0' });
  await espera(300);
  return { p, errores };
}
const texto = (p, s) => p.$eval(s, (e) => e.textContent);
const pideCliente = async (cli, id, pago = 'efectivo', nota = '') => {
  await cli.bringToFront();
  await cli.bringToFront();
  await cli.click(`[data-anade="${id}"]`); await espera(350);
  if (await cli.$eval('#ficha', (d) => d.open)) { await cli.evaluate(() => document.querySelectorAll('#fichaGrupos fieldset').forEach((fs) => { if (fs.querySelector('input[type=radio]') && !fs.querySelector('input:checked')) fs.querySelector('input').click(); })); await cli.click('#fichaAnadir'); await espera(300); }
  await cli.click('#barraBtn'); await espera(350);
  await cli.click(`#pagos input[value="${pago}"]`);
  if (nota) await cli.type('#pedidoNota', nota);
  await cli.click('#pedidoEnviar'); await espera(700);
  if (await cli.$eval('#confirmacion', (d) => d.open)) { await cli.keyboard.press('Escape'); await espera(200); }
};

try {
  const { p: pan, errores: ePan } = await abre(PANEL);
  console.log('Panel (1366 px):');
  await pan.bringToFront(); await espera(600);
  ok(!(await pan.$eval('#v-app', (e) => e.hidden)), 'se abre directamente en las comandas, sin puerta de entrada');
  ok(await pan.$eval('#demoAviso', (e) => /Demostración/.test(e.textContent) && e.getClientRects().length > 0), 'y dice que es una demostración');
  ok(await pan.evaluate(() => [...document.querySelectorAll('.carril button')].map((b) => b.querySelector('span').textContent).join()) === 'Comandas,Listos,Tomar nota,Carta,Ajustes' && !(await pan.$$eval('[data-salir]', (v) => v.some((b) => b.closest('#v-app') && b.getClientRects().length))), 'el menú tiene cinco sitios, sin «Salir» ni sonido');
  ok(await pan.$eval('#apSonido', (e) => !e.checked), 'el sonido está apagado de salida, en Ajustes');
  ok(!(await pan.$eval('#sinPedidos', (e) => e.hidden)), 'sin pedidos dice que aún no hay');
  ok((await pan.$$eval('[data-logo] svg', (x) => x.length)) >= 1, 'pinta el logotipo');

  const { p: cli, errores: eCli } = await abre(`${WEB}?mesa=2`, 390, 844);
  console.log('Cliente en la mesa 2 pide:');
  await pideCliente(cli, 'red-velvet', 'efectivo', '<b onmouseover=alert(1)>sin azúcar</b>');
  await espera(1700); // el panel ya ha arrancado: este pedido es «nuevo de verdad»
  await pideCliente(cli, 'tarta-zanahoria', 'efectivo');
  await espera(500);
  const nNuevo = await texto(pan, '#nNuevo');
  ok(nNuevo === '2', `llegan los 2 pedidos a «Comandas» (${nNuevo})`);
  ok((await pan.title()).startsWith('(2)'), `el título de la pestaña avisa: «${await pan.title()}»`);
  const tarj = await pan.$$eval('#l-nuevo .comanda', (xs) => xs.map((x) => x.textContent));
  ok(tarj[0].includes('Mesa 2') && tarj[0].includes('Red Velvet') && /5,00\s€/.test(tarj[0]), 'la comanda dice mesa, producto y total', tarj[0].slice(0, 160));
  ok(tarj[0].includes('<b onmouseover') && !(await pan.$('#l-nuevo .comanda b[onmouseover]')), 'la nota del cliente sale como texto');
  ok(tarj[0].includes('Por cobrar'), 'dice que está por cobrar');

  await pan.bringToFront();
  ok((await pan.$$eval('#l-nuevo .comanda', (v) => [...v[0].querySelectorAll('.com-acciones button')].map((b) => b.textContent).join())) === 'Ticket,Listo', 'cada comanda tiene dos botones: Ticket y Listo');
  const primera = await pan.$eval('#l-nuevo .comanda', (e) => e.dataset.id), toast = () => pan.$eval('#toast', (e) => (e.hidden ? '' : e.textContent));
  await pan.click('#l-nuevo .com-listo'); await espera(700);
  ok((await texto(pan, '#nServ')) === '1' && (await texto(pan, '#nNuevo')) === '1' && !(await pan.$(`#l-nuevo [data-id="${primera}"]`)), '«Listo» la descuelga y pasa a «Listos»');
  const cobrar = () => pan.evaluate(() => { const b = document.querySelector('#numCobrar'); return !b || b.hidden ? '' : b.textContent; });
  ok(await cobrar() === '1 por cobrar', 'el menú dice cuántas mesas de «Listos» faltan por cobrar', await cobrar());
  ok(/Mesa 2, listo/.test(await toast()), 'y lo dice, con «Deshacer»', await toast()); await pan.click('#toast button'); await espera(400);
  ok((await texto(pan, '#nServ')) === '0' && await pan.$(`#l-nuevo [data-id="${primera}"]`), '«Deshacer» la vuelve a colgar'); ok(await cobrar() === '', 'y deja de contar por cobrar', await cobrar()); await espera(400);
  await pan.click(`#l-nuevo [data-id="${primera}"] .com-listo`); await espera(700);
  await cli.bringToFront();
  await cli.click('#btnPedido'); await espera(500);
  ok(await cli.$eval('#pedido', (d) => d.open) && !(await cli.$('.seg-pasos')), 'el cliente ya no sigue estados: la bolsa abre «Mi pedido»');
  await cli.keyboard.press('Escape'); await espera(200);
  await pan.bringToFront();
  await pan.click('[data-pestana="listos"]'); await espera(200);
  ok((await texto(pan, '#l-servido h2')) === `Por cobrar${await texto(pan, '#l-servido .com-total')}`, 'en «Listos» se ve lo que falta por cobrar', await texto(pan, '#l-servido h2'));
  const bCobro = await pan.$$eval('#l-servido .com-acciones .btn', (bs) => bs.map((b) => b.textContent));
  ok(bCobro.includes('Cobrar'), 'ofrece «Cobrar»');
  await pan.click('#l-servido .com-acciones .btn:not(.com-ticket)'); await espera(500);
  ok((await texto(pan, '#l-servido .comanda')).includes('Cobrado') && /^Cobrados5,00/.test(await texto(pan, '#l-servido h2')), 'queda cobrado', await texto(pan, '#l-servido h2')); ok(await cobrar() === '', 'cobrada, el menú ya no la cuenta', await cobrar());

  // sin avisos de mesa (se quitaron)
  ok(!(await pan.$('#avisos')) && !(await cli.$('[data-aviso]')), 'ni la carta tiene botones de camarero/cuenta ni el panel zona de avisos');

  // pedido amañado: el móvil dice 1 € por una tarta de 5 €
  await cli.evaluate(() => { const e = window.MCWeb.enlace; return e.enviarPedido({ mesa: 3, pago: 'efectivo', nota: '', total: 1, alcohol: false, lineas: [{ id: 'red-velvet', nombre: 'Tarta Red Velvet', cant: 1, sel: {}, nota: '', unidad: 1, importe: 1 }] }); });
  await espera(600);
  const am = await pan.$$eval('#l-nuevo .comanda', (xs) => xs.map((x) => x.textContent).find((t) => t.includes('Mesa 3')) || '');
  ok(/no cuadra|decía 1,00/.test(am) && /5,00\s€/.test(am), 'un total amañado se detecta y se cobra el de la carta', am.slice(0, 200));

  // por dentro: el tique entero, y anular en dos pasos
  await pan.click('[data-pestana="comandas"]'); await espera(200); const quedan = Number(await texto(pan, '#nNuevo')); await pan.evaluate(() => [...document.querySelectorAll('#l-nuevo .comanda')].find((x) => x.textContent.includes('Mesa 3')).querySelector('.com-mas').click()); await espera(200);
  ok(await pan.$eval('#dlgComanda', (d) => d.open) && /TOTAL/.test(await texto(pan, '#cmPapel')), '«Más» enseña el tique como sale en papel');
  const bt = (t) => pan.evaluate((x) => { const b = [...document.querySelectorAll('#cmBotones button')].find((y) => y.textContent === x); if (b) b.click(); return !!b; }, t);
  await bt('Anular el pedido'); await espera(100); ok(Number(await texto(pan, '#nNuevo')) === quedan && /¿Anular/.test(await texto(pan, '#cmAviso')), 'anular pregunta antes'); await bt('No, dejarlo'); await espera(100); ok(!(await texto(pan, '#cmAviso')), 'y se puede decir que no');
  await bt('Anular el pedido'); await bt('Sí, anular'); await espera(500); ok(Number(await texto(pan, '#nNuevo')) === quedan - 1 && !(await pan.$eval('#dlgComanda', (d) => d.open)), 'al confirmar, desaparece de las comandas', await texto(pan, '#nNuevo'));

  // carta: agotar y cambiar precio
  await pan.click('[data-pestana="carta"]'); await espera(300);
  await pan.click('.fila-ed[data-id="red-velvet"] .interruptor.rojo input'); await espera(700);
  const agotadaCli = await cli.$eval('[data-anade="red-velvet"]', (b) => b.disabled || b.closest('.es-agotado') !== null || /Agotad/.test(b.closest('[data-id]').textContent));
  ok(agotadaCli, 'al marcar «Agotado» la carta del cliente lo enseña al momento');
  await pan.$eval('.fila-ed[data-id="tarta-zanahoria"] .fe-precio input', (i) => { i.value = '5.50'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  ok(!(await pan.$eval('#barraGuardar', (e) => e.hidden)), 'un precio cambiado pide guardar');
  await pan.click('#b-guardar'); await espera(700);
  const precioCli = await cli.$eval('[data-id="tarta-zanahoria"] .pr', (e) => e.textContent);
  ok(/5,50/.test(precioCli), `el precio nuevo llega a la carta (${precioCli})`);
  await pan.bringToFront(); await pan.reload({ waitUntil: 'networkidle0' }); await espera(800);
  const zan = await pan.$$eval('#l-nuevo .comanda', (xs) => xs.map((x) => x.textContent).find((t) => t.includes('Tarta de zanahoria')) || '');
  ok(zan && !/no cuadra|decía/.test(zan) && /5,00\s€/.test(zan), 'tras recargar, el pedido hecho antes del cambio de precio no da falsa alarma', zan.slice(0, 160));
  await pan.click('[data-pestana="carta"]'); await espera(300);

  // producto nuevo
  await pan.click('.sec-ed[data-sec="dulces"] .sec-ed-cab .btn'); await espera(300);
  await pan.type('#n-nombre', 'Tarta de queso'); await pan.type('#n-precio', '5'); await pan.click('#b-nuevoOk'); await espera(900); // se publica al añadirlo
  ok(/Tarta de queso/.test(await texto(cli, '#s-dulces')), 'un producto nuevo aparece en la carta del cliente');

  // ficha de edición: descripción y alérgenos llegan a la carta del cliente
  await pan.$eval('.fila-ed[data-id="gofre"] .fe-editar', (b) => b.click()); await espera(300); // la barra fija de arriba puede taparlo al hacer scroll
  ok(await pan.$eval('#dlgEditar', (d) => d.open), 'el botón «Editar» abre la ficha del producto');
  ok((await pan.$$('#e-alerg input')).length === 14, 'la ficha ofrece los 14 alérgenos');
  await pan.$eval('#e-desc', (i) => { i.value = 'Gofre recién hecho con dos ingredientes a elegir.'; });
  await pan.$eval('#e-alerg input[value="gluten"]', (i) => i.click()); await pan.$eval('#e-alerg input[value="huevos"]', (i) => i.click()); await pan.$eval('#e-alerg input[value="lacteos"]', (i) => i.click());
  await pan.$eval('#b-editarOk', (b) => b.click()); await espera(800);
  ok(!(await pan.$eval('#dlgEditar', (d) => d.open)), 'al guardar se cierra la ficha');
  ok((await pan.$$('.fila-ed[data-id="gofre"] .fe-alergs img')).length === 3, 'la fila del panel enseña los 3 alérgenos');
  const gofreCli = await cli.$eval('#p-gofre', (e) => [e.textContent, e.querySelectorAll('.alergs img').length]);
  ok(/recién hecho/.test(gofreCli[0]) && gofreCli[1] === 3, 'la descripción y los iconos de alérgenos llegan a la carta del cliente', JSON.stringify(gofreCli).slice(0, 160));

  // ajustes: mesas
  await pan.click('[data-pestana="ajustes"]'); await espera(200);
  await pan.$eval('#ajMesas', (i) => { i.value = '15'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await pan.click('#b-guardar'); await espera(600);
  await pan.click('[data-pestana="mesas"]'); await espera(400);
  const nQR = await pan.$$eval('.qr-tarjeta', (x) => x.length);
  ok(nQR === 16, `16 QR (15 mesas + barra): ${nQR}`);
  const urlQR = await pan.$$eval('.qr-url', (x) => x.map((e) => e.textContent));
  ok(urlQR[0] === `${WEB}?mesa=1` && urlQR[15] === `${WEB}?mesa=barra`, 'cada QR lleva su mesa en la dirección');
  ok((await pan.$$eval('.qr-cod svg rect, .qr-cod svg path', (x) => x.length)) > 16, 'los QR se dibujan');

  ok(ePan.length === 0, 'panel sin errores de JavaScript', ePan.join(' | '));
  ok(eCli.length === 0, 'carta sin errores de JavaScript', eCli.join(' | '));

  if (FOTOS) {
    fs.mkdirSync(FOTOS, { recursive: true });
    await pan.screenshot({ path: path.join(FOTOS, 'panel-qr-1366.png') });
    await pan.click('[data-pestana="comandas"]'); await espera(300);
    await pan.screenshot({ path: path.join(FOTOS, 'panel-comandas-1366.png') });
    await pan.click('[data-pestana="carta"]'); await espera(300);
    await pan.screenshot({ path: path.join(FOTOS, 'panel-carta-1366.png') });
    await pan.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true }); await pan.click('[data-pestana="comandas"]'); await espera(400);
    await pan.screenshot({ path: path.join(FOTOS, 'panel-comandas-390.png') });
    const anchos = await pan.evaluate(() => [innerWidth, document.documentElement.scrollWidth]);
    ok(anchos[1] <= anchos[0], `panel a 390 px sin desborde (${anchos.join(' / ')})`);
  }
} catch (e) { mal++; console.error('FALLO:', e); }
await nav.close();
console.log(`\n${bien} bien, ${mal} mal`);
process.exit(mal ? 1 : 0);
