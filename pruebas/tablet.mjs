// El panel en la tablet o el terminal de la barra: tamaños de pantalla, «Tomar nota» y los tickets (RawBT, Bluetooth, serie y ventana de imprimir).
//   python pruebas/servidor.py .. 8796 · CHROME=<chrome.exe> node pruebas/tablet.mjs [http://127.0.0.1:8796] [--fotos carpeta]
import fs from 'node:fs';
import { espera } from './barrido.mjs';
import { BASE, ok, cuenta, nav, servidor, panel, hasta, NOTA } from './falso.mjs';

const iF = process.argv.indexOf('--fotos'), FOTOS = iF > 0 ? process.argv[iF + 1] : null; if (FOTOS) (await import('node:fs')).mkdirSync(FOTOS, { recursive: true });
const ANDROID = 'Mozilla/5.0 (Linux; Android 13; T3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
let n = 0;
/** Panel en modo local (sin servidor) con el tamaño y el aparato que se pidan. */
async function local({ w = 1280, h = 600, d = 1.5, ua = '', antes = null } = {}) {
  const p = await (await nav.createBrowserContext()).newPage(); p.errores = []; p.setDefaultTimeout(10000);
  p.on('pageerror', (e) => p.errores.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load|net::ERR/.test(m.text())) p.errores.push(m.text()); }); p.on('dialog', (x) => x.accept());
  if (ua) await p.setUserAgent(ua); await p.setViewport({ width: w, height: h, deviceScaleFactor: d, isMobile: true, hasTouch: true });
  await p.setRequestInterception(true); const canal = `tablet-${process.pid}-${++n}`;
  p.on('request', (r) => { const u = r.url(); if (/\/conexion\.js/.test(u)) return r.respond({ status: 200, contentType: 'text/javascript', body: `window.MC_CONEXION={modo:'local',canal:'${canal}',web:'${BASE}/WEB_mentacanela/'};` }); if (!u.startsWith(BASE) && !/^(data|blob):/.test(u)) return r.abort(); r.continue(); });
  await p.evaluateOnNewDocument((t) => { let mc; Object.defineProperty(window, 'MC', { configurable: true, get: () => mc, set: (v) => { mc = v; v.fijaReloj(t); } }); }, Date.parse('2026-12-16T09:00:00Z'));
  if (antes) await p.evaluateOnNewDocument(antes);
  await p.goto(`${BASE}/WEB_mentacanela-panel/`, { waitUntil: 'load', timeout: 45000 }); await p.waitForSelector('#p-comandas:not([hidden])'); return p;
}
const pesta = async (p, t) => { if (t === 'mesas' || t === 'movil') await p.evaluate(() => document.querySelector('[data-pestana="ajustes"]').click()); await p.click(`[data-pestana="${t}"]`); }; // los QR se abren desde Ajustes
const toca = (p, txt) => p.evaluate((x) => { const b = [...document.querySelectorAll('#notaPlatos .plato')].find((y) => y.textContent.includes(x)); if (!b) throw new Error(`no está «${x}»`); b.click(); }, txt);
const mesa = (p, m) => p.$eval(`#notaMesas input[value="${m}"]`, (i) => i.click());
const txt = (p, s) => p.$eval(s, (e) => e.textContent);
const pruebas = (p, c) => p.evaluate(async (k) => { for (let i = 0; i < k; i++) { document.querySelector('#b-probar').click(); await new Promise((r) => setTimeout(r, 60)); } }, c);

/** Lo que se sale de su sitio o es demasiado pequeño para el dedo en lo que se ve ahora mismo. */
const revisa = (p) => p.evaluate(() => {
  const mal = [], z = parseFloat(getComputedStyle(document.body).zoom) || 1; if (document.documentElement.scrollWidth > innerWidth + 1) mal.push(`se mueve a lo ancho ${document.documentElement.scrollWidth - innerWidth}px`);
  for (const b of document.querySelectorAll('#v-app button, #v-app select, #v-app input, dialog[open] button')) {
    const r = b.getBoundingClientRect(); if (!r.width || b.closest('[hidden]')) continue; const que = (b.textContent || b.id || b.name).trim().slice(0, 30), caja = b.closest('label') ? b.closest('label').getBoundingClientRect() : r;
    if (Math.max(r.height, caja.height) / z < 43.5 || Math.max(r.width, caja.width) / z < 43.5) mal.push(`pequeño: ${que} ${Math.round(r.width)}x${Math.round(r.height)}`);
    if (b.matches('.btn')) { const g = document.createRange(); g.selectNodeContents(b); const d = [...b.querySelectorAll('svg')].map((x) => x.getBoundingClientRect()).concat([...g.getClientRects()]).filter((x) => x.width), aire = Math.min(Math.min(...d.map((x) => x.left)) - r.left, r.right - Math.max(...d.map((x) => x.right))) / z; if (d.length && aire < 7) mal.push(`pegado al borde: ${que} ${aire.toFixed(1)}px`); }
    if (b.tagName === 'BUTTON' && (b.scrollHeight > b.clientHeight + 2 || b.scrollWidth > b.clientWidth + 2)) mal.push(`texto que se sale: ${que}`);
  }
  for (const c of document.querySelectorAll('#v-app .hoja, #v-app .caja')) if (c.getClientRects().length && c.scrollWidth > c.clientWidth + 1) mal.push(`se sale a lo ancho: ${c.id} ${c.scrollWidth - c.clientWidth}px`);
  for (const i of document.querySelectorAll('#v-app .fe-nombre textarea')) if (i.getClientRects().length && (i.scrollWidth > i.clientWidth + 1 || i.scrollHeight > i.clientHeight + 1)) mal.push(`cortado: ${i.value}`);
  // Texto cortado por una caja que esconde lo que sobra: no mueve la página, así que lo de arriba no lo ve («En la ca…» en la carta con el móvil)
  const w = document.createTreeWalker(document.querySelector('#v-app'), NodeFilter.SHOW_TEXT), g = document.createRange();
  while (w.nextNode()) {
    if (!w.currentNode.data.trim() || w.currentNode.parentElement.closest('[hidden]')) continue; g.selectNodeContents(w.currentNode); const r = g.getBoundingClientRect(); if (!r.width) continue;
    for (let e = w.currentNode.parentElement; e && e.id !== 'v-app'; e = e.parentElement) { const s = getComputedStyle(e), c = e.getBoundingClientRect(); if (s.overflowX === 'visible') continue; if (/hidden|clip/.test(s.overflowX) && s.textOverflow !== 'ellipsis' && c.width > 4 && (r.right > c.right + 1 || r.left < c.left - 1)) mal.push(`cortado: ${w.currentNode.data.trim().slice(0, 30)}`); break; }
  }
  return mal;
});

