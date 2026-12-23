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
  await p.goto(`${BASE}/WEB_mentacanela-panel/`, { waitUntil: 'load', timeout: 45000 }); await p.click('#b-demo'); await p.waitForSelector('#p-comandas:not([hidden])'); return p;
}
const pesta = (p, t) => p.click(`[data-pestana="${t}"]`);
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
    if (b.tagName === 'BUTTON' && (b.scrollHeight > b.clientHeight + 2 || b.scrollWidth > b.clientWidth + 2)) mal.push(`texto que se sale: ${que}`);
  }
  return mal;
});

async function tamanos() {
  const T = { 'terminal de 15" a 1920': [1920, 920, 1], 'terminal de 15" a 1280': [1280, 600, 1.5], 'tablet de 10"': [1280, 700, 1], 'tablet pequeña': [1024, 660, 1], 'tablet de pie': [800, 1180, 1], móvil: [390, 780, 2] };
  for (const [k, [w, h, d]] of Object.entries(T)) {
    const p = await local({ w, h, d }); await pruebas(p, 7); await hasta(async () => (await p.$$('#l-nuevo .comanda')).length === 7); const mal = [];
    for (const t of ['comandas', 'nota', 'carta', 'mesas', 'ajustes']) { await pesta(p, t); await espera(200); mal.push(...(await revisa(p)).map((x) => `${t}: ${x}`)); if (FOTOS) await p.screenshot({ path: `${FOTOS}/${w}-${t}.png` }); }
    ok(!mal.length && !p.errores.length, `${k}: nada se sale ni es pequeño para el dedo`, [...new Set(mal)].slice(0, 6).join(' · ') + p.errores.join(' | '));
    if (w > 900) {
      await pesta(p, 'comandas'); await espera(150);
      const r = await p.evaluate(async () => { const c = document.querySelector('#l-nuevo').closest('.columna'), b = document.querySelector('.barra').getBoundingClientRect(); c.scrollTop = 300; await new Promise((x) => requestAnimationFrame(x)); const antes = c.scrollTop; document.querySelector('#b-probar').click(); await new Promise((x) => setTimeout(x, 500)); return { pagina: document.documentElement.scrollHeight - innerHeight, antes, despues: c.scrollTop, alto: c.clientHeight, barra: b.height, filas: b.height / (parseFloat(getComputedStyle(document.body).zoom) || 1) }; });
      ok(r.pagina <= 1 && r.antes === 300 && r.despues === 300, `${k}: cada columna se mueve sola y un pedido nuevo no la mueve`, JSON.stringify(r)); ok(r.filas < 80, `${k}: la cabecera cabe en una fila`, `${r.filas}px`);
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
  for (let i = 0; i < 3; i++) { await toca(p, 'Nachos'); if (await p.$eval('#dlgOpciones', (d) => d.open)) { await p.$eval('#opGrupos input', (x) => x.click()); await p.click('#opOk'); } } await mesa(p, 'barra'); await p.click('#notaEnvia'); await hasta(async () => (await p.$$('#l-nuevo .comanda')).length === 2);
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
  const ve = (x) => x.evaluate(() => [...document.querySelectorAll('.pestanas button')].filter((b) => b.offsetWidth).map((b) => b.dataset.pestana).join()); ok(await ve(p) === 'comandas,nota,carta,mesas,ajustes', 'el encargado ve todas las pestañas', await ve(p)); await p.close();
  E.camarero = true; const m = await panel(E); await pesta(m, 'ajustes'); const cajas = await m.$$eval('#p-ajustes > *', (v) => v.filter((x) => x.offsetHeight).map((x) => x.id || x.tagName).join());
  ok(await ve(m) === 'comandas,nota,ajustes' && cajas === 'H1,aparato,miCuenta', 'el camarero ve los pedidos, tomar nota, los ajustes de su aparato y su contraseña', `${await ve(m)} · ${cajas}`); await m.close(); E.srv.close();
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
  await p.evaluate(() => window.I.apaga()); ok(await p.$eval('#b-impresora', (b) => !b.hidden), 'si la impresora se apaga, se ve arriba'); await p.evaluate(() => document.querySelector('#b-probar').click()); await hasta(async () => /No se ha impreso/.test(await txt(p, '#toast'))); ok(/No se ha impreso el pedido #/.test(await txt(p, '#toast')) && !/GATT|range/.test(await txt(p, '#toast')), 'y si no sale un ticket, se dice cuál, sin palabras raras', await txt(p, '#toast'));
  await p.evaluate(() => { window.I.apagada = false; }); await pesta(p, 'comandas'); await p.evaluate(() => [...document.querySelectorAll('.com-ticket')].find((b) => b.textContent === 'Ticket').click()); await hasta(async () => (await cuenta3()).cortes === 4); r = await cuenta3(); ok(r.cortes === 4 && await p.evaluate(() => window.I.pide === 1), 'al volver a encenderla, el botón lo imprime sin volver a buscarla', JSON.stringify(r));
  await p.reload({ waitUntil: 'load' }); await p.waitForSelector('#p-comandas:not([hidden])'); await espera(1800); ok(await p.evaluate(() => window.I.bytes.length === 0) && await p.$eval('#b-impresora', (b) => !b.hidden), 'al recargar no reimprime lo de antes y avisa de que hay que conectarla');
  // lo que escribe un cliente no puede dar órdenes a la impresora (abrir el cajón, cortar, imprimir sin fin)
  const orden = await p.evaluate(() => { const T = window.MCTicket, base = { mesa: 4, codigo: 'AAAAA', ts: 0, pago: 'efectivo', total: 1, lineas: [{ cant: 1, nombre: 'x', importe: 1, nota: 'a' }], nota: 'b' }; const limpio = T.escpos(T.lineas(base)), ataque = '\x1bp\x00\x19\xfa\x1dV\x00\x10\x14\x9b\u{1F389}\u202e\n\r\x07', malo = T.escpos(T.lineas({ ...base, nota: `b${ataque}`, lineas: [{ ...base.lineas[0], nota: `a${ataque}`, nombre: `x${ataque}` }] })); const c = (v) => [...v].filter((x) => x < 32 && x !== 10).length; return { limpio: c(limpio), malo: c(malo), largo: T.escpos(T.lineas({ ...base, nota: 'w'.repeat(5000) })).length }; });
  ok(orden.malo === orden.limpio, 'una nota con órdenes de impresora escondidas no llega como orden', JSON.stringify(orden)); ok(!p.errores.length, 'sin errores', p.errores.join()); await p.close();
}
const partes = { tamanos, tomarNota, notaReal, tickets, bluetooth }, solo = process.env.SOLO;
// de una en una: con el ordenador cargado, a la vez se pisan
for (const [k, f] of Object.entries(partes)) if (!solo || solo.split(',').includes(k)) { try { await f(); } catch (e) { ok(false, `${k} se ha parado`, String(e && e.stack).slice(0, 400)); } }
await nav.close(); console.log(`${cuenta.bien} bien, ${cuenta.mal} mal`); process.exit(cuenta.mal ? 1 : 0);
