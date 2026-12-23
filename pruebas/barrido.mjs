// Barrido en un navegador de verdad: abre cada página en varios tamaños, la recorre entera y apunta lo que un
// visitante notaría: errores de JavaScript, archivos que no cargan, desbordes a lo ancho, cosas que se salen de la
// pantalla, imágenes rotas, botones demasiado pequeños para el dedo, letra diminuta y texto cortado.
// Con AXE=<ruta a axe.min.js> pasa además la auditoría de accesibilidad (contraste, nombres, roles…).
//   CHROME=<chrome.exe> [AXE=<axe.min.js>] node pruebas/barrido.mjs http://127.0.0.1:8792 [--paginas a,b] [--anchos 390,1366] [--fotos carpeta]
// Nada sale a internet salvo las letras y three.js: lo demás (formularios, analíticas…) se corta.
// Vale para cualquier web: las páginas las saca de los .html de la carpeta (o de --paginas).
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

export const requiere = createRequire(path.join(process.env.NPM_RAIZ || execSync('npm root -g').toString().trim(), 'hyperframes', 'package.json'));
export const espera = (ms) => new Promise((r) => setTimeout(r, ms));
export const PERMITIDOS = /^(https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/|https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net)\/|data:|blob:)/;
export const TAMANOS = { 320: [320, 640], 360: [360, 700], 390: [390, 844], 768: [768, 1024], 1024: [1024, 768], 1366: [1366, 768], 1920: [1920, 1080] };