async function tamanos() {
  const T = { 'terminal de 15" a 1920': [1920, 920, 1], 'terminal de 15" a 1280': [1280, 600, 1.5], 'tablet de 10"': [1280, 700, 1], 'móvil de lado': [800, 360, 2], 'móvil de lado, más corto': [785, 360, 2], 'tablet pequeña': [1024, 660, 1], 'tablet de pie': [800, 1180, 1], 'móvil grande': [412, 867, 2], móvil: [390, 780, 2], 'móvil pequeño': [360, 700, 2] };
  for (const [k, [w, h, d]] of Object.entries(T)) {
    const p = await local({ w, h, d }); await pruebas(p, 7); await hasta(async () => (await p.$$('#l-nuevo .comanda')).length === 7); const mal = [];
    for (const t of ['comandas', 'listos', 'nota', 'carta', 'movil', 'mesas', 'ajustes']) { if (t === 'listos') { await p.evaluate(async () => { for (let i = 0; i < 2; i++) { document.querySelector('.com-listo').click(); await new Promise((r) => setTimeout(r, 800)); } }); } await pesta(p, t); await espera(200); mal.push(...(await revisa(p)).map((x) => `${t}: ${x}`)); if (FOTOS) await p.screenshot({ path: `${FOTOS}/${w}-${t}.png` }); }
    ok(!mal.length && !p.errores.length, `${k}: nada se sale ni es pequeño para el dedo`, [...new Set(mal)].slice(0, 6).join(' · ') + p.errores.join(' | '));
    await pesta(p, 'comandas'); await p.evaluate(() => { document.querySelector('#p-comandas').scrollTop = 0; document.querySelector('.com-listo').click(); }); await espera(500); // el aviso con «Deshacer», justo cuando se va a pulsar el «Listo» de otra
    const [tapa, mesas] = await p.evaluate(() => { const t = document.querySelector('#toast'), a = t.getBoundingClientRect(), pisa = (s) => [...document.querySelectorAll(s)].filter((e) => { const b = e.getBoundingClientRect(); return b.width && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; }).length; return t.hidden ? [-1, -1] : [pisa(innerHeight < 480 ? '#l-nuevo .btn, .carril button' : '#l-nuevo button, .carril button'), pisa('#l-nuevo .com-mesa')]; });
    ok(tapa === 0 && (w < 1000 || h < 660 || mesas === 0), `${k}: el aviso de «Listo» no cae encima de ${h < 480 ? '«Listo» ni de «Ticket»' : 'ningún botón'}${w < 1000 || h < 660 ? '' : ' ni tapa una mesa'}`, `${tapa} botones, ${mesas} mesas`);
    if (w > 700) {
      await pesta(p, 'comandas'); await espera(150);
      const r = await p.evaluate(async () => { for (let i = 0; i < 14; i++) { document.querySelector('#b-probar').click(); await new Promise((x) => setTimeout(x, 40)); } await new Promise((x) => setTimeout(x, 300)); const c = document.querySelector('#p-comandas'), b = document.querySelector('.carril').getBoundingClientRect(), z = parseFloat(getComputedStyle(document.body).zoom) || 1, tq = [...document.querySelectorAll('#l-nuevo .comanda')], cols = document.querySelectorAll('.colgados').length, ts = tq.map((x) => [x, window.MCPanel.pedidos.get(x.dataset.id).ts]), viejos = [...ts].sort((x, y) => x[1] - y[1]).slice(0, cols).map((x) => x[0]); c.scrollTop = 300; await new Promise((x) => requestAnimationFrame(x)); const antes = c.scrollTop; document.querySelector('#b-probar').click(); await new Promise((x) => setTimeout(x, 500)); return { pagina: document.documentElement.scrollHeight - innerHeight, antes, despues: c.scrollTop, alto: c.clientHeight, menu: b.width / z, alto2: b.height / innerHeight, cols, primeros: viejos.every((x) => !x.previousElementSibling) }; });
      ok(r.pagina <= 1 && r.antes === 300 && r.despues === 300, `${k}: las comandas se mueven solas, el menú no, y un pedido nuevo no las mueve`, JSON.stringify(r)); ok(r.menu <= 97 && r.cols >= (w > 1200 ? 4 : w > 900 ? 3 : 2) && r.primeros, `${k}: menú estrecho a un lado, ${r.cols} columnas y arriba los más antiguos`, JSON.stringify(r));
    }
    await p.close();
  }
}

