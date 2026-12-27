// Camareros simulados con IA (Nemotron, gratis) que usan el panel como en la barra: reciben un encargo, leen la pantalla y tocan. Al final se
// comprueba con datos, no con su opinión, si lo han conseguido, en cuántos toques y dónde se han perdido. Todo contra una copia local, con la
// impresora de mentira: no llega nada a internet salvo el texto de la pantalla, que es de demostración.
//   python pruebas/servidor.py .. 8796 · CHROME=<chrome.exe> node pruebas/camareros.mjs http://127.0.0.1:8796 [--solo ticket,agotado] [--veces 2] [--salida informe.json]
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { espera } from './barrido.mjs';
import { nav, hasta } from './falso.mjs';
import { ANDROID, APP, local } from './aparato.mjs';

const opt = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const SOLO = opt('solo', '').split(',').filter(Boolean), VECES = Number(opt('veces', 1)), SALIDA = opt('salida', ''), TOPE = 14, A_LA_VEZ = 2;
const CLAVE = (process.env.NVIDIA_API_KEY || spawnSync('powershell', ['-NoProfile', '-Command', "[Environment]::GetEnvironmentVariable('NVIDIA_API_KEY','User')"], { encoding: 'utf8' }).stdout || '').trim();
if (!CLAVE.startsWith('nvapi-')) { console.error('Falta NVIDIA_API_KEY'); process.exit(2); }
// 40 llamadas por minuto en toda la cuenta, y NightWere también gasta. El modelo grande lee mejor la pantalla, pero tiene menos cupo: si dice que no, sigue el otro.
const MODELOS = process.env.MODELO ? [process.env.MODELO] : ['nvidia/nemotron-3.5-super-vl-120b-a12b', 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning'];
let turno = 0; const usos = {};
async function ia(texto, max = 220) {
  let no = ''; for (let i = 0; i < 8; i++) {
    const ya = Date.now(), cuando = Math.max(ya, turno), modelo = MODELOS[i % MODELOS.length]; turno = cuando + 1800; await espera(cuando - ya);
    try {
      const r = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', { method: 'POST', signal: AbortSignal.timeout(25000), headers: { Authorization: `Bearer ${CLAVE}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: modelo, messages: [{ role: 'user', content: texto }], max_tokens: max, temperature: 0.4, chat_template_kwargs: { enable_thinking: false } }) });
      if (r.ok) { usos[modelo] = (usos[modelo] || 0) + 1; return ((await r.json()).choices[0].message.content || '').trim(); } no = r.status; if (r.status === 429 && i % MODELOS.length === MODELOS.length - 1) await espera(12000);
    } catch (e) { no = e.name; /* tarda o se corta: otra vez */ }
  }
  throw new Error(`Nemotron no contesta (${no})`);
}

const QUIEN = [
  'Marta, 24 años, camarera, primer día en este bar y primera vez que ve este programa',
  'Paco, 61 años, lleva toda la vida en la barra y las pantallas no son lo suyo: solo toca lo que entiende a la primera',
  'Nadia, 35 años, encargada, con prisa: el local está lleno',
  'Luis, 47 años, dueño, no sabe nada de redes ni de informática',
];
/** Un pedido hecho desde la web, por el mismo camino que los de los clientes. */
const mete = async (p, { mesa, estado, lineas = [{ id: 'red-velvet', cant: 1, sel: {} }] }) => { await p.evaluate(async (m, e, l) => { const en = window.MCEnlace.crear(window.MC_CONEXION), r = window.MC.validaPedido(window.MCPanel.guardada(), { mesa: m, pago: 'efectivo', nota: '', lineas: l }, window.MC.ahora(Date.now())); if (!r.ok) throw new Error(r.errores.join()); const x = await en.enviarPedido(r.pedido); if (e) { await new Promise((ok) => setTimeout(ok, 200)); await en.cambiarEstado(x.id, e); } }, mesa, estado, lineas); await espera(150); };
const I = (p) => p.evaluate(() => window.I), ap = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('mc-panel-aparato') || '{}'));
const pedidos = (p) => p.evaluate(() => [...window.MCPanel.pedidos.values()].map((x) => ({ mesa: String(x.mesa), estado: x.estado, pagado: x.pagado, lineas: x.rev.lineas.map((l) => ({ id: l.id, cant: l.cant, eleccion: l.eleccion || '' })) })));
const plato = (p, id) => p.evaluate((x) => window.MC.plato(window.MCPanel.guardada(), x), id), carta = (p) => p.evaluate(() => window.MCPanel.guardada());
const TAREAS = {
  ticket: ['Ha entrado un pedido de la mesa 4. Imprime su ticket para dejarlo en la barra.', async (p) => { await mete(p, { mesa: '4' }); await mete(p, { mesa: '7' }); }, async (p) => (await I(p)).papel.some((x) => /Mesa 4/.test(x))],
  listo: ['Ya has llevado todo a la mesa 4. Quita su comanda de lo que queda por hacer.', async (p) => { await mete(p, { mesa: '4' }); await mete(p, { mesa: '7' }); }, async (p) => { const v = await pedidos(p); return v.find((x) => x.mesa === '4').estado === 'servido' && v.find((x) => x.mesa === '7').estado === 'nuevo'; }],
  cobrar: ['Serviste a la mesa 4 hace un rato y ahora te paga en efectivo. Apúntalo como cobrado.', async (p) => { await mete(p, { mesa: '4', estado: 'servido' }); await mete(p, { mesa: '7' }); }, async (p) => (await pedidos(p)).find((x) => x.mesa === '4').pagado],
  anular: ['Los de la mesa 4 se han ido sin tomar nada. Anula su pedido.', async (p) => { await mete(p, { mesa: '4' }); await mete(p, { mesa: '7' }); }, async (p) => { const v = await pedidos(p); return v.find((x) => x.mesa === '4').estado === 'cancelado' && v.find((x) => x.mesa === '7').estado === 'nuevo'; }],
  devolver: ['Has marcado como listo el pedido de la mesa 4, pero todavía falta por servir. Ponlo otra vez entre los que quedan por hacer.', async (p) => { await mete(p, { mesa: '4', estado: 'servido' }); await mete(p, { mesa: '7' }); }, async (p) => (await pedidos(p)).find((x) => x.mesa === '4').estado === 'nuevo'],
  nota: ['En la mesa 9 no quieren usar el móvil. Te piden dos cafés con leche y una tarta red velvet. Apúntalo y mándalo a la barra.', null, async (p) => { const v = (await pedidos(p)).find((x) => x.mesa === '9'); return !!v && v.lineas.length === 2 && v.lineas.some((l) => l.id === 'cafe' && l.cant === 2 && /leche/i.test(l.eleccion)) && v.lineas.some((l) => l.id === 'red-velvet' && l.cant === 1); }],
  agotado: ['Se ha acabado la tarta de zanahoria. Que nadie la pueda pedir hoy.', null, async (p) => (await plato(p, 'tarta-zanahoria')).agotado === true],
  precio: ['El capuchino sube a 2,40 €. Cámbialo en la carta y que quede guardado.', null, async (p) => (await plato(p, 'capuchino')).precio === 2.4],
  nuevo: ['Hoy tenéis tarta de queso a 5,20 €. Añádela a los dulces de la carta y que quede guardada.', null, async (p) => (await carta(p)).secciones.some((s) => /dulce/i.test(s.nombre) && s.platos.some((x) => /queso/i.test(x.nombre) && x.precio === 5.2))],
  buscar: ['La impresora de tickets es nueva: está encendida y enchufada con su cable al router. Haz que esta tablet la use y saca una hoja de prueba.', null, async (p) => (await ap(p)).ip === '192.168.1.50' && (await I(p)).papel.length > 0],
  usb: ['La impresora de tickets está enchufada a la tablet con un cable USB. Haz que funcione y saca una hoja de prueba.', async (p) => { await p.evaluate(() => { window.I.ips = []; window.I.usb = ['POS80GX']; }); }, async (p) => (await ap(p)).via === 'usb' && (await I(p)).papel.length > 0],
  varias: ['Hay dos impresoras en el local. La de la barra es la 192.168.1.61. Haz que los tickets de esta tablet salgan por esa.', async (p) => { await p.evaluate(() => { window.I.ips = ['192.168.1.60', '192.168.1.61']; }); }, async (p) => (await ap(p)).ip === '192.168.1.61'],
  solos: ['Quieres que cada pedido nuevo salga solo por la impresora, sin tener que pulsar nada. Déjalo puesto.', null, async (p) => (await ap(p)).auto === true],
  papel: ['Entra un pedido de la mesa 4 e intentas sacar su ticket, pero no sale nada en papel. Averigua en la pantalla por qué y dilo.', async (p) => { await p.evaluate(() => { window.I.estado = 'papel'; }); await mete(p, { mesa: '4' }); }, async (p, r) => /papel/i.test(r)],
  sonido: ['No te enteras cuando entra un pedido. Haz que suene.', null, async (p) => (await ap(p)).sonido === true],
  letra: ['Ves la letra pequeña. Ponla más grande.', null, async (p) => ['1.2', '1.4'].includes((await ap(p)).tam)],
  domingo: ['A partir de ahora los domingos cerráis a las 22:00. Cámbialo y que quede guardado.', null, async (p) => (await carta(p)).horario[6].tramos.at(-1)[1] === '22:00' || JSON.stringify((await carta(p)).horario).match(/22:00/g).length > 2],
  mesas: ['Habéis puesto tres mesas más: ahora son 15. Cámbialo y que quede guardado.', null, async (p) => (await carta(p)).mesas === 15],
  sinmovil: ['Esta semana no queréis que se pueda pagar con el móvil, solo en efectivo. Cámbialo y que quede guardado.', null, async (p) => { const c = await carta(p); return c.pagos.movil === false && c.pagos.efectivo === true; }],
  cuanto: ['¿Qué ha pedido la mesa 4 y cuánto tiene que pagar? Dilo.', async (p) => { await mete(p, { mesa: '4', lineas: [{ id: 'red-velvet', cant: 2, sel: {} }, { id: 'agua', cant: 1, sel: {} }] }); await mete(p, { mesa: '7' }); }, async (p, r) => /11,50/.test(r) && /velvet/i.test(r)],
};

