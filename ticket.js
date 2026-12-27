/* MentaCanela · tickets de papel. Hace el ticket de un pedido y lo manda a la impresora por la vía que tenga este aparato:
   - rawbt: app gratuita de Android que imprime por Bluetooth, wifi o USB. La web le pasa el ticket ya hecho.
   - bluetooth: impresoras Bluetooth de bajo consumo (BLE), sin instalar nada. Chrome en Android, Windows y Mac.
   - serie: impresora emparejada por Bluetooth o por USB-serie, desde Chrome o Edge en un ordenador.
   - red y usb: impresora con cable de red (puerto 9100) o USB. Solo dentro de la app de Android, que es quien habla con ella (app.js).
   - sistema: la ventana de imprimir de siempre, con cualquier impresora instalada.
   El ticket no es una factura: la factura la hace la caja del local. */
(function (raiz) {
  'use strict';
  // Página de códigos 858 (128-255): tildes, ñ y €. Lo que no está aquí no se manda.
  const CP858 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈ€ÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0';
  const COLUMNAS = { 80: 48, 58: 32 };
  const euros = (n) => `${(Number(n) || 0).toFixed(2).replace('.', ',')} €`;

  /** Lo que lleva el ticket, sin saber todavía por dónde sale. p.rev son las líneas y el total ya revisados por el panel. */
  function lineas(p, o = {}) {
    const v = [], pon = (t, a, x = {}) => v.push(Object.assign({ t, a: String(a ?? '') }, x)); const rev = p.rev || p;
    pon('centro', o.local || 'MentaCanela', { g: 1 }); if (o.direccion) pon('centro', o.direccion);
    if (o.demo) pon('centro', 'PEDIDO DE PRUEBA');
    pon('raya');
    pon('par', p.mesa === 'barra' ? 'Barra' : `Mesa ${p.mesa}`, { b: `#${p.codigo || '-'}`, g: 1 });
    pon('txt', new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(p.ts)));
    pon('raya');
    for (const l of rev.lineas || []) {
      pon('par', `${l.cant} x ${l.nombre || l.id}`, { b: l.importe != null ? euros(l.importe) : '', n: 1 });
      if (l.eleccion) pon('txt', l.eleccion, { s: 1 });
      if (l.nota) pon('txt', `Nota: ${l.nota}`, { s: 1, n: 1 });
    }
    pon('raya');
    pon('par', 'TOTAL', { b: euros(rev.total ?? p.total), g: 1 });
    pon('txt', p.pago === 'movil' ? (p.pagoDemo ? 'Pago con el móvil (simulado)' : p.pagoPrueba ? 'PAGO DE PRUEBA: no se ha cobrado' : p.pagado ? `PAGADO con ${(p.pagoMetodo || 'el móvil').replace(/^T/, 't')}${p.pagoAut ? ` (aut. ${p.pagoAut})` : ''}` : 'Pago con el móvil, pendiente') : p.pagado ? 'Cobrado en efectivo' : 'Por cobrar en efectivo');
    if (p.nota) pon('txt', `Nota: ${p.nota}`, { n: 1 });
    if (p.alcohol || (rev.lineas || []).some((l) => l.alcohol)) pon('txt', 'Lleva alcohol: comprobar la edad', { n: 1 });
    pon('raya'); pon('centro', 'Este ticket no es una factura');
    return v;
  }
  const prueba = () => [{ t: 'centro', a: 'MentaCanela', g: 1 }, { t: 'centro', a: 'Prueba de impresión' }, { t: 'raya' }, { t: 'par', a: '1 x Café con leche', b: '1,50 €', n: 1 }, { t: 'txt', a: 'áéíóú ÁÉÍÓÚ ñ Ñ ü ¿? ¡! €' }, { t: 'raya' }, { t: 'par', a: 'TOTAL', b: '1,50 €', g: 1 }, { t: 'centro', a: 'Si lees bien las tildes, está lista' }];

  /** Texto a bytes. Lo que escribe un cliente no puede colar órdenes a la impresora: solo pasan letras, números y signos que se ven. */
  function bytesDe(txt, tildes = true) {
    let s = String(txt).normalize('NFC').replace(/[«»“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, '-').replace(/·/g, '-').replace(/…/g, '...').replace(/\s+/g, ' ');
    if (!tildes) s = s.replace(/€/g, 'EUR').replace(/[¿¡]/g, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const v = [];
    for (const c of s) { const n = c.codePointAt(0), k = tildes ? CP858.indexOf(c) : -1; if (n >= 32 && n < 127) v.push(n); else if (n > 160 && k >= 0) v.push(128 + k); else if (n > 127 && !/\p{M}|\p{C}|\p{Emoji_Modifier}/u.test(c)) v.push(63); }
    return v;
  }
  /** Parte por palabras en trozos de n letras. */
  function parte(v, n) {
    const r = []; let l = [];
    const palabras = []; let w = []; for (const b of v) { if (b === 32) { palabras.push(w); w = []; } else w.push(b); } palabras.push(w);
    for (let x of palabras) {
      if (l.length && l.length + 1 + x.length > n) { r.push(l); l = []; }
      while (x.length > n) { r.push(x.slice(0, n)); x = x.slice(n); }
      l = l.length ? l.concat(32, x) : x;
    }
    r.push(l); return r;
  }
  /** Órdenes ESC/POS, las que entienden casi todas las impresoras de tickets. */
  function escpos(ls, { ancho = 80, tildes = true } = {}) {
    const W = COLUMNAS[ancho] || 48, o = [27, 64, 28, 46, 27, 116, 19]; // empezar, salir del modo chino (muchas de 80 mm lo traen puesto y sacarían símbolos en vez de tildes) y página 858
    const pon = (...b) => { for (const x of b) o.push(x); };
    for (const l of ls) {
      const w = l.g ? W / 2 : W; pon(29, 33, l.g ? 17 : 0, 27, 69, l.g || l.n ? 1 : 0, 27, 97, l.t === 'centro' ? 1 : 0);
      if (l.t === 'raya') pon(...Array(W).fill(45), 10);
      else if (l.t === 'par') {
        const b = bytesDe(l.b, tildes), a = parte(bytesDe(l.a, tildes), Math.max(6, w - b.length - 1));
        a.forEach((x, i) => { pon(...x); if (!i) pon(...Array(Math.max(1, w - x.length - b.length)).fill(32), ...b); pon(10); });
      } else for (const x of parte(bytesDe(l.a, tildes), w - (l.s ? 4 : 0))) { if (l.s) pon(32, 32, 32, 32); pon(...x, 10); }
    }
    pon(29, 33, 0, 27, 69, 0, 27, 97, 0, 10, 10, 10, 10, 29, 86, 66, 0); // avanza y corta
    return Uint8Array.from(o);
  }

  // ---------------------------------------------------------------- por dónde sale
  const nav = raiz.navigator || {}, app = raiz.MCApp;
  const esAndroid = () => /Android/i.test(nav.userAgent || '');
  /** Las vías que puede usar este aparato. La primera vale sin preparar nada. */
  function vias() { if (app) return ['red', 'usb', 'sistema']; const v = ['sistema']; if (esAndroid()) v.push('rawbt'); if (nav.bluetooth && nav.bluetooth.requestDevice) v.push('bluetooth'); if (nav.serial && nav.serial.requestPort) v.push('serie'); return v; }
  const rawbt = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return `intent:base64,${raiz.btoa(s)}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`; };

  // Servicios con los que se anuncian las impresoras de tickets BLE más corrientes
  const corto = (x) => `0000${x}-0000-1000-8000-00805f9b34fb`;
  const SERVICIOS = [corto('18f0'), corto('ff00'), corto('ffe0'), corto('fee7'), '49535343-fe7d-4ae5-8fa9-9fafd205e455', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2'];
  let ble = null, canal = null, puerto = null, cola = Promise.resolve(); let avisa = () => {};
  const conTope = (p, ms, txt) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(txt)), ms); })]).finally(() => clearTimeout(t)); };
  async function abreBLE() {
    const g = await conTope(ble.gatt.connect(), 15000, 'La impresora no contesta. ¿Está encendida y cerca?');
    for (const s of await g.getPrimaryServices()) for (const c of await s.getCharacteristics()) if (c.properties.write || c.properties.writeWithoutResponse) { canal = c; avisa(); return; }
    g.disconnect(); throw new Error('Ese aparato no parece una impresora de tickets.');
  }
  async function abreSerie() { if (!puerto.writable) await conTope(puerto.open({ baudRate: 9600 }), 15000, 'La impresora no contesta. ¿Está encendida y cerca?'); avisa(); }
  // La app dice qué ha pasado con cada ticket; «enviado» es que algo pudo salir en papel
  const MOTIVOS = { conexion: 'La impresora no contesta. Mira que esté encendida y con su cable puesto.', papel: 'La impresora no tiene papel.', tapa: 'La impresora tiene la tapa abierta.', averia: 'La impresora da una avería: apágala y enciéndela.', ocupada: 'La impresora está ocupada con otro programa (la caja).', permiso: 'La impresora por USB necesita permiso: pulsa «Buscar impresora» en Ajustes y acepta.', corte: 'La impresora se ha cortado a mitad del ticket.' };
  let bien = false, falla = ''; // «falla»: por qué no contestó la última vez
  async function conApp(t, { via, ip, clave, repite }, datos) {
    let r; try { r = await app.pide(t, { destino: { via, ip }, datos, clave, repite }, via === 'usb' ? 60000 : 25000); } catch (e) { bien = false; falla = e.message; avisa(); throw e; }
    const no = r.ok ? '' : MOTIVOS[r.motivo] || MOTIVOS.conexion; if (bien !== !!r.ok || falla !== no) { bien = !!r.ok; falla = no; avisa(); } if (no) throw Object.assign(new Error(no), { enviado: !!r.enviado }); return r;
  }
  /** Las impresoras que ve la app: { red: [direcciones], usb: [nombres] }. */
  async function busca() { bien = false; falla = ''; const v = (await app.pide('busca')).impresoras || []; return { red: v.filter((x) => x.via === 'red').map((x) => x.ip), usb: v.filter((x) => x.via === 'usb').map((x) => x.nombre) }; }
  /** Pide permiso y conecta. Tiene que salir de un toque de la persona (lo exige el navegador). */
  async function conectar(via, op = {}) {
    if (via === 'red' || via === 'usb') { await conApp('estado', { via, ip: op.ip }); return; }
    if (via === 'bluetooth') { const d = await nav.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SERVICIOS }); ble = d; canal = null; d.addEventListener('gattserverdisconnected', () => { if (ble === d) { canal = null; avisa(); } }); await abreBLE(); }
    else if (via === 'serie') { puerto = await nav.serial.requestPort(); await abreSerie(); }
  }
  /** Al abrir el panel: si el permiso de la impresora por serie ya está dado, se conecta sola. */
  async function recuerda(via, op = {}) { if (via === 'usb' || (via === 'red' && op.ip)) return conectar(via, op); if (via !== 'serie' || !nav.serial) return; const v = await nav.serial.getPorts(); if (v.length) { puerto = v[0]; await abreSerie(); } }
  /** ¿Ya se eligió impresora? Aunque ahora esté apagada, no hay que volver a buscarla. */
  const elegida = (via, op = {}) => (via === 'red' ? !!op.ip : via === 'bluetooth' ? !!ble : via === 'serie' ? !!puerto : true);
  const conectada = (via) => (via === 'red' || via === 'usb' ? bien : via === 'bluetooth' ? !!canal : via === 'serie' ? !!(puerto && puerto.writable) : true);
  async function manda(via, b, op) {
    if (via === 'red' || via === 'usb') { let s = ''; for (const x of b) s += String.fromCharCode(x); return conApp('imprime', { ...op, via }, raiz.btoa(s)); }
    let va = false; try { // «enviado»: ya había empezado a salir, así que no se repite solo
    if (via === 'bluetooth') {
      if (!ble) throw new Error('Conecta antes la impresora.');
      if (!canal) await abreBLE(); // se apagó o se alejó: se vuelve a conectar sin preguntar
      va = true; for (let i = 0; i < b.length; i += 100) { const x = b.slice(i, i + 100); await conTope(canal.properties.write ? canal.writeValueWithResponse(x) : canal.writeValueWithoutResponse(x), 8000, 'La impresora ha dejado de contestar.'); if (!canal.properties.write) await new Promise((ok) => setTimeout(ok, 25)); }
    } else {
      if (!puerto) throw new Error('Conecta antes la impresora.');
      await abreSerie(); const w = puerto.writable.getWriter(); va = true; try { await conTope(w.write(b), 10000, 'La impresora ha dejado de contestar.'); } finally { w.releaseLock(); }
    }
    } catch (e) { throw Object.assign(e, { enviado: va }); }
  }
  /** La ventana de imprimir: el ticket se pinta como texto en #ticket y el papel se ajusta a su largo. */
  let quita = () => {};
  /** El ticket en pantalla, línea a línea y siempre como texto. */
  function dibuja(ls, z) { const d = raiz.document; z.replaceChildren(...ls.map((l) => { const e = d.createElement('p'); e.className = `t-${l.t}${l.g ? ' t-g' : ''}${l.n ? ' t-n' : ''}${l.s ? ' t-s' : ''}`; const a = d.createElement('span'); a.textContent = l.a; e.append(a); if (l.t === 'par') { const b = d.createElement('span'); b.textContent = l.b; e.append(b); } return e; })); }
  function sistema(ls, ancho) {
    quita();
    const d = raiz.document, z = d.querySelector('#ticket'); dibuja(ls, z);
    z.dataset.ancho = ancho; d.body.classList.add('con-ticket');
    const alto = Math.ceil(z.getBoundingClientRect().height / (parseFloat(raiz.getComputedStyle(d.body).zoom) || 1) * 25.4 / 96) + 12;
    const hoja = [...d.styleSheets].find((s) => /panel\.css/.test(s.href || '')); const n = hoja ? hoja.insertRule(`@page ticket { size: ${ancho}mm ${Math.max(60, alto)}mm; margin: 2mm; }`, hoja.cssRules.length) : -1;
    // Android vuelve a pintar la hoja cada vez que se cambia de impresora o de papel: el ticket se queda puesto hasta que se vuelve a tocar el panel
    quita = () => { d.body.classList.remove('con-ticket'); z.replaceChildren(); if (n >= 0) hoja.deleteRule(n); for (const e of ['pointerdown', 'keydown']) d.removeEventListener(e, quita, true); quita = () => {}; };
    raiz.print(); for (const e of ['pointerdown', 'keydown']) d.addEventListener(e, quita, true);
  }
  /** Imprime. Un ticket detrás de otro: dos a la vez saldrían mezclados. «clave» es el pedido: la app no lo saca dos veces si no se le dice «repite». */
  function imprimir(ls, { via = 'sistema', ancho = 80, tildes = true, ip = '' } = {}, { clave, repite } = {}) {
    if (via === 'sistema') { sistema(ls, ancho); return Promise.resolve(); }
    const b = escpos(ls, { ancho, tildes });
    if (via === 'rawbt') { raiz.location.href = rawbt(b); return Promise.resolve(); }
    const r = cola.then(() => manda(via, b, { ip, clave, repite })); cola = r.catch(() => {}); return r;
  }
  raiz.MCTicket = { lineas, prueba, bytesDe, escpos, rawbt, vias, busca, conectar, recuerda, elegida, conectada, fallo: () => falla, imprimir, dibuja, alCambiar: (f) => { avisa = f; } };
})(typeof window !== 'undefined' ? window : globalThis);