async function tomarNota() {
  const p = await local({ w: 390, h: 780, d: 2 }); await pesta(p, 'nota');
  ok(await p.$eval('#notaEnvia', (b) => b.disabled), 'sin productos no se puede enviar');
  await toca(p, 'Con leche'); await toca(p, 'Con leche'); await toca(p, 'Tostada');
  ok(await p.$eval('#dlgOpciones', (d) => d.open), 'un producto con opciones obligatorias las pregunta');
  await p.click('#opOk'); await espera(100); ok(await p.$eval('#dlgOpciones', (d) => d.open) && /elige/i.test(await txt(p, '#opAviso')), 'y no se añade sin elegirlas', await txt(p, '#opAviso'));
  await p.$eval('#opGrupos input', (i) => i.click()); await p.type('#opNota', 'muy hecha'); await p.click('#opOk'); await espera(150);
  const ls = await p.$$eval('#notaLineas li', (v) => v.map((x) => x.textContent)); ok(ls.length === 2 && /«muy hecha»/.test(ls[1]), 'junta los iguales y guarda la nota del producto', JSON.stringify(ls));
  await p.click('#notaEnvia'); await espera(100); ok(/mesa/i.test(await txt(p, '#notaAviso')), 'sin mesa, lo dice y no envía');
  await mesa(p, 7); const total = (await txt(p, '#notaEnvia')).match(/[\d,]+\s€/)[0]; await p.type('#notaTxt', '<b>sin prisa</b>'); await p.click('#notaEnvia');
  await hasta(async () => (await p.$$('#l-nuevo .comanda')).length === 1); await pesta(p, 'comandas');
  const c = await txt(p, '#l-nuevo .comanda'); ok(/Mesa 7/.test(c) && c.includes(total) && /muy hecha/.test(c) && c.includes('<b>sin prisa</b>') && !/no cuadra|mal/i.test(c), 'el pedido llega a Comandas con su mesa, su total y sus notas', c);
  await pesta(p, 'nota'); ok(await p.$eval('#notaEnvia', (b) => b.disabled) && !(await p.$('#notaMesas input:checked')), 'y la hoja queda limpia para la siguiente mesa');
  // agotado, buscador y lo de siempre
  await p.type('#notaBusca', 'pingüino'); ok(/No hay nada/.test(await txt(p, '#notaPlatos')), 'buscar algo que no existe lo dice');
  await p.$eval('#notaBusca', (i) => { i.value = 'NACHOS'; i.dispatchEvent(new Event('input')); }); ok(/Nachos/.test(await txt(p, '#notaPlatos')), 'el buscador encuentra sin fijarse en mayúsculas');
  for (let i = 0; i < 3; i++) { await toca(p, 'Nachos'); if (await p.$eval('#dlgOpciones', (d) => d.open)) { await p.$eval('#opGrupos input', (x) => x.click()); await p.click('#opOk'); } } await mesa(p, 'barra'); await p.$eval('#notaPedido', (e) => e.scrollIntoView({ block: 'end' })); ok(await hasta(async () => p.$eval('#notaIr', (e) => e.hidden)), '«Ver el pedido» se quita cuando el pedido ya se ve: no tapa «Enviar»'); await p.click('#notaEnvia'); await hasta(async () => (await p.$$('#l-nuevo .comanda')).length === 2);
  await p.reload({ waitUntil: 'load' }); await p.waitForSelector('#p-comandas:not([hidden])'); await pesta(p, 'nota'); ok(/Nachos/.test(await p.$eval('#notaPlatos .plato', (b) => b.textContent)), 'lo que más se pide sale primero, también al volver a abrir');
  ok(!/muy hecha|sin prisa|mesa/i.test(await p.evaluate(() => localStorage.getItem('mc-panel-usuales'))), 'y no guarda notas ni mesas'); ok(!p.errores.length, 'sin errores', p.errores.join()); await p.close();
}

async function notaReal() { // versión real: la clave de la mesa, un corte a mitad y dos toques seguidos
  const E = await servidor(), p = await panel(E); await pesta(p, 'nota'); await toca(p, 'Con leche'); await mesa(p, 4);
  await hasta(async () => !(await p.$eval('#notaEnvia', (b) => b.disabled)));
  E.soloEn = 'crear_pedido'; E.falla = 'guarda-500'; await p.click('#notaEnvia'); await hasta(async () => /no se duplica/.test(await txt(p, '#notaAviso')), 20000); const id = E.ultimo && E.ultimo.p_id, antes = E.pedidos.length;
  ok(/no se duplica/.test(await txt(p, '#notaAviso')) && (await p.$$('#notaLineas li')).length === 1, 'si falla el servidor lo dice y no se pierde lo apuntado', await txt(p, '#notaAviso'));
  E.falla = ''; await p.evaluate(() => { const b = document.querySelector('#notaEnvia'); b.click(); b.click(); }); const fin = await hasta(async () => (await p.$$('#notaLineas li')).length === 0, 20000);
  ok(fin && E.ultimo.p_id === id && E.pedidos.length === antes + (antes ? 0 : 1) && E.pedidos.length === 1, 'al repetir usa el mismo número: un solo pedido', `${E.pedidos.length} pedidos`);
  ok(E.ultimo.p_clave === 'clave4' && E.ultimo.p_mesa === '4' && !('nombre' in E.ultimo.p_lineas[0]) && Math.abs(E.ultimo.p_total - 1.6) < 0.001, 'manda la clave de su mesa y solo los datos del pedido', JSON.stringify(E.ultimo));
  await pesta(p, 'comandas'); ok(await hasta(async () => (await p.$$('#l-nuevo .comanda')).length === 1, 15000), 'y aparece en Comandas');
  const ve = (x) => x.evaluate(() => [...document.querySelectorAll('.carril button')].filter((b) => b.offsetWidth).map((b) => b.dataset.pestana).join()); ok(await ve(p) === 'comandas,listos,nota,carta,ajustes', 'el encargado ve todas las pestañas', await ve(p)); await p.close();
  E.camarero = true; const m = await panel(E); await pesta(m, 'ajustes'); const cajas = await m.$$eval('#p-ajustes > *', (v) => v.filter((x) => x.offsetHeight).map((x) => x.id || x.tagName).join());
  ok(await ve(m) === 'comandas,listos,nota,ajustes' && cajas === 'H1,aparato,impresora,miCuenta,P', 'el camarero ve los pedidos, tomar nota, los ajustes de su aparato y su contraseña', `${await ve(m)} · ${cajas}`); await m.close(); E.srv.close();
}

