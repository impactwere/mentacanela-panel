// Cosas que se cruzan entre el cliente, la barra y el banco (versión real, contra el servidor de mentira de falso.mjs): respuestas perdidas dos
// veces seguidas, un pedido anulado mientras otro lo toca, un cobro en efectivo justo cuando el banco confirma, y datos rotos en el móvil.
//   python pruebas/servidor.py .. 8796   y   CHROME=<chrome.exe> node pruebas/cruces.mjs [http://127.0.0.1:8796]
import fs from 'node:fs';
import { espera } from './barrido.mjs';
import { BASE, cuenta, ok, servidor, nav, abre, hasta, panel } from './falso.mjs';

const F0 = JSON.parse(fs.readFileSync(new URL('../../WEB_mentacanela/ficha.json', import.meta.url), 'utf8'));
const CARTA = `${BASE}/WEB_mentacanela/?mesa=4#k=${'a'.repeat(32)}`;
const mete = (p, id, sel = {}) => p.evaluate((i, s) => window.MCWeb.anadeLinea({ id: i, cant: 1, sel: s, nota: '' }), id, sel);
const envia = async (p) => { await p.evaluate(() => { if (!document.querySelector('#pedido').open) window.MCWeb.abrePedido(); document.querySelector('#pagos input[value="efectivo"]').click(); document.querySelector('#pedidoEnviar').click(); }); await hasta(async () => !(await p.$eval('#pedidoEnviar', (b) => b.disabled))); await espera(150); };
const web = (p) => p.evaluate(() => ({ conf: document.querySelector('#confirmacion').open, err: document.querySelector('#pedidoError').hidden ? '' : document.querySelector('#pedidoError').textContent }));
const toast = (p) => p.evaluate(() => (document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').firstElementChild.textContent));
const pulsa = (p, sel) => p.evaluate((s) => document.querySelector(s).click(), sel);
const fuera = (E, ...ps) => { for (const p of ps) p.browserContext().close(); E.srv.close(); };

const casos = [
  async function vodka() {
    const E = await servidor(), p = await abre(E, CARTA), avisa = () => p.evaluate(() => { window.MCWeb.abrePedido(); const si = !document.querySelector('#avisoAlcohol').hidden; document.querySelector('#pedido').close(); return si; });
    await mete(p, 'sorbete', { 'sabor-sorbete': ['limon'], vodka: ['sin'] }); const sin = await avisa(); await mete(p, 'sorbete', { 'sabor-sorbete': ['limon'], vodka: ['con'] });
    ok(!sin && await avisa(), 'el sorbete con vodka avisa de «+18» antes de pedir, y sin vodka no'); fuera(E, p);
  },
  async function roto() {
    const E = await servidor(), p = await abre(E, CARTA); await p.evaluate(() => localStorage.setItem('mc-carrito', JSON.stringify([{ id: 'cafe', cant: 1, sel: { 'tipo-cafe': 'solo' } }, { id: 'agua', cant: 2, sel: {} }]))); await p.reload({ waitUntil: 'load' }); await espera(400);
    const n = await p.evaluate(() => { try { window.MCWeb.abrePedido(); return document.querySelectorAll('#pedidoLineas li').length; } catch (e) { return String(e); } }); ok(n === 2 && !p.errores.length, 'un pedido guardado con las opciones rotas no deja la carta muerta', JSON.stringify([n, p.errores.slice(0, 2)])); fuera(E, p);
  },
  async function dosCortes() {
    const E = await servidor(), p = await abre(E, CARTA); await mete(p, 'agua'); E.soloEn = 'crear_pedido'; E.falla = 'guarda-500';
    await envia(p); await mete(p, 'red-velvet'); await envia(p); E.falla = ''; await envia(p); const x = await web(p);
    ok(E.pedidos.length === 1 && !x.conf && x.err.includes('sí llegó') && x.err.includes(E.pedidos[0].codigo), 'cliente: si se pierden dos respuestas y cambió el pedido, no se confirma lo que la barra no tiene', JSON.stringify([E.pedidos.length, x])); fuera(E, p);
  },
  async function nota() {
    const E = await servidor(), p = await panel(E); await pulsa(p, '[data-pestana=nota]');
    const pon = (id) => p.evaluate((i) => { const b = document.querySelector('#notaBusca'); b.value = i; b.dispatchEvent(new Event('input')); [...document.querySelectorAll('#notaPlatos .plato')][0].click(); }, id), manda = async () => { await pulsa(p, '#notaEnvia'); await hasta(async () => (await p.$eval('#notaEnvia', (b) => b.textContent)) !== 'Enviando…'); await espera(150); };
    await pulsa(p, '#notaMesas input[value="3"]'); await pon('red velvet'); E.soloEn = 'crear_pedido'; E.falla = 'guarda-500'; await manda(); await pon('agua'); await manda(); E.falla = ''; await manda();
    const di = await p.$eval('#notaAviso', (e) => e.textContent); ok(E.pedidos.length === 1 && /sí llegó/.test(di), 'camarero: si se pierde la respuesta y añade algo, no salen dos pedidos y se le dice', JSON.stringify([E.pedidos.length, di]));
    await manda(); ok(E.pedidos.length === 2 && await p.evaluate(() => document.querySelector('#notaLineas').children.length === 0), 'y después puede mandar lo que falte', JSON.stringify([E.pedidos.length, await p.$eval('#notaAviso', (e) => e.textContent)]));
    ok(!p.errores.length, 'sin errores', p.errores.join()); fuera(E, p);
  },
  async function anulado() {
    const E = await servidor(), x = E.mete(), p = await panel(E); await hasta(async () => p.$('.com-listo')); E.alCambiar = (o) => (o.estado === 'cancelado' ? 'Ese pedido ya está anulado' : ''); x.estado = 'cancelado'; // otra persona, hace un instante
    E.falla = ''; await pulsa(p, '.com-listo'); const t = await hasta(async () => /ya está anulado/.test(await toast(p))); ok(t && await hasta(async () => !(await p.$('.com-listo'))) && x.estado === 'cancelado', 'pulsar «Listo» en uno que otra persona acaba de anular lo explica y lo quita', await toast(p)); fuera(E, p);
  },
  async function cobro() {
    const E = await servidor(), x = E.mete({ estado: 'servido' }), p = await panel(E); await pulsa(p, '[data-pestana=listos]'); const b = '#l-servido .com-acciones .btn:not(.com-ticket)'; await hasta(async () => p.$(b));
    E.alCambiar = (o) => { Object.assign(o, { pago: 'movil', pagado: true, pago_metodo: 'Bizum' }); return ''; }; await pulsa(p, b); // el banco confirma justo entonces
    ok(await hasta(async () => /ya lo había pagado con el móvil/.test(await toast(p))) && await p.$eval('#toast', (t) => t.lastElementChild.hidden), 'cobrar en efectivo lo que el banco acaba de confirmar avisa de no cobrarlo dos veces', await toast(p)); ok(x.pagado, 'y sigue como pagado'); fuera(E, p);
  },
  async function reintento() {
    const E = await servidor(), p = await abre(E, CARTA); await mete(p, 'agua'); E.rechaza = 'La barra ha anulado tu pedido ABCDE: pregunta al camarero antes de volver a pedir'; await envia(p); const x = await web(p); E.rechaza = '';
    ok(!x.conf && /anulado tu pedido ABCDE/.test(x.err), 'si la barra lo anuló, el cliente lo lee', JSON.stringify(x)); await envia(p); ok((await web(p)).conf && E.pedidos.length === 1, 'y puede volver a pedir'); fuera(E, p);
  },
  async function mientras() {
    const E = await servidor(), p = await abre(E, CARTA); await mete(p, 'agua'); await mete(p, 'agua'); E.lento = 1500;
    await p.evaluate(() => { window.MCWeb.abrePedido(); document.querySelector('#pagos input[value="efectivo"]').click(); document.querySelector('#pedidoEnviar').click(); }); await espera(300); await mete(p, 'red-velvet'); await mete(p, 'agua');
    ok(await hasta(async () => (await web(p)).conf, 15000) && await p.evaluate(() => JSON.stringify(window.MCWeb.carro().map((l) => [l.id, l.cant]).sort())) === '[["agua",1],["red-velvet",1]]' && E.pedidos.length === 1, 'lo que el cliente añade mientras se envía no se pierde ni se pide dos veces', JSON.stringify(await p.evaluate(() => window.MCWeb.carro()))); ok(!p.errores.length, 'sin errores', p.errores.join()); fuera(E, p);
  },
  async function enlaces() {
    const E = await servidor(); E.datos = { ...F0, mapa: 'javascript:window.__h=1', facebook: 'data:text/html,x' }; const p = await abre(E, CARTA); await hasta(() => p.evaluate(() => /^java/.test(window.MCWeb.F().mapa)));
    const v = await p.evaluate(async () => { document.querySelector('#asisBtn').click(); for (const t of ['donde estais', 'teneis facebook']) { document.querySelector('#asisForm input, #asisForm textarea').value = t; document.querySelector('#asisForm').requestSubmit(); await new Promise((r) => setTimeout(r, 1200)); } return [...document.querySelectorAll('a')].map((a) => a.getAttribute('href')).filter((h) => /^(javascript|data):/i.test(h || '')); });
    ok(!v.length, 'el asistente no enseña un enlace que no sea de internet o de teléfono', v.join()); fuera(E, p);
  },
];
try { await Promise.all(casos.map((f) => f().catch((e) => ok(false, `${f.name}: no se ha podido probar`, String(e.message).slice(0, 200))))); } finally { await nav.close(); }
console.log(`${cuenta.bien} bien, ${cuenta.mal} mal`); process.exit(cuenta.mal ? 1 : 0);