/** Abre una pestaña que no deja salir nada fuera y va apuntando los errores. */
export async function pestana(navegador, { ancho = 1366, alto = 768, tactil = ancho <= 768, movimientoReducido = false, sinJs = false, corta = null } = {}) {
  const p = await navegador.newPage();
  const errores = [], fuera = [];
  await p.setViewport({ width: ancho, height: alto, deviceScaleFactor: 1, isMobile: tactil, hasTouch: tactil });
  if (movimientoReducido) await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  if (sinJs) await p.setJavaScriptEnabled(false);
  await p.setRequestInterception(true);
  p.on('request', (r) => {
    const u = r.url();
    if (corta && corta.test(u)) return r.abort();
    if (/formsubmit\.co/.test(u)) {   // el formulario nunca sale: contesta la prueba (también a la consulta previa del navegador)
      const cab = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
      if (r.method() === 'OPTIONS') return r.respond({ status: 204, headers: cab });
      fuera.push(`${r.method()} ${u} ${r.postData() || ''}`); return r.respond({ status: 200, contentType: 'application/json', headers: cab, body: '{"success":"true"}' });
    }
    if (!PERMITIDOS.test(u)) { fuera.push(u); return r.abort(); }
    r.continue();
  });
  p.on('pageerror', (e) => errores.push(`error de JavaScript: ${String(e.message || e).slice(0, 200)}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) errores.push(`consola: ${m.text().slice(0, 200)}`); });
  p.on('response', (r) => { if (r.status() >= 400 && /127\.0\.0\.1|localhost/.test(r.url())) errores.push(`${r.status()} ${r.url().replace(/^https?:\/\/[^/]+/, '')}`); });
  p.on('requestfailed', (r) => { const u = r.url(); if (/127\.0\.0\.1|localhost/.test(u) && !/ERR_ABORTED/.test(r.failure()?.errorText || '')) errores.push(`no carga: ${u.replace(/^https?:\/\/[^/]+/, '')}`); });
  p.errores = errores; p.fuera = fuera;
  return p;
}

/** Baja hasta el final a saltos (para que aparezca lo que se carga al verse) y vuelve arriba. */
export async function recorre(p, pausa = 260) {
  const alto = await p.evaluate(() => document.documentElement.scrollHeight), paso = Math.round((await p.viewport()).height * 0.85);
  for (let y = 0; y < alto; y += paso) { await p.evaluate((v) => scrollTo(0, v), y); await espera(pausa); }
  await p.evaluate(() => scrollTo(0, 0)); await espera(pausa);
}

/** Lo que se mide dentro de la página. Devuelve una lista de frases. */
export const mide = (p, tactil) => p.evaluate((tactil) => {
  const out = [], esTactil = navigator.maxTouchPoints > 0, W = esTactil ? Math.min(document.documentElement.clientWidth, screen.width) : document.documentElement.clientWidth; // en el móvil el navegador ensancha la página si algo se sale: se compara con la pantalla
  const nombre = (e) => (e.tagName.toLowerCase() + (e.id ? `#${e.id}` : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '')) + ` «${(e.getAttribute('aria-label') || e.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 30)}»`;
  const seVe = (e) => { const s = getComputedStyle(e); if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity < 0.05) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const cadena = (e) => { const c = []; for (let x = e; x && x !== document.documentElement; x = x.parentElement) c.push(x); return c; };
  if (document.documentElement.scrollWidth > W + 1 || (esTactil && innerWidth > screen.width + 1)) out.push(`la página se desborda a lo ancho: ${document.documentElement.scrollWidth} px en una pantalla de ${W}`);

  // lo que se sale por los lados sin que nada lo recorte
  const recortado = (e) => cadena(e).slice(1).some((x) => { const s = getComputedStyle(x); return /hidden|clip|auto|scroll/.test(s.overflowX) || s.position === 'fixed'; });
  const sale = [];
  for (const e of document.body.querySelectorAll('*')) {
    if (e.closest('svg') && e.tagName !== 'svg') continue;
    const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue;
    if ((r.right > W + 2 || r.left < -2) && seVe(e) && getComputedStyle(e).position !== 'fixed' && !recortado(e) && !sale.some((x) => x.contains(e))) sale.push(e);
  }
  for (const e of sale.slice(0, 4)) { const r = e.getBoundingClientRect(); out.push(`se sale de la pantalla (${Math.round(r.left)}…${Math.round(r.right)} de ${W}): ${nombre(e)}`); }

  // imágenes que no han cargado
  for (const i of document.images) if (i.complete && !i.naturalWidth && i.currentSrc) out.push(`imagen rota: ${i.currentSrc.replace(location.origin, '')}`);

  // texto: letra diminuta y texto cortado sin puntos suspensivos
  const peques = new Set(), cortados = new Set();
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const t = n.nodeValue.trim(); if (t.length < 3) continue;
    const e = n.parentElement; if (!e || !seVe(e) || e.closest('[aria-hidden="true"],script,style,noscript')) continue;
    const s = getComputedStyle(e);
    if (parseFloat(s.fontSize) < 11 && parseFloat(s.fontSize) > 0.5 && !e.closest('.pantalla')) peques.add(`${parseFloat(s.fontSize)} px: ${nombre(e)}`);
    if (e.scrollWidth > e.clientWidth + 2 && /hidden|clip/.test(s.overflowX) && s.textOverflow !== 'ellipsis' && s.whiteSpace === 'nowrap' && e.clientWidth > 4 && e.clientHeight > 4) cortados.add(nombre(e));
  }
  [...peques].slice(0, 5).forEach((x) => out.push(`letra muy pequeña, ${x}`));
  [...cortados].slice(0, 5).forEach((x) => out.push(`texto cortado: ${x}`));

  // contraste del texto con su fondo (WCAG AA: 4,5 en letra normal, 3 en letra grande). Los degradados se
  // resuelven con su color más claro y lo que va sobre una foto no se mide.
  const rgba = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const v = m[1].split(/[,\s/]+/).filter(Boolean).map(Number); return [v[0], v[1], v[2], v[3] ?? 1]; };
  const lienzo = document.createElement('canvas').getContext('2d');
  const aRgba = (c) => { if (/^rgba?\(/.test(c)) return rgba(c); const m = c.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)/); if (m) return [m[1] * 255, m[2] * 255, m[3] * 255, m[4] === undefined ? 1 : +m[4]]; lienzo.fillStyle = '#000'; lienzo.fillStyle = c; const h = lienzo.fillStyle; if (h.startsWith('#')) return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 1]; return rgba(h); };
  const sobre = (a, b) => { const k = a[3]; return [a[0] * k + b[0] * (1 - k), a[1] * k + b[1] * (1 - k), a[2] * k + b[2] * (1 - k), 1]; };
  const luz = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const fondoDe = (e, tinta) => {
    const capas = [], igual = (p, q) => q && Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]) < 4;
    for (let x = e; x; x = x.parentElement) {
      const s = getComputedStyle(x);
      if (/url\(/.test(s.backgroundImage)) return null;                      // sobre una imagen: no se puede medir
      if (/gradient/.test(s.backgroundImage)) { const cs = (s.backgroundImage.match(/rgba?\([^)]+\)|color\(srgb[^)]+\)/g) || []).map(aRgba).filter((c) => c && c[3] > 0.02 && !(x === e && igual(c, tinta))); if (cs.length) capas.push(cs.sort((p, q) => luz(q) * q[3] - luz(p) * p[3])[0]); }
      const c = aRgba(s.backgroundColor); if (c && c[3] > 0) capas.push(c);
      if (c && c[3] >= 0.99) break;
    }
    let f = [6, 4, 12, 1];   // fondo de la web
    for (const c of capas.reverse()) f = sobre(c, f);
    return f;
  };
  const flojos = new Map();
  const w2 = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w2.nextNode(); n; n = w2.nextNode()) {
    if (n.nodeValue.trim().length < 2) continue;
    const e = n.parentElement; if (!e || !seVe(e) || e.closest('[aria-hidden="true"],script,style,noscript,[disabled],.pantalla')) continue;
    if (cadena(e).some((x) => +getComputedStyle(x).opacity < 0.9)) continue;   // a medio aparecer
    const s = getComputedStyle(e); if (s.webkitTextFillColor === 'rgba(0, 0, 0, 0)' || /text/.test(s.webkitBackgroundClip || '')) continue;
    const fondo = fondoDe(e, aRgba(s.color)); if (!fondo) continue;
    const tinta = sobre(aRgba(s.color) || [255, 255, 255, 1], fondo);
    const l1 = luz(tinta), l2 = luz(fondo), razon = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const px = parseFloat(s.fontSize), grande = px >= 24 || (px >= 18.66 && +s.fontWeight >= 700);
    if (razon < (grande ? 3 : 4.5)) { const k = `${razon.toFixed(2)} (${s.color} sobre rgb(${fondo.slice(0, 3).map(Math.round).join(',')}), ${px} px): ${nombre(e)}`; flojos.set(nombre(e), k); }
  }
  [...flojos.values()].slice(0, 8).forEach((x) => out.push(`poco contraste, ${x}`));

  // con el dedo: botones y enlaces de menos de 40 px (los enlaces dentro de una frase no cuentan)
  if (tactil) {
    const chicos = [];
    for (const e of document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,[role=button],summary')) {
      if (!seVe(e) || e.closest('[aria-hidden="true"]') || e.tabIndex < 0) continue;
      const s = getComputedStyle(e); if (s.display === 'inline' && e.parentElement && /^(P|LI|SPAN|SMALL|LABEL|DD|TD|FIGCAPTION)$/.test(e.parentElement.tagName)) continue;
      if (e.matches('input[type=checkbox],input[type=radio]') && e.closest('label')) continue;
      const r = e.getBoundingClientRect(); if (r.width < 38 || r.height < 38) chicos.push(`${Math.round(r.width)}×${Math.round(r.height)} ${nombre(e)}`);
    }
    [...new Set(chicos)].slice(0, 6).forEach((x) => out.push(`pequeño para el dedo: ${x}`));
  }
  return out;
}, tactil);

