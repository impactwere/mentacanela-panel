// Carta y pedidos envenenados a propósito (como si alguien escribiera a mano en la base de datos): nada se ejecuta, no salen
// peticiones fuera y las dos páginas siguen vivas. Se quita la CSP para comprobar que el código aguanta por sí solo.
//   python pruebas/servidor.py .. 8796   y   CHROME=<chrome.exe> node pruebas/inyeccion.mjs [http://127.0.0.1:8796]
import { requiere, espera } from './barrido.mjs';
const BASE = process.argv[2] || 'http://127.0.0.1:8796';
let bien = 0, mal = 0; const ok = (c, t, x = '') => { if (c) { bien++; console.log(`  ✓ ${t}`); } else { mal++; console.log(`  ✗ ${t} ${x}`); } };
const nav = await requiere('puppeteer-core').launch({ protocolTimeout: 30000, executablePath: process.env.CHROME, headless: true, args: ['--no-sandbox', '--lang=es-ES'] });
const V = ['<img src=x onerror="window.__x=1">', '"><script>window.__x=1</script>', "' onmouseover='window.__x=1", '" onload="window.__x=1" x="', 'javascript:window.__x=1', '<svg onload=window.__x=1>', 'https://malo.example/f.png'];
let num = 0;
async function prueba(nombre, haz) { // haz(MC-ficha) → { parche, eventos }
  const canal = `iny-${++num}`; const ctx = await nav.createBrowserContext(); const fuera = [];
  const abre = async (u) => {
    const p = await ctx.newPage(); p.errores = []; await p.setBypassCSP(true); await p.setViewport({ width: 1100, height: 850 }); await p.setRequestInterception(true);
    p.on('request', (r) => { const x = r.url(); if (/\/conexion\.js/.test(x)) return r.respond({ status: 200, contentType: 'text/javascript', body: `window.MC_CONEXION={modo:'local',canal:'${canal}',supabase:{url:'',clave:''},web:'${BASE}/WEB_mentacanela/'};` }); if (/^https?:\/\/malo\.example/.test(x)) fuera.push(x); if ((!x.startsWith(BASE) && !/^(data|blob):/.test(x)) || /\.mp4/.test(x)) return r.abort(); r.continue(); });
    p.on('pageerror', (e) => p.errores.push(String(e.stack || e).slice(0, 260))); p.on('dialog', (d) => d.accept().catch(() => {}));
    await p.goto(u, { waitUntil: 'load' }); await espera(250); return p;
  };
  const cl = await abre(`${BASE}/WEB_mentacanela/?mesa=2`);
  const F = await cl.evaluate(() => JSON.parse(JSON.stringify(FICHA))); const { parche, eventos } = haz(F);
  await cl.evaluate((c, p, e) => { if (p !== undefined) localStorage.setItem(`mc-carta-${c}`, JSON.stringify(p)); }, canal, parche);
  await cl.reload({ waitUntil: 'load' }); await espera(300);
  const pn = await abre(`${BASE}/WEB_mentacanela-panel/`); await pn.evaluate(() => document.querySelector('#b-demo').click()); await espera(300);
  if (eventos) { await cl.evaluate((c, v) => { const b = new BroadcastChannel(`mc-${c}`); v.forEach((e) => b.postMessage(e)); }, canal, eventos); await espera(400); }
  // abre lo que se pueda abrir y pasa el ratón por encima
  for (const p of [cl, pn]) await p.evaluate(() => document.querySelectorAll('*').forEach((e) => e.dispatchEvent(new MouseEvent('mouseover', { bubbles: false }))));
  await cl.evaluate(() => { const b = document.querySelector('[data-anade]'); if (b) b.click(); }); await espera(150);
  for (const t of ['carta', 'ajustes', 'comandas']) await pn.evaluate((x) => { const b = document.querySelector(`[data-pestana="${x}"]`); if (b) b.click(); }, t); await espera(150);
  const x = await Promise.all([cl, pn].map((p) => p.evaluate(() => ({ x: window.__x || 0, malos: [...document.querySelectorAll('*')].filter((e) => [...e.attributes].some((a) => /^on/i.test(a.name) || (/^(href|src)$/.test(a.name) && /^\s*javascript:/i.test(a.value)))).length }))));
  const viva = [await cl.$$eval('#cartaBloques [data-anade]', (v) => v.length), await pn.$$eval('.fila-ed', (v) => v.length)];
  ok(!x[0].x && !x[1].x && !x[0].malos && !x[1].malos && !fuera.length, `${nombre}: no se ejecuta nada ni se pide nada fuera`, JSON.stringify([x, fuera]));
  ok(viva[0] > 20 && viva[1] > 20 && !cl.errores.length && !pn.errores.length, `${nombre}: la carta y el panel siguen funcionando`, JSON.stringify([viva, cl.errores[0], pn.errores[0]]));
  await ctx.close();
}
const todos = (F) => F.secciones.flatMap((s) => s.platos);
const cambio = (f) => (F) => ({ parche: { ver: Date.now(), platos: Object.fromEntries(todos(F).slice(0, 40).map((p, i) => [p.id, f(V[i % V.length], i)])) } });
await prueba('nombre y descripción', cambio((v) => ({ nombre: v, corto: v, desc: v })));
await prueba('foto y etiquetas', cambio((v) => ({ foto: v, etiquetas: [v, 'vegano'] })));
await prueba('alérgenos y tipos cambiados', cambio((v, i) => ({ alergenos: [v], etiquetas: [null, { a: 1 }, 5, 'x'][i % 4], desc: [null, 5, {}, []][i % 4], foto: [null, 5, {}, []][i % 4], agotado: v })));
await prueba('nombres que no son texto', cambio((v, i) => ({ nombre: [null, 5, {}, []][i % 4] })));
await prueba('precios que no son números', cambio((v, i) => ({ precio: [v, '3', null, [2], 1e400, -1][i % 6] })));
await prueba('producto nuevo', (F) => ({ parche: { ver: 1, nuevos: [...V.map((v, i) => ({ sec: F.secciones[0].id, plato: { id: `n-a${i}`, nombre: v, desc: v, precio: 2, etiquetas: [v], alergenos: [v] } })), { sec: F.secciones[0].id, plato: { id: V[0], nombre: 'x', precio: 1 } }, null, 5, { sec: null, plato: null }] } }));
await prueba('horario', () => ({ parche: { ver: 1, horario: V.map((v) => ({ dia: v, tramos: [[v, v]] })) } }));
await prueba('horario roto', () => ({ parche: { ver: 1, horario: [null, 5, 'x', {}, { dia: 'x' }, { tramos: [null] }, { dia: 'x', tramos: [[1, 2, 3]] }] } }));
await prueba('ajustes', () => ({ parche: { ver: V[0], mesas: V[0], pagos: V[0], desayunosHasta: V[0], borrados: V[0], platos: V } }));
await prueba('__proto__', () => ({ parche: JSON.parse('{"ver":1,"platos":{"__proto__":{"nombre":"x"},"constructor":{"nombre":"x"}},"__proto__":{"admin":true},"nuevos":[{"sec":"__proto__","plato":{"id":"n-x","nombre":"x","precio":1}}]}') }));
const ped = (F, i, m) => Object.assign({ t: 'pedido', id: `00000000-0000-4000-8000-0000000000${10 + i}`, codigo: 'ABCDE', mesa: 2, pago: 'efectivo', nota: '', total: 3, ts: Date.now(), lineas: [{ id: todos(F)[0].id, nombre: 'x', cant: 1, sel: {}, eleccion: [], nota: '', unidad: 3, importe: 3 }] }, m);
await prueba('pedidos con veneno', (F) => ({ eventos: V.flatMap((v, i) => [ped(F, i, { nota: v, codigo: v, mesa: v, pago: v, metodo: v }), ped(F, i + 20, { id: v, estado: v }), ped(F, i + 40, { lineas: [{ id: v, nombre: v, cant: v, sel: { [v]: [v] }, eleccion: [v], nota: v, unidad: v, importe: v }] })]) }));
await prueba('pedidos rotos', (F) => ({ eventos: [null, 5, {}, { t: 'pedido' }, { t: 'estado', id: 'nadie', estado: V[0], ts: Date.now() }, ped(F, 1, { lineas: null }), ped(F, 2, { lineas: [null, 5] }), ped(F, 3, { lineas: 'x', total: {} }), ped(F, 4, { codigo: null, mesa: null, nota: {} }), ped(F, 5, { ts: 'x' }), ped(F, 6, { ts: 9e15 }), ped(F, 7, { ts: Date.now() + 9e8 })] }));
console.log(`\n${bien} bien, ${mal} mal`); nav.process()?.kill(); process.exit(mal ? 1 : 0);