async function tickets() {
  // la ventana de imprimir: una hoja del ancho del papel, solo con el ticket
  const p = await local({ antes: () => { window.print = () => { window.impresos = (window.impresos || 0) + 1; }; } }); await pruebas(p, 2); await hasta(async () => (await p.$$('.comanda')).length === 2);
  await p.click('.com-ticket'); await hasta(async () => p.evaluate(() => window.impresos === 1)); const pdf = Buffer.from(await p.pdf({ preferCSSPageSize: true })); if (FOTOS) fs.writeFileSync(`${FOTOS}/ticket-80.pdf`, pdf);
  const hojas = [...pdf.toString('latin1').matchAll(/\/MediaBox \[([\d. ]+)\]/g)].map((m) => m[1].split(' ').map(Number)); ok(hojas.length === 1 && Math.abs(hojas[0][2] - 80 / 25.4 * 72) < 3, 'la ventana de imprimir saca una sola hoja de 80 mm', JSON.stringify(hojas));
  await p.emulateMediaType('print'); const v = await p.evaluate(() => ({ t: document.querySelector('#ticket').innerText, resto: [...document.body.children].filter((e) => e.id !== 'ticket' && e.getClientRects().length).length })); await p.emulateMediaType(null);
  ok(/PEDIDO DE PRUEBA/.test(v.t) && /TOTAL/.test(v.t) && /no es una factura/.test(v.t) && !v.resto, 'lleva el total, dice que no es una factura y no imprime nada más', JSON.stringify(v));
  await pesta(p, 'mesas'); await p.click('#b-imprimir'); await espera(300); const qr = Buffer.from(await p.pdf({ preferCSSPageSize: true })).toString('latin1'); ok(!(await p.evaluate(() => document.body.classList.contains('con-ticket'))) && [...qr.matchAll(/\/MediaBox \[([\d. ]+)\]/g)].every((m) => Math.abs(m[1].split(' ')[2] - 595) < 3), 'y después los QR siguen saliendo en A4'); ok(!p.errores.length, 'sin errores', p.errores.join()); await p.close();

  // RawBT: el enlace lleva el ticket entero, también en una tablet Android
  const r = await local({ ua: ANDROID }); const cdp = await r.createCDPSession(); const idas = []; await cdp.send('Page.enable'); for (const e of ['Page.frameRequestedNavigation', 'Page.frameScheduledNavigation']) cdp.on(e, (x) => idas.push(x.url));
  await pruebas(r, 1); await hasta(async () => (await r.$$('.comanda')).length === 1); await pesta(r, 'ajustes'); ok(await r.$eval('#apVia', (s) => s.value) === 'sistema', 'de salida usa la ventana de imprimir, que vale sin preparar nada'); await r.select('#apVia', 'rawbt'); await pesta(r, 'comandas'); await r.click('.com-ticket'); await espera(500);
  const m = (idas[0] || '').match(/^intent:base64,([A-Za-z0-9+/=]+)#Intent;scheme=rawbt;package=ru\.a402d\.rawbtprinter;end;$/); const b = m ? Buffer.from(m[1], 'base64') : Buffer.alloc(0); ok(b[0] === 27 && b[1] === 64 && /TOTAL/.test(b.toString('latin1')) && b.includes(0xD5), 'el ticket sale por RawBT con sus órdenes y el símbolo del euro', idas[0] ? idas[0].slice(0, 90) : 'no ha salido'); ok(await r.$eval('.com-ticket', (x) => x.textContent) === 'Ticket ✓' && await r.evaluate(() => !!document.querySelector('.comanda')), 'y el panel sigue en su sitio, con el ticket marcado'); await r.close();
}

async function bluetooth() {
  const falsa = () => { // una impresora Bluetooth de mentira: se puede apagar y apunta todo lo que recibe
    const I = window.I = { bytes: [], conecta: 0, apagada: false, pide: 0 }; const oye = [];
    const c = { properties: { write: true }, writeValueWithResponse: async (x) => { if (I.apagada) throw new DOMException('GATT Server is disconnected', 'NetworkError'); I.trozo = Math.max(I.trozo || 0, x.length); await new Promise((r) => setTimeout(r, 2)); I.bytes.push(...x); } };
    const d = { addEventListener: (e, f) => oye.push(f), gatt: { disconnect() {}, connect: async () => { if (I.apagada) throw new DOMException('Bluetooth Device is no longer in range.', 'NetworkError'); I.conecta++; return { disconnect() {}, getPrimaryServices: async () => [{ getCharacteristics: async () => [{ properties: { read: true } }, c] }] }; } } };
    I.apaga = () => { I.apagada = true; oye.forEach((f) => f()); }; Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => { I.pide++; return d; } } });
  };
  const q = await local({ antes: falsa }); await pesta(q, 'ajustes'); await q.select('#apVia', 'bluetooth'); await pesta(q, 'comandas'); await pruebas(q, 1); await hasta(async () => (await q.$$('.comanda')).length === 1); await q.click('.com-ticket');
  ok(await hasta(async () => q.evaluate(() => window.I.pide === 1 && window.I.bytes.length > 100)), 'el primer «Ticket» sin impresora la conecta y lo imprime'); await q.close();
  const p = await local({ antes: falsa }); await pesta(p, 'ajustes'); await p.select('#apVia', 'bluetooth'); await p.click('#apAuto');
  ok(await p.$eval('#b-impresora', (b) => !b.hidden), 'si tiene que imprimir sola y no está conectada, se ve arriba'); await p.click('#apConecta'); await hasta(async () => /conectada\.$/.test(await txt(p, '#apEstado'))); ok(await p.$eval('#b-impresora', (b) => b.hidden) && /conectada/.test(await txt(p, '#apEstado')), 'se conecta desde Ajustes');
  await espera(1700); // lo que carga al abrir (1,5 s) ni suena ni se imprime: son los de antes
  await p.evaluate(() => { for (let i = 0; i < 3; i++) document.querySelector('#b-probar').click(); }); const cuenta3 = () => p.evaluate(() => { let t = ''; for (const x of window.I.bytes) t += String.fromCharCode(x); return { n: t.split('\x1b@').length - 1, cortes: t.split('\x1dVB\0').length - 1, enOrden: t.split('\x1b@').slice(1).every((x) => (x.match(/TOTAL/g) || []).length === 1 && x.endsWith('\x1dVB\0')), trozo: window.I.trozo }; });
  await hasta(async () => (await cuenta3()).cortes === 3); let r = await cuenta3(); ok(r.n === 3 && r.enOrden && r.trozo <= 100, 'tres pedidos a la vez: tres tickets enteros, sin mezclarse', JSON.stringify(r));
  await p.evaluate(() => window.I.apaga()); ok(await p.$eval('#b-impresora', (b) => !b.hidden), 'si la impresora se apaga, se ve arriba'); await p.evaluate(() => document.querySelector('#b-probar').click()); await hasta(async () => p.$eval('#ticketAviso', (x) => !x.hidden)); ok(/^\s*1 ticket sin imprimir\. /.test(await txt(p, '#ticketAviso')) && !/GATT|range/.test(await txt(p, '#ticketAviso')), 'y si no sale un ticket, se queda dicho, sin palabras raras', await txt(p, '#ticketAviso'));
  await p.evaluate(() => { window.I.apagada = false; }); await hasta(async () => (await cuenta3()).cortes === 4, 15000); r = await cuenta3(); ok(r.cortes === 4 && await p.evaluate(() => window.I.pide === 1) && await p.$eval('#ticketAviso', (x) => x.hidden), 'al volver a encenderla sale solo, sin volver a buscarla', JSON.stringify(r));
  await p.reload({ waitUntil: 'load' }); await p.waitForSelector('#p-comandas:not([hidden])'); await espera(1800); ok(await p.evaluate(() => window.I.bytes.length === 0) && await p.$eval('#b-impresora', (b) => !b.hidden), 'al recargar no reimprime lo de antes y avisa de que hay que conectarla');
  // lo que escribe un cliente no puede dar órdenes a la impresora (abrir el cajón, cortar, imprimir sin fin)
  const orden = await p.evaluate(() => { const T = window.MCTicket, base = { mesa: 4, codigo: 'AAAAA', ts: 0, pago: 'efectivo', total: 1, lineas: [{ cant: 1, nombre: 'x', importe: 1, nota: 'a' }], nota: 'b' }; const limpio = T.escpos(T.lineas(base)), ataque = '\x1bp\x00\x19\xfa\x1dV\x00\x10\x14\x9b\u{1F389}\u202e\n\r\x07', malo = T.escpos(T.lineas({ ...base, nota: `b${ataque}`, lineas: [{ ...base.lineas[0], nota: `a${ataque}`, nombre: `x${ataque}` }] })); const c = (v) => [...v].filter((x) => x < 32 && x !== 10).length; return { empieza: limpio.slice(0, 7).join(), limpio: c(limpio), malo: c(malo), largo: T.escpos(T.lineas({ ...base, nota: 'w'.repeat(5000) })).length }; });
  ok(orden.empieza === '27,64,28,46,27,116,19', 'el ticket saca a la impresora del modo chino y pone las letras con tildes', orden.empieza);
  ok(orden.malo === orden.limpio, 'una nota con órdenes de impresora escondidas no llega como orden', JSON.stringify(orden)); ok(!p.errores.length, 'sin errores', p.errores.join()); await p.close();
}

