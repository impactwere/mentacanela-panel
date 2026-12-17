/* MentaCanela · plantillas de la carta. Las usa construir.py (con node, para la versión estática de index.html) y web.js
   (en vivo, con la carta del panel): así las dos pintan exactamente lo mismo (W0067). Todo dato pasa por esc() (W0006). */
(function (raiz) {
  'use strict';
  const MC = raiz.MC || (typeof require !== 'undefined' ? require('./nucleo.js') : null);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ICO_MAS = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>';
  const foto = (f) => `img/fotos/${encodeURIComponent(f)}.webp`;
  // iconos dibujados por GPT para la propuesta (img/iconos): uno por parte de la carta y los 14 alérgenos de la UE
  const ICO_SEC = new Set(['desayunos', 'calientes', 'zumos', 'batidos', 'salados', 'picar', 'dulces', 'bebidas', 'copas']);
  const icoSec = (id) => (ICO_SEC.has(id) ? `img/iconos/sec-${id}.webp` : '');
  const ALERGENOS = [
    ['gluten', 'Gluten'], ['crustaceos', 'Crustáceos'], ['huevos', 'Huevos'], ['pescado', 'Pescado'], ['cacahuetes', 'Cacahuetes'],
    ['soja', 'Soja'], ['lacteos', 'Lácteos'], ['frutos-cascara', 'Frutos de cáscara'], ['apio', 'Apio'], ['mostaza', 'Mostaza'],
    ['sesamo', 'Sésamo'], ['sulfitos', 'Sulfitos'], ['altramuces', 'Altramuces'], ['moluscos', 'Moluscos'],
  ];
  const NOMBRE_AL = Object.fromEntries(ALERGENOS);
  const icoAl = (id) => `img/iconos/al-${encodeURIComponent(id)}.webp`;
  /** Alérgenos que el local ha marcado en el producto (desde el panel). Sin marcar: no se pinta nada (P02: no se inventa). */
  function alergIcos(p, tam = 20) {
    const l = (p.alergenos || []).filter((a) => NOMBRE_AL[a]);
    if (!l.length) return '';
    return `<span class="alergs" aria-label="Alérgenos: ${esc(l.map((a) => NOMBRE_AL[a]).join(', '))}">${l.map((a) => `<img src="${icoAl(a)}" alt="" title="${esc(NOMBRE_AL[a])}" width="${tam}" height="${tam}" loading="lazy" decoding="async">`).join('')}</span>`;
  }

  function precioTxt(F, p) {
    const d = MC.desde(F, p);
    return `${MC.tieneSuplementos(F, p) ? '<small>desde</small> ' : ''}${esc(MC.euros(d))}`;
  }
  function etiquetas(F, p, max = 2) {
    const l = (p.etiquetas || []).filter((e) => F.etiquetas && F.etiquetas[e] && e !== 'alcohol').slice(0, max);
    return l.length ? `<p class="etqs">${l.map((e) => `<span class="etq etq-${esc(e)}">${esc(F.etiquetas[e].txt)}</span>`).join('')}</p>` : '';
  }
  function estadoPlato(p) { return p.agotado ? '<span class="agotado">Agotado</span>' : ''; }

  function tarjeta(F, p, grande = false) {
    const n = p.corto || p.nombre;
    return `<article class="plato${grande ? ' plato-grande' : ''}${p.agotado ? ' es-agotado' : ''}" id="${grande ? 'd' : 'p'}-${esc(p.id)}" data-id="${esc(p.id)}">`
      + `<button class="plato-abre" type="button" data-abre="${esc(p.id)}" aria-label="Ver ${esc(n)}">`
      + `<img src="${foto(p.foto)}" alt="" width="480" height="480" loading="lazy" decoding="async"></button>`
      + `<div class="plato-txt"><${grande ? 'h3' : 'h4'} class="plato-n">${esc(n)}</${grande ? 'h3' : 'h4'}>${p.desc ? `<p class="plato-d">${esc(p.desc)}</p>` : ''}${etiquetas(F, p)}${alergIcos(p)}</div>`
      + `<div class="plato-pie"><span class="pr">${precioTxt(F, p)}</span>${estadoPlato(p)}`
      + `<button class="mas" type="button" data-anade="${esc(p.id)}" aria-label="Añadir ${esc(n)}"${p.agotado ? ' disabled' : ''}>${ICO_MAS}</button></div></article>`;
  }
  function fila(F, p) {
    const n = p.corto || p.nombre;
    return `<li class="fila${p.agotado ? ' es-agotado' : ''}" id="p-${esc(p.id)}" data-id="${esc(p.id)}">`
      + `<button class="fila-abre" type="button" data-abre="${esc(p.id)}"><span class="fila-n">${esc(n)}</span>${p.desc ? `<span class="fila-d">${esc(p.desc)}</span>` : ''}${etiquetas(F, p, 1)}${alergIcos(p, 18)}</button>`
      + `<span class="pr">${precioTxt(F, p)}</span>${estadoPlato(p)}`
      + `<button class="mas" type="button" data-anade="${esc(p.id)}" aria-label="Añadir ${esc(n)}"${p.agotado ? ' disabled' : ''}>${ICO_MAS}</button></li>`;
  }
  function cartaHTML(F) {
    return F.secciones.map((s) => {
      const vis = s.platos.filter((p) => !p.oculto);
      if (!vis.length) return '';
      const conFoto = vis.filter((p) => p.foto), sinFoto = vis.filter((p) => !p.foto);
      return `<section class="bloque" id="s-${esc(s.id)}" data-sec="${esc(s.id)}" aria-labelledby="t-${esc(s.id)}">`
        + `<div class="bloque-cab">${icoSec(s.id) ? `<img class="bloque-ico" src="${icoSec(s.id)}" alt="" width="72" height="72" loading="lazy" decoding="async">` : ''}<h3 class="bloque-t" id="t-${esc(s.id)}">${esc(s.nombre)}</h3>`
        + `${s.soloHasta ? `<span class="hasta" data-hasta="${esc(s.soloHasta)}">Hasta las ${esc(s.soloHasta)}</span>` : ''}`
        + `${s.intro ? `<p class="bloque-intro">${esc(s.intro)}</p>` : ''}</div>`
        + `${conFoto.length ? `<div class="tarjetas">${conFoto.map((p) => tarjeta(F, p)).join('')}</div>` : ''}`
        + `${sinFoto.length ? `<ul class="filas">${sinFoto.map((p) => fila(F, p)).join('')}</ul>` : ''}</section>`;
    }).join('');
  }
  function saltosHTML(F) {
    return F.secciones.filter((s) => s.platos.some((p) => !p.oculto)).map((s) => `<a href="#s-${esc(s.id)}">${icoSec(s.id) ? `<img src="${icoSec(s.id)}" alt="" width="24" height="24" loading="lazy" decoding="async">` : ''}${esc(s.corto || s.nombre)}</a>`).join('');
  }
  const DESTACADOS = ['red-velvet', 'tarta-zanahoria', 'te'];
  function destacadosHTML(F) {
    return DESTACADOS.map((id) => MC.plato(F, id)).filter((p) => p && !p.oculto && p.foto).map((p) => tarjeta(F, p, true)).join('');
  }
  function horarioHTML(F) {
    return `<tbody>${F.horario.map((h, i) => `<tr data-dia="${i}"><th scope="row">${esc(h.dia)}</th><td>${esc(h.tramos && h.tramos.length ? MC.tramosTxt(h.tramos) : 'Cerrado')}</td></tr>`).join('')}</tbody>`;
  }
  function leyendaAlergenosHTML() {
    return ALERGENOS.map(([id, n]) => `<li><img src="${icoAl(id)}" alt="" width="40" height="40" loading="lazy" decoding="async"><span>${esc(n)}</span></li>`).join('');
  }
  // Reseñas públicas de Google (ficha.resenas): nombre de pila con inicial y de dónde salen. Sin estrellas ni notas (W0061).
  function resenasHTML(F) {
    return (F.resenas || []).map((r, i) => `<li class="resena" id="resena-${i}"><blockquote><p>${esc(r.texto)}</p></blockquote>`
      + `<p class="resena-autor"><span class="resena-ini" aria-hidden="true">${esc((r.nombre || '?').trim().charAt(0))}</span><span><b>${esc(r.nombre)}</b><small>Reseña en Google</small></span></p></li>`).join('');
  }
  const api = { esc, foto, resenasHTML, cartaHTML, saltosHTML, destacadosHTML, horarioHTML, precioTxt, DESTACADOS, ALERGENOS, NOMBRE_AL, icoAl, alergIcos, leyendaAlergenosHTML };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else raiz.MCPlantillas = api;
})(typeof window !== 'undefined' ? window : globalThis);