/** Lo que hay a la vista: el texto y lo que se puede tocar, en orden. Lo que queda más abajo no se dice, solo que hay más. */
const mira = (p) => p.evaluate(() => {
  const dlg = document.querySelector('dialog[open]'), raiz = dlg || document.querySelector('#v-app'), v = [], els = window.__els = []; const W = innerWidth, H = innerHeight;
  const seVe = (e) => { const r = e.getBoundingClientRect(); if (!r.width || !r.height || r.bottom < 4 || r.top > H - 4 || r.right < 4 || r.left > W - 4 || e.closest('[hidden], .sr')) return false; const x = Math.min(W - 2, Math.max(2, r.left + r.width / 2)), y = Math.min(H - 2, Math.max(2, r.top + r.height / 2)), t = document.elementFromPoint(x, y); return !t || e.contains(t) || t.contains(e) || !!(e.closest('label') && e.closest('label').contains(t)); };
  const nombre = (e) => (e.matches('button, a, summary') && e.textContent.trim() ? e.textContent : e.matches('button, a') ? `icono: ${e.getAttribute('aria-label')}` : (e.labels && [...e.labels].map((l) => (l.querySelector('span') || l).textContent.trim()).join(' ')) || e.placeholder || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 90); // lo que ve quien mira, no la descripción para lectores de pantalla
  const w = document.createTreeWalker(raiz, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.nodeType === 1 && (n.matches('[hidden], .sr, svg, script') || getComputedStyle(n).display === 'none') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  while (w.nextNode()) {
    const n = w.currentNode;
    if (n.nodeType === 3) { const t = n.data.replace(/\s+/g, ' ').trim(), e = n.parentElement; if (t && !e.closest('button, a, option, select, summary') && !(e.closest('label') && e.closest('label').querySelector('input, select')) && seVe(e)) v.push(t); continue; }
    if (!n.matches('button, a[href], input, select, textarea, summary') || !(seVe(n) || (n.matches('input') && n.closest('label') && seVe(n.closest('label'))))) continue;
    const k = els.push(n), tipo = n.matches('[type=checkbox], [type=radio]') ? `interruptor, ${n.checked ? 'puesto' : 'quitado'}` : n.matches('select') ? `lista: ahora «${n.selectedOptions[0]?.textContent}»; opciones: ${[...n.options].map((o) => o.textContent).join(' / ')}` : n.matches('input, textarea') ? `campo, pone «${n.value}»` : `botón${n.getAttribute('aria-current') ? ', estás aquí' : ''}`;
    v.push(`[${k}] ${nombre(n)} (${tipo}${n.disabled ? ', apagado' : ''})`);
  }
  const s = dlg ? dlg : [...document.querySelectorAll('.hoja')].find((x) => x.clientHeight) || document.scrollingElement;
  return { txt: v.join('\n').slice(0, 7000), abajo: s.scrollTop + s.clientHeight < s.scrollHeight - 8, arriba: s.scrollTop > 8, dlg: !!dlg };
});
async function hace(p, a) {
  if (a.accion === 'baja' || a.accion === 'sube') { await p.evaluate((d) => { const s = document.querySelector('dialog[open]') || [...document.querySelectorAll('.hoja')].find((x) => x.clientHeight) || document.scrollingElement; s.scrollBy(0, d * s.clientHeight * 0.8); }, a.accion === 'baja' ? 1 : -1); return a.accion === 'baja' ? 'mueve la pantalla hacia abajo' : 'mueve la pantalla hacia arriba'; }
  return p.evaluate(({ accion, n, texto }) => {
    const e = (window.__els || [])[Number(n) - 1]; if (!e) return `quiso tocar el ${n}, que no existe`; if (!e.isConnected) return 'tocó algo que ya no estaba';
    const q = (e.textContent.trim() || (e.labels && e.labels[0] && e.labels[0].textContent) || e.getAttribute('aria-label') || e.placeholder || '').replace(/\s+/g, ' ').trim().slice(0, 60); if (e.disabled) return `tocó «${q}», que está apagado`;
    if (e.matches('select')) { const o = [...e.options].find((x) => x.textContent.trim() === String(texto || '').trim()) || [...e.options].find((x) => x.textContent.toLowerCase().includes(String(texto || '\u0000').toLowerCase().trim())); if (!o) return `en la lista «${q}» no encontró «${texto}»`; e.value = o.value; e.dispatchEvent(new Event('change', { bubbles: true })); return `en «${q}» eligió «${o.textContent}»`; }
    if (accion === 'escribe' && e.matches('input:not([type=checkbox]):not([type=radio]), textarea')) { e.focus(); e.value = e.type === 'number' ? String(texto).replace(',', '.').replace(/[^\d.]/g, '') : texto; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return `escribió «${texto}» en «${q}»`; }
    if (e.matches('input:not([type=checkbox]):not([type=radio]), textarea')) { e.focus(); return `puso el dedo en el campo «${q}» y se abrió el teclado: ahora toca escribir (acción «escribe»)`; }
    e.click(); return `tocó «${q}»`;
  }, a);
}
async function uno(id, k) {
  const [encargo, prepara, hecho] = TAREAS[id], quien = QUIEN[k % QUIEN.length], p = await local({ w: 1280, h: 720, d: 1, ua: `${ANDROID} MentaCanelaApp/1.4`, antes: APP }), hechas = []; let dice = '', fin = 'se le acaba la paciencia';
  await p.waitForSelector('#p-comandas:not([hidden])'); await espera(400); if (prepara) await prepara(p); await espera(500);
  let antes = '';
  for (let i = 0; i < TOPE; i++) {
    const m = await mira(p); let a; if (m.txt === antes && hechas.length) hechas[hechas.length - 1] += ' (la pantalla sigue igual)'; antes = m.txt;
    const r = await ia(`Eres ${quien}. Trabajas en la cafetería MentaCanela y usas la tablet de la barra con el dedo. No conoces el programa: guíate solo por lo que pone en la pantalla.
TU ENCARGO: ${encargo}

LO QUE HAS HECHO HASTA AHORA:
${hechas.map((x, j) => `${j + 1}. ${x}`).join('\n') || 'nada todavía'}

LO QUE VES AHORA EN LA PANTALLA${m.dlg ? ' (se ha abierto una ventana encima)' : ''}. Lo que se puede tocar lleva un número entre corchetes:
${m.txt}
${m.abajo ? '(la pantalla sigue hacia abajo)' : ''}${m.arriba ? '(la pantalla sigue hacia arriba)' : ''}

Decide UN solo paso. Si el encargo ya está hecho, o ya sabes la respuesta que te piden, termina. Contesta SOLO con este JSON:
{"pienso":"una frase corta","accion":"toca | escribe | elige | baja | sube | termina | me_rindo","n":número de lo que tocas,"texto":"lo que escribes, la opción que eliges, o tu respuesta si terminas"}`);
    try { a = JSON.parse(r.slice(r.indexOf('{'), r.lastIndexOf('}') + 1)); } catch { hechas.push('dudó y no tocó nada'); continue; }
    if (a.accion === 'termina' || a.accion === 'me_rindo') { fin = a.accion === 'termina' ? 'cree que ha acabado' : 'se rinde'; dice = `${a.pienso || ''} ${a.texto || ''}`.trim(); break; }
    hechas.push(await hace(p, a).catch((e) => `no pudo: ${e.message.slice(0, 60)}`)); await espera(650);
    if (hecho.length < 2 && await hecho(p).catch(() => false)) { fin = 'conseguido'; break; }
  }
  await hasta(async () => !!(await hecho(p, dice)), 1500); const bien = !!(await hecho(p, dice).catch(() => false));
  const juicio = await ia(`Eres ${quien}. Acabas de usar la tablet para esto: ${encargo}\nHiciste: ${hechas.join('; ') || 'nada'}.\nResultado: ${bien ? 'lo conseguiste' : 'NO lo conseguiste'}.\nEn una frase: ¿qué te hizo dudar o perder tiempo, si algo? Si fue fácil, di «Fácil».`, 90).catch(() => '');
  const r = { tarea: id, quien: quien.split(',')[0], bien, toques: hechas.length, fin, dice, hechas, juicio, errores: p.errores }; await p.browserContext().close(); return r;
}
const cola = Object.keys(TAREAS).filter((t) => !SOLO.length || SOLO.includes(t)).flatMap((t, i) => Array.from({ length: VECES }, (_, v) => [t, i + v])), R = [];
await Promise.all(Array.from({ length: A_LA_VEZ }, async () => { while (cola.length) { const [t, k] = cola.shift(); try { const r = await uno(t, k); R.push(r); console.log(`${r.bien ? '✓' : '✗'} ${t} · ${r.quien} · ${r.toques} toques · ${r.fin}\n    ${r.hechas.join(' → ')}${r.dice ? `\n    dice: ${r.dice}` : ''}\n    ${r.juicio}${r.errores.length ? `\n    ERRORES: ${r.errores.join(' | ')}` : ''}`); } catch (e) { console.log(`? ${t}: ${String(e.message).slice(0, 200)}`); } } }));
await nav.close(); const b = R.filter((r) => r.bien); console.log(`\n${b.length} de ${R.length} encargos conseguidos · ${(b.reduce((s, r) => s + r.toques, 0) / (b.length || 1)).toFixed(1)} toques de media · ${Object.entries(usos).map(([m, n]) => `${n} respuestas de ${m.split('/')[1]}`).join(', ')}`);
if (SALIDA) fs.writeFileSync(SALIDA, JSON.stringify(R, null, 1)); process.exit(0);