// La app de Android (repositorio mentacanela-app) de mentira: le da al panel el mismo canal y una impresora de red a la que se le puede quitar el papel, apagar o cortar a mitad.
const APP = () => {
  const I = window.I = Object.assign({ estado: 'ok', ips: ['192.168.1.50'], papel: [], avisos: [], salidos: [], pedido: [] }, JSON.parse(localStorage.getItem('app-falsa') || '{}')); I.guarda = () => localStorage.setItem('app-falsa', JSON.stringify({ estado: I.estado, ips: I.ips, papel: I.papel, avisos: I.avisos, salidos: I.salidos }));
  addEventListener('load', () => setTimeout(() => { const c = new MessageChannel(); c.port1.onmessage = async (e) => {
    const m = JSON.parse(e.data), di = (r) => { I.guarda(); c.port1.postMessage(JSON.stringify(Object.assign(r, { id: m.id }))); }; I.pedido.push(m.t); await new Promise((r) => setTimeout(r, 20));
    if (m.t === 'busca') return di({ ok: true, impresoras: I.ips.filter((ip) => ip !== I.oculta).map((ip) => ({ via: 'red', ip })) }); if (m.t === 'aviso') { I.avisos.push(`${m.titulo} | ${m.texto}`); I.mudos = (I.mudos || 0) + (m.sonido === false ? 1 : 0); return di({ ok: true }); } if (m.t !== 'estado' && m.t !== 'imprime') return di({ ok: true });
    if (I.estado === 'apagada' || !I.ips.includes(m.destino.ip)) return di({ ok: false, motivo: 'conexion', enviado: false }); if (I.estado === 'papel') return di({ ok: false, motivo: 'papel', enviado: false }); if (m.t === 'estado') return di({ ok: true });
    if (m.t === 'imprime' && m.clave) { if (I.salidos.includes(m.clave) && !m.repite) return di({ ok: true, ya: true }); I.salidos.push(m.clave); } // como Salidos.java
    I.papel.push(atob(m.datos)); if (I.estado === 'corte') { I.estado = 'ok'; return di({ ok: false, motivo: 'corte', enviado: true }); } di({ ok: true, impreso: true }); };
    window.postMessage('mc-app', '*', [c.port2]); }, 50));
};
/** Sin ninguna impresora: «Ticket» enseña el tique y dice por qué no sale. */
async function sinNada() {
  const p = await local({ w: 1280, h: 700, d: 1, ua: `${ANDROID} MentaCanelaApp/1.4`, antes: APP }); await p.evaluate(() => { window.I.ips = []; }); await pruebas(p, 1); await hasta(async () => (await p.$$('.comanda')).length === 1); await p.click('.com-ticket');
  ok(await hasta(async () => p.$eval('#dlgComanda', (d) => d.open)) && /No se ha encontrado ninguna impresora/.test(await txt(p, '#cmAviso')) && /TOTAL/.test(await txt(p, '#cmPapel')), 'sin impresora, «Ticket» enseña el tique y el motivo', await txt(p, '#cmAviso')); const mal = await revisa(p); ok(!mal.length, 'y cabe', mal.join(' · '));
  await p.evaluate(() => { window.I.ips = ['192.168.1.50']; document.querySelector('#cmBotones button').click(); }); ok(await hasta(async () => p.evaluate(() => window.I.papel.length === 1 && !document.querySelector('#dlgComanda').open)), '«Probar otra vez» la busca, lo imprime y se cierra'); ok(await hasta(async () => /✓/.test(await txt(p, '.com-ticket')), 3000), 'y la comanda queda marcada');
  for (const [w, h] of [[785, 360], [360, 700], [1280, 600], [1920, 920]]) { await p.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: true, hasTouch: true }); await pesta(p, 'comandas'); await espera(250); ok(/✓/.test(await txt(p, '.com-ticket')), `ya impreso, lo dice (${w} × ${h})`); const m = []; for (const d of ['Ticket ✓', 'Saliendo…', 'Buscando…']) { await p.$eval('.com-ticket', (b, x) => { b.lastElementChild.textContent = x; }, d); m.push(...(await revisa(p)).filter((x) => x.includes(d))); } ok(!m.length, 'y cada cosa que dice el botón cabe en él', m.join(' · ')); await p.$eval('.com-ticket', (b) => { b.lastElementChild.textContent = 'Ticket ✓'; }); }
  // una impresora que la búsqueda no ve (otra red del mismo local): se escribe su dirección y, sin más, se pulsa «Buscar»
  await p.evaluate(() => { window.I.ips = ['192.168.1.77']; window.I.oculta = '192.168.1.77'; }); await pesta(p, 'ajustes'); await p.evaluate(() => { const i = document.querySelector('#apIp'); i.value = '192.168.1.77'; i.dispatchEvent(new Event('change')); }); await hasta(async () => /conectada\.$/.test(await txt(p, '#apEstado'))); await p.click('#apConecta'); await espera(1200);
  ok(/conectada\.$/.test(await txt(p, '#apEstado')) && await p.$eval('#apIp', (i) => i.value) === '192.168.1.77', 'la dirección escrita a mano vale aunque la búsqueda no vea la impresora', await txt(p, '#apEstado')); await p.close();
}
async function sonido() {
  const p = await local({ antes: () => { window.notas = 0; const O = AudioContext.prototype.createOscillator; AudioContext.prototype.createOscillator = function () { window.notas++; return O.call(this); }; } }), notas = () => p.evaluate(() => window.notas); await espera(1700);
  await pruebas(p, 1); await espera(300); ok(await notas() === 0, 'de salida, un pedido nuevo no suena'); await pesta(p, 'ajustes'); await p.click('#apSonido'); await espera(200); ok(await notas() === 3, 'al encenderlo en Ajustes, suena una muestra', await notas());
  await pruebas(p, 1); await espera(400); ok(await notas() === 6 && /Pedido nuevo/.test(await txt(p, '#toast')) === false || await notas() === 6, 'y ya suena cada pedido', await notas()); await p.reload({ waitUntil: 'load' }); await p.waitForSelector('#p-comandas:not([hidden])'); ok(await p.$eval('#apSonido', (e) => e.checked), 'se recuerda al volver a abrir');
  await espera(1700); await p.click('#p-comandas'); await p.evaluate(() => { window.notas = 0; }); await pruebas(p, 1); await espera(400); ok(await notas() === 3, 'y sigue sonando', await notas()); await pesta(p, 'ajustes'); await p.click('#apSonido'); await p.evaluate(() => { window.notas = 0; }); await pruebas(p, 1); await espera(300); ok(await notas() === 0 && !p.errores.length, 'al apagarlo, se calla', p.errores.join()); await p.close();
}
/** Con el dedo encima de «Listo» pasan cosas: sale el ticket de esa comanda, o entra otro pedido. El toque tiene que contar igual. */
async function dedo() {
  const p = await local({ w: 1280, h: 752, d: 1 }), n = () => p.$$eval('#l-nuevo .comanda', (v) => v.map((x) => x.dataset.id)); await pruebas(p, 5); await hasta(async () => (await n()).length === 5); await espera(500);
  for (const [que, c, pasa] of [['sale su ticket', 0, 1], ['entra otro pedido', 0, 0], ['entra otro, en la columna corta', 1, 0], ['sale su ticket y entra otro', 0, 1]]) {
    const antes = await n(), b = (await p.$$('#l-nuevo .com-listo'))[c]; await b.evaluate((x) => x.scrollIntoView({ block: 'center' })); await espera(150); const r = await b.boundingBox(), id = antes[c]; if (process.env.VER) console.log(que, JSON.stringify(r), await p.evaluate((x, y) => { const e = document.elementFromPoint(x, y); return e && e.closest('.comanda, .carril, .toast, .hoja').className; }, r.x + r.width / 2, r.y + r.height / 2)); await p.touchscreen.touchStart(r.x + r.width / 2, r.y + r.height / 2);
    await p.evaluate((i, t) => { if (t) [...window.MCPanel.pedidos.values()].find((x) => x.id === i).impreso = true; document.querySelector('#b-probar').click(); }, id, pasa); await espera(250); const marca = await p.$eval(`[data-id="${id}"] .com-ticket`, (x) => x.textContent);
    await p.touchscreen.touchEnd(); ok(await hasta(async () => !(await n()).includes(id), 3000) && (!pasa || /✓/.test(marca)), `con el dedo en «Listo» ${que}: el toque cuenta`, marca); await espera(700);
  }
  ok(!p.errores.length, 'sin errores', p.errores.join()); await p.close();
}

