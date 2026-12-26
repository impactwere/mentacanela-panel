/* MentaCanela · puente con la app de Android (repositorio mentacanela-app). La app abre este mismo panel sin navegador y le presta lo que una
   web no puede hacer: hablar con la impresora por el cable de red o por USB, avisar por encima de otra aplicación e imprimir en A4.
   En un navegador normal este archivo no hace nada y MCApp no existe. */
(function (w) {
  'use strict';
  if (!/ MentaCanelaApp\/[\d.]+$/.test(w.navigator.userAgent)) return;
  let puerto = null, n = 0, listo; const hay = new Promise((ok) => { listo = ok; }), esperan = new Map();
  w.addEventListener('message', (e) => { // el canal lo da la app al terminar de cargar la página
    if (e.data !== 'mc-app' || !e.ports[0]) return;
    puerto = e.ports[0]; puerto.onmessage = (m) => { let r; try { r = JSON.parse(m.data); } catch (_) { return; } const f = esperan.get(r.id); if (f) { esperan.delete(r.id); f(r); } }; listo();
  });
  /** Pide algo a la app. Si no contesta a tiempo, falla con «enviado»: no se sabe si llegó a salir. */
  async function pide(t, datos = {}, ms = 25000) {
    const id = ++n; let reloj; const tarde = new Promise((_, no) => { reloj = setTimeout(() => { esperan.delete(id); no(Object.assign(new Error('La app no contesta. Ciérrala y vuelve a abrirla.'), { enviado: !!puerto })); }, ms); });
    try { await Promise.race([hay, tarde]); return await Promise.race([new Promise((ok) => { esperan.set(id, ok); puerto.postMessage(JSON.stringify(Object.assign({}, datos, { t, id }))); }), tarde]); } finally { clearTimeout(reloj); }
  }
  w.MCApp = { pide, avisa: (titulo, texto, sonido = true) => pide('aviso', { titulo, texto, sonido }).catch(() => {}) };
  w.print = () => { pide('pagina').catch(() => {}); }; // dentro de una app, la ventana de imprimir la abre la app
})(window);