/** Auditoría de accesibilidad con axe-core (si se ha dado su ruta). */
export async function axe(p, ruta) {
  await p.addScriptTag({ content: fs.readFileSync(ruta, 'utf8') });
  const r = await p.evaluate(async () => {
    const res = await window.axe.run(document, { resultTypes: ['violations'], rules: { region: { enabled: false } } });
    return res.violations.map((v) => `accesibilidad (${v.impact}) ${v.id}: ${v.help} → ${v.nodes.slice(0, 3).map((n) => n.target.join(' ') + (n.any?.[0]?.data?.contrastRatio ? ` [${n.any[0].data.contrastRatio} con ${n.any[0].data.fgColor} sobre ${n.any[0].data.bgColor}]` : '')).join(' | ')}${v.nodes.length > 3 ? ` (+${v.nodes.length - 3})` : ''}`);
  });
  return r;
}

export async function navegador() {
  const puppeteer = requiere('puppeteer-core');
  if (!process.env.CHROME) throw new Error('Falta CHROME=<ruta a chrome.exe>');
  return puppeteer.launch({ executablePath: process.env.CHROME, headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--mute-audio', '--window-size=1400,900'] });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), opcion = (n) => { const i = a.indexOf(`--${n}`); return i < 0 ? null : a[i + 1]; };
  const base = (a.find((x) => /^https?:/.test(x)) || 'http://127.0.0.1:8792').replace(/\/$/, '');
  const paginas = (opcion('paginas') || fs.readdirSync('.').filter((f) => f.endsWith('.html')).map((f) => f.replace('.html', '')).join(',')).split(',');
  const anchos = (opcion('anchos') || '360,390,768,1366,1920').split(',').map(Number);
  const fotos = opcion('fotos'); if (fotos) fs.mkdirSync(fotos, { recursive: true });
  const b = await navegador(); let total = 0; const resumen = new Map();
  for (const ancho of anchos) {
    const [w, h] = TAMANOS[ancho] || [ancho, 800];
    for (const pag of paginas) {
      const p = await pestana(b, { ancho: w, alto: h });
      const t0 = Date.now();
      await p.goto(`${base}/${pag}.html`, { waitUntil: 'load', timeout: 30000 }).catch((e) => p.errores.push(`no abre: ${e.message}`));
      await espera(1500); await recorre(p);
      let hallazgos = [...p.errores, ...await mide(p, w <= 768)];
      const dudosos = hallazgos.filter((x) => /^(no carga|imagen rota): /.test(x));
      for (const x of dudosos) { const r = await fetch(base + x.replace(/^[^:]+: /, '')).catch(() => null); if (r && r.ok) hallazgos = hallazgos.filter((y) => y !== x); }
      if (process.env.AXE && (ancho === anchos[0] || ancho === anchos[anchos.length - 1])) hallazgos.push(...await axe(p, process.env.AXE).catch((e) => [`axe no ha podido: ${e.message}`]));
      // --fotos: la primera pantalla; con --enteras, la página entera (la cabecera fija se suelta para que no tape)
      if (fotos && a.includes('--enteras')) { await p.addStyleTag({ content: '.cab{position:absolute!important}.menu-cab{position:static!important}' }); await espera(200); }
      if (fotos) await p.screenshot({ path: path.join(fotos, `${pag}-${ancho}.jpg`), type: 'jpeg', quality: 70, fullPage: a.includes('--enteras') });
      for (const x of new Set(hallazgos)) { total++; const k = `${pag}: ${x}`; resumen.set(k, [...(resumen.get(k) || []), ancho]); }
      await p.close();
      process.stderr.write(`${pag} ${ancho}: ${hallazgos.length} (${((Date.now() - t0) / 1000).toFixed(1)} s)
`);
    }
  }
  await b.close();
  for (const [k, v] of resumen) console.log(`✗ [${v.join(',')}] ${k}`);
  console.log(`\n${paginas.length} páginas × ${anchos.length} anchos · ${resumen.size} hallazgos distintos`);
  process.exit(resumen.size ? 1 : 0);
}