async function conApp() {
  const p = await local({ w: 1536, h: 864, d: 1.25, ua: `${ANDROID} MentaCanelaApp/1.0`, antes: APP }), papel = () => p.evaluate(() => window.I.papel.length), pon = (e) => p.evaluate((x) => { window.I.estado = x; window.I.guarda(); }, e), nuevo = () => p.evaluate(() => document.querySelector('#b-probar').click()), aviso = () => p.$eval('#ticketAviso', (x) => (x.hidden ? '' : x.textContent.trim()));
  ok(await p.$eval('#apSonido', (b) => !b.checked) && await hasta(async () => p.evaluate(() => window.I.pedido.includes('dentro'))), 'en la app el sonido también está apagado de salida, y la app sabe que tiene que seguir despierta'); ok(!(await p.$('[data-pestana="movil"], #cajaQR')) && !(await p.$('.carril [data-pestana="mesas"]')), 'en la app no están «Probar con el móvil» ni los QR');
  await pesta(p, 'ajustes'); ok(await p.$eval('#apVia', (s) => s.value) === 'red' && (await p.$$eval('#apVia option', (v) => v.map((x) => x.value).join())) === 'red,usb,sistema', 'ofrece cable de red, USB y la ventana de imprimir'); const mal = await revisa(p); ok(!mal.length, 'los ajustes caben y se tocan bien', mal.join(' · '));
  await p.click('#apAuto'); ok(await p.$eval('#b-impresora', (b) => !b.hidden), 'sin impresora elegida, se ve arriba'); await p.click('#apConecta'); await hasta(async () => /conectada\.$/.test(await txt(p, '#apEstado'))); ok(await p.$eval('#apIp', (i) => i.value) === '192.168.1.50' && await p.$eval('#b-impresora', (b) => b.hidden), 'la encuentra en la red y se queda con ella'); await p.click('#apPrueba'); ok(await hasta(async () => await papel() === 1), 'imprime la prueba');
  await espera(1700); await nuevo(); await nuevo(); ok(await hasta(async () => await papel() === 3), 'cada pedido nuevo sale solo', await papel()); ok((await p.evaluate(() => window.I.avisos)).filter((x) => /^Pedido nuevo · (Mesa \d+|Barra) \| 3 productos · [\d,]+/.test(x)).length === 2, 'y la app avisa de la mesa, los productos y el total', JSON.stringify(await p.evaluate(() => window.I.avisos)));
  ok(await p.evaluate(() => window.I.mudos) === 2, 'con el sonido apagado, los avisos de la app van sin sonido'); await pon('papel'); await nuevo(); await nuevo(); await hasta(async () => /^2 tickets/.test(await aviso())); ok(await hasta(() => p.evaluate(() => { const x = document.querySelector('#toast'); return !x.hidden && x.getBoundingClientRect().top >= document.querySelector('.tiras').getBoundingClientRect().bottom; }), 600), 'el aviso corto no tapa la franja, aunque la franja salga después'); ok(/^2 tickets sin imprimir\. La impresora no tiene papel\. Se vuelve a intentar solo\./.test(await aviso()), 'sin papel: dice cuántos faltan y por qué', await aviso()); ok((await p.evaluate(() => window.I.avisos)).some((x) => /sin imprimir \| La impresora no tiene papel/.test(x)), 'también si hay otra aplicación delante');
  await pon('ok'); ok(await hasta(async () => await papel() === 5 && !(await aviso()), 15000), 'al poner papel salen los dos solos, una vez', `${await papel()} ${await aviso()}`);
  await pon('corte'); await nuevo(); await hasta(async () => /a medias/.test(await txt(p, '#toast'))); await espera(1500); ok(await papel() === 6 && /Mira el ticket del pedido #.*puede haber salido a medias/.test(await txt(p, '#toast')), 'si se corta a mitad no se repite solo: pide que alguien lo mire', await txt(p, '#toast'));
  await pon('apagada'); await nuevo(); await hasta(async () => /no contesta/.test(await aviso())); await p.reload({ waitUntil: 'load' }); await p.waitForSelector('#p-comandas:not([hidden])'); await hasta(async () => /^1 ticket/.test(await aviso())); ok(/^1 ticket sin imprimir/.test(await aviso()) && await papel() === 6, 'si se recarga con uno pendiente, sigue pendiente, y los otros no se repiten', `${await aviso()} ${await papel()}`);
  await pon('ok'); await p.click('#ticketYa'); await hasta(async () => await papel() === 7); await espera(600); ok(await papel() === 7 && !(await aviso()), '«Probar ahora» lo imprime');
  await p.evaluate(() => localStorage.removeItem('mc-panel-tickets')); await p.reload({ waitUntil: 'load' }); await p.waitForSelector('#p-comandas:not([hidden])'); await hasta(async () => Object.keys(JSON.parse(await p.evaluate(() => localStorage.getItem('mc-panel-tickets')) || '{}')).length >= 6); await espera(600); ok(await papel() === 7 && !(await aviso()), 'si el aparato se apaga de golpe y el navegador pierde su lista, la app no repite ninguno', `${await papel()} ${await aviso()}`);
  await p.evaluate(() => [...document.querySelectorAll('.comanda button')].find((b) => /Ticket/.test(b.textContent)).click()); ok(await hasta(async () => await papel() === 8), 'y a mano sí sale otra copia', await papel());
  await p.evaluate(() => { window.I.ips = ['192.168.1.60', '192.168.1.61']; window.I.guarda(); }); await pesta(p, 'ajustes'); await p.click('#apConecta'); await hasta(async () => (await p.$$('#apHalladas button')).length === 2); ok((await p.$$('#apHalladas button')).length === 2, 'si hay varias impresoras, deja elegir'); await p.evaluate(() => document.querySelectorAll('#apHalladas button')[1].click()); await hasta(async () => /conectada\.$/.test(await txt(p, '#apEstado'))); ok(await p.$eval('#apIp', (i) => i.value) === '192.168.1.61', 'y se queda con la elegida');
  const red = await p.createCDPSession(), antes = await papel(); await red.send('Network.enable'); await red.send('Network.setBlockedURLs', { urls: ['*/app.js*'] }); await p.reload({ waitUntil: 'load' }); await p.waitForSelector('#p-comandas:not([hidden])'); await espera(500); ok(!(await p.evaluate(() => !!window.MCApp)), '(una vez se abre sin app.js: la wifi ha fallado justo ahí)');
  await red.send('Network.setBlockedURLs', { urls: [] }); await p.reload({ waitUntil: 'load' }); await p.waitForSelector('#p-comandas:not([hidden])'); await espera(1700); await nuevo(); ok(await hasta(async () => await papel() === antes + 1), 'y a la siguiente sigue teniendo su impresora e imprime solo', `${await papel()} ${await p.evaluate(() => localStorage.getItem('mc-panel-aparato'))}`); await pesta(p, 'ajustes');
  await p.$eval('#apIp', (i) => { i.value = '8.8.8.8'; i.dispatchEvent(new Event('change')); }); ok(/no es de la red/.test(await txt(p, '#toast')) && JSON.parse(await p.evaluate(() => localStorage.getItem('mc-panel-aparato'))).ip === '192.168.1.61', 'una dirección de internet no vale'); await p.evaluate(() => { window.I.ips = []; }); await p.click('#apConecta'); await hasta(async () => /No se ha encontrado/.test(await txt(p, '#toast'))); ok(/No se ha encontrado ninguna impresora/.test(await txt(p, '#toast')), 'y si no hay ninguna, dice qué mirar', await txt(p, '#toast'));
  await p.select('#apVia', 'sistema'); await pesta(p, 'comandas'); await p.click('.com-ticket'); ok(await hasta(async () => p.evaluate(() => window.I.pedido.includes('pagina'))), 'con «la ventana de imprimir», el ticket va a la de Android'); await sinNada(); ok(!p.errores.length, 'sin errores', p.errores.join()); await p.setViewport({ width: 360, height: 700, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); await pesta(p, 'ajustes'); await p.select('#apVia', 'red'); await espera(300); const fuera = await revisa(p); ok(await p.$eval('#apAutoL', (x) => !x.hidden) && !fuera.length, 'los ajustes de la app caben en el móvil más estrecho', fuera.join(' · ')); await p.close();
}
async function pagos() { // versión real: cómo se ve lo cobrado por el banco y lo que hay que devolver
  const E = await servidor(); E.pasarela = { activa: true, prueba: true }; E.mete({ pago: 'movil', pagado: true, pago_metodo: 'Bizum', pago_aut: '123456', pago_prueba: false }); E.mete({ pago: 'movil', pagado: true, pago_metodo: 'Tarjeta', pago_aut: '1', pago_prueba: true }); E.mete({ mesa: '7' });
  E.pagos = [{ numero: '000000000123', pedido: 'x', codigo: 'ABCDE', cent: 450, motivo: 'el pedido se ha anulado', autorizacion: '123456', prueba: false, estado: 'devolver' }]; const p = await panel(E); await hasta(async () => (await p.$$('.comanda')).length === 3);
  const v = await p.$$eval('.comanda .pago', (x) => x.map((y) => y.textContent)); ok(v.includes('Bizum · pagado') && v.includes('PRUEBA · no cobrado') && v.includes('Por cobrar'), 'se ve quién ha pagado, cómo, y lo que es de prueba', v.join(' · ')); await p.evaluate(async () => { for (let i = 0; i < 3; i++) { document.querySelector('.com-listo').click(); await new Promise((r) => setTimeout(r, 900)); } }); await hasta(async () => (await p.$$('#l-servido .comanda')).length === 3); const h2 = await p.$$eval('#l-servido h2', (x) => x.map((y) => y.textContent.replace(/\s/g, '')).join()); ok(/Cobrados4,50/.test(h2) && /^Porcobrar/.test(h2), 'en «Listos», lo de prueba no suma como cobrado', h2);
  const t = await p.evaluate(() => [...window.MCPanel.pedidos.values()].map((x) => window.MCTicket.lineas(x).map((l) => l.a).join('|'))); ok(t.some((x) => /PAGADO con Bizum \(aut\. 123456\)/.test(x)) && t.some((x) => /PAGO DE PRUEBA/.test(x)) && t.some((x) => /Por cobrar en efectivo/.test(x)), 'y el ticket lo dice igual', t.join('\n'));
  ok(/Hay que devolver 4,50\s€ del pedido #ABCDE: el pedido se ha anulado.*operación 000000000123, autorización 123456/.test(await txt(p, '#devolver')), 'si hay que devolver dinero, se ve arriba con los datos para el banco', await txt(p, '#devolver')); await p.click('#devolver button'); ok(await hasta(async () => !(await txt(p, '#devolver'))) && E.pagos[0].estado === 'devuelto', 'y se quita al decir que ya está');
  E.pedidos[2].pago = 'movil'; E.pedidos[2].pagado = true; E.pedidos[2].pago_metodo = 'Tarjeta'; ok(await hasta(async () => /Tarjeta · pagado/.test(await p.$$eval('.comanda .pago', (x) => x.map((y) => y.textContent).join())), 20000), 'uno en efectivo que al final paga el banco pasa a pagado solo'); await pesta(p, 'ajustes'); ok(/en pruebas: los pagos no se cobran/.test(await txt(p, '#ajMovilAviso')), 'los ajustes dicen si la pasarela está en pruebas', await txt(p, '#ajMovilAviso'));
  await pesta(p, 'nota'); await toca(p, 'Con leche'); await mesa(p, 4); await hasta(async () => !(await p.$eval('#notaEnvia', (b) => b.disabled))); await p.click('#notaEnvia'); await hasta(async () => E.ultimo); ok(E.ultimo && E.ultimo.p_pago === 'efectivo', 'lo que apunta el personal nunca se queda esperando al banco', JSON.stringify(E.ultimo)); ok(!p.errores.length, 'sin errores', p.errores.join()); await p.close(); E.srv.close();
}
const partes = { tamanos, dedo, tomarNota, notaReal, tickets, bluetooth, sonido, conApp, pagos }, solo = process.env.SOLO;
// de una en una: con el ordenador cargado, a la vez se pisan
for (const [k, f] of Object.entries(partes)) if (!solo || solo.split(',').includes(k)) { try { await f(); } catch (e) { ok(false, `${k} se ha parado`, String(e && e.stack).slice(0, 400)); } }
await nav.close(); console.log(`${cuenta.bien} bien, ${cuenta.mal} mal`); process.exit(cuenta.mal ? 1 : 0);
