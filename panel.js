/* MentaCanela · panel del local: comandas por mesa en vivo, carta (agotados, precios, productos nuevos),
   horario y ajustes, y los QR de cada mesa para imprimir.
   - local: los datos no salen del navegador. Sin contraseña: es una demostración.
   - supabase: correo + contraseña + código de 6 cifras (como el panel de Kebab San Roque); permisos con RLS (es_admin).
   El panel nunca se fía del total que manda el móvil: lo recalcula con su carta y avisa si no cuadra (P21).
   Todo lo que viene de un cliente (notas, nombres) se pinta como texto (W0006). */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const MC = window.MC, F0 = window.FICHA, cfg = window.MC_CONEXION || {};
  const copia = (x) => JSON.parse(JSON.stringify(x));
  const modo = cfg.modo === 'supabase' ? (cfg.supabase && cfg.supabase.url && cfg.supabase.clave ? 'supabase' : 'sinconfig') : 'local';
  const WEB = String(cfg.web || 'https://impactwere.com/mentacanela/').replace(/\/?$/, '/');
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const anuncia = (t) => { $('#anuncio').textContent = t; };
  const icono = (n) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', `#i-${n}`); s.append(u); return s; };
  let tToast = 0;
  /** Dónde va el aviso: en Comandas, en el hueco del menú lateral si cabe, que ahí no tapa ninguna mesa ni se pulsa «Deshacer» sin querer. Si no, arriba y debajo de las franjas. */
  function bajaToast() {
    const x = $('#toast'), ultimo = $('.carril button:last-of-type'); x.style.setProperty('--tiras', `${$('.tiras').offsetHeight}px`);
    x.classList.toggle('al-lado', !x.hidden && !x.classList.contains('mal') && !$('#p-comandas').hidden);
    if (x.classList.contains('al-lado') && x.getBoundingClientRect().top < ultimo.getBoundingClientRect().bottom + 4) x.classList.remove('al-lado');
  }
  if (window.ResizeObserver) new ResizeObserver(bajaToast).observe($('.tiras'));
  /** Aviso corto. Con «accion» ([texto, qué hace]) lleva un botón, para deshacer lo que se acaba de tocar. */
  function toast(t, mal, accion) {
    const x = $('#toast'), b = x.lastElementChild; x.firstElementChild.textContent = t; x.classList.toggle('mal', !!mal); b.hidden = !accion; b.textContent = accion ? accion[0] : ''; b.onclick = accion ? () => { x.hidden = true; accion[1](); } : null;
    x.hidden = false; bajaToast(); clearTimeout(tToast); tToast = setTimeout(() => { x.hidden = true; }, mal || accion ? 6000 : 4000);
  }
  // Lo «recién llegado» se señala una vez: si la clase se queda, al volver a la pestaña la animación empieza otra vez y un pedido de hace 20 minutos parece nuevo.
  document.addEventListener('animationend', (e) => { if (e.animationName === 'nuevo' || e.animationName === 'recien') e.target.closest('.recien')?.classList.remove('recien'); });

  // logotipo en línea (mismo origen) para que tome el color del sitio donde va
  fetch('img/logo.svg').then((r) => r.text()).then((svg) => {
    if (!/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/.test(svg)) return;
    $$('[data-logo]').forEach((e) => { e.innerHTML = svg; const s = e.querySelector('svg'); if (s) { s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'MentaCanela'); } });
  }).catch(() => {});

  const vistas = ['config', 'entrar', 'alta', 'codigo', 'clave', 'nopermiso', 'app'];
  function ver(v) {
    for (const x of vistas) $(`#v-${x}`).hidden = x !== v;
    if (v !== 'app') { const f = $(`#v-${v} input:not([hidden])`) || $(`#v-${v} .btn`) || $(`#v-${v} h1`); if (f) f.focus(); }
  }

  // ================================================================ fuentes de datos
  function fuenteEnlace() {
    const en = window.MCEnlace.crear(cfg);
    return { tomar: (p) => en.enviarPedido(p), escuchar: (cb) => { en.escuchar(cb); }, cambiarEstado: (id, e, x) => en.cambiarEstado(id, e, x),
      cargarParche: () => en.cargarCarta(), publicarParche: (p) => en.publicarCarta(p), probar: (p) => en.enviarPedido(p), sinRed: () => en.sinRed() };
  }
  function fuenteSupabase(sb, sinPermiso) {
    let caido = false, ultimoCambio = 0, anota = () => {}, relee = () => {};
    const mesaDe = (m) => (m === 'barra' ? 'barra' : Number(m));
    const cobro = (r) => ({ pago: r.pago, pagado: !!r.pagado, pagoMetodo: r.pago_metodo || '', pagoAut: r.pago_aut || '', pagoPrueba: !!r.pago_prueba });
    const pedido = (r) => ({ t: 'pedido', id: r.id, codigo: r.codigo, mesa: mesaDe(r.mesa), nota: r.nota || '', total: Number(r.total), lineas: r.lineas || [], alcohol: !!r.alcohol, pagoDemo: false, ts: Date.parse(r.creado), estado: r.estado, ...cobro(r) });
    return {
      async escuchar(cb) {
        // Se lee todo al entrar, cada vez que el tiempo real se (re)conecta y cada 15 segundos: así no se pierde un pedido que
        // entró mientras la tablet no tenía red (el tiempo real no repite lo que se perdió).
        const vistos = new Map(); let leyendo = 0;
        const da = (r, tarde) => {
          const h = `${r.estado}|${!!r.pagado}`; const antes = vistos.get(r.id); if (antes === h) return; vistos.set(r.id, h);
          cb(antes === undefined ? Object.assign(pedido(r), { tarde }) : { t: 'estado', id: r.id, estado: r.estado, ...cobro(r) });
        };
        const leeTodo = async (tarde) => {
          if (leyendo) { if (Date.now() - leyendo < 20000) return; caido = true; } // una lectura colgada (wifi mala) no para las siguientes
          const t0 = Date.now(); leyendo = t0;
          try {
            const { data, error } = await sb.from('pedidos').select('*').gte('creado', new Date(Date.now() - 12 * 3600e3).toISOString()).order('creado', { ascending: false }); // primero los últimos: Supabase da como mucho 1.000 filas
            if (error || !Array.isArray(data)) throw error || new Error('respuesta no válida');
            // si se pierde el permiso (cuenta retirada, sesión cerrada desde otro sitio), la base de datos no da error: da cero pedidos. Hay que decirlo
            if (!data.length) { const { data: si, error: e2 } = await sb.rpc('es_admin'); if (e2 || typeof si !== 'boolean') throw e2 || new Error('respuesta no válida'); if (!si) { sinPermiso(); return; } }
            caido = false; if (ultimoCambio < t0) (data || []).slice().sort((a, b) => Date.parse(a.creado) - Date.parse(b.creado)).forEach((r) => da(r, tarde)); // si acabo de cambiar algo, esta lectura es vieja
          } catch (e) {
            // sin sesión (anulada o caducada) la base de datos responde «permiso denegado»: no es la conexión, hay que volver a entrar
            if (e && e.code === '42501') { sinPermiso(); return; }
            caido = true; if (!tarde) toast('No se han podido leer los pedidos. Revisa la conexión.', true); } finally { if (leyendo === t0) leyendo = 0; }
        };
        anota = (id, estado, pagado) => vistos.set(id, `${estado}|${!!pagado}`);
        relee = () => leeTodo(true); await leeTodo(false);
        // El canal se queda con el pase de la contraseña (aal1) aunque luego se escriba el código, y con ese la base de datos no le manda nada.
        try { await sb.realtime.setAuth(); } catch (_) { /* sin él, quedan las lecturas de cada 15 segundos */ }
        sb.channel('local')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'pedidos' }, (p) => { const r = p.new; if (r && r.id) da(r, true); })
          .subscribe((st) => { if (st === 'SUBSCRIBED') leeTodo(true); });
        setInterval(() => leeTodo(true), 15000);
        window.addEventListener('online', () => leeTodo(true));
      },
      async cambiarEstado(id, estado, extra = {}) { const c = {}; if (!extra.soloCobro) c.estado = estado; if ('pagado' in extra) c.pagado = !!extra.pagado; ultimoCambio = Date.now(); const { data, error } = await sb.from('pedidos').update(c).eq('id', id).select('id, estado, pagado, pago, pago_metodo, pago_aut, pago_prueba'); ultimoCambio = Date.now(); if (error) { relee(); throw Object.assign(new Error(error.message || ''), { motivo: error.code === 'P0001' }); } if (!Array.isArray(data) || !data.length || !data[0].estado) throw new Error('sin permiso'); anota(id, data[0].estado, data[0].pagado); return { ...data[0], ...cobro(data[0]) }; }, // sin filas: la sesión ha caducado o ya no tiene permiso
      async cargarParche() { const { data, error } = await sb.from('carta').select('parche').eq('id', 1).maybeSingle(); if (error) throw error; return data ? data.parche : null; },
      // Solo escribe si la carta sigue siendo la que se leyó (versión «leida»): si otra persona se ha adelantado, no toca nada y se reintenta.
      async publicarParche(parche, leida) { parche.ver = Math.max(Date.now(), (Number(leida) || 0) + 1); const datos = MC.aplicaParche(F0, parche); const q = sb.from('carta').update({ parche, datos, actualizado: new Date().toISOString() }).eq('id', 1); const { data, error } = await (leida ? q.eq('parche->>ver', String(leida)) : q.is('parche->>ver', null)).select('id'); if (error || !Array.isArray(data)) throw error || new Error('respuesta no válida'); return data.length ? { ok: true, todos: true } : { conflicto: true }; },
      async claves() { const { data, error } = await sb.from('mesas_claves').select('mesa, clave'); if (error) throw error; return Object.fromEntries((data || []).map((x) => [x.mesa, x.clave])); },
      // Pedido que apunta el personal: pasa por la misma función que los de los clientes, con la clave de esa mesa. El id evita duplicarlo al reintentar.
      async tomar(p) {
        const claves = await this.claves();
        const { data, error } = await sb.rpc('crear_pedido', { p_mesa: String(p.mesa), p_pago: 'efectivo', /* lo cobra el camarero: con «movil» esperaría a un pago que nadie va a hacer */ p_nota: p.nota || '', p_lineas: p.lineas.map((l) => ({ id: l.id, cant: l.cant, sel: l.sel, nota: l.nota })), p_id: p.id, p_total: p.total, p_clave: claves[p.mesa] || null });
        if (error) throw Object.assign(new Error(error.message || ''), { motivo: error.code === 'P0001' });
        if (!data || !data.id || !(Number(data.total) > 0)) throw new Error('respuesta no válida');
        relee(); return data;
      },
      async pasarela() { const { data, error } = await sb.rpc('pasarela_estado'); if (error) throw error; return data || {}; },
      async devoluciones() { const { data, error } = await sb.from('pagos').select('numero, pedido, codigo, cent, motivo, autorizacion, prueba').eq('estado', 'devolver').order('creado'); if (error) throw error; return data || []; },
      async devuelto(numero) { const { data, error } = await sb.rpc('pago_devuelto', { p_numero: numero }); if (error) throw Object.assign(new Error(error.message || ''), { motivo: error.code === 'P0001' }); return data === true; },
      probar: null,
      sinRed: () => caido,
    };
  }

  // ================================================================ entrar
  let fuente = null;

  // Freno a probar contraseñas o códigos en este aparato: al quinto fallo seguido, 1 minuto; desde el sexto, 5. No se quita recargando.
  // Es el de cortesía: quien ataque sin pasar por el panel se topa con el límite por dirección IP de Supabase, el captcha y el código.
  const FRENO = 'mc-panel-freno';
  const freno = {
    lee() { try { const f = JSON.parse(localStorage.getItem(FRENO)); if (f && f.n > 0 && Math.abs(Date.now() - f.ts) < 3600e3) return f; } catch (_) { /* roto o sin sitio */ } return { n: 0, ts: 0, hasta: 0 }; },
    falla() { const n = this.lee().n + 1, ts = Date.now(); try { localStorage.setItem(FRENO, JSON.stringify({ n, ts, hasta: n < 5 ? 0 : ts + (n === 5 ? 60e3 : 300e3) })); } catch (_) { /* modo privado */ } return n; },
    quita() { try { localStorage.removeItem(FRENO); } catch (_) { /* modo privado */ } },
    aviso() { const q = this.lee().hasta - Date.now(); if (!(q > 0 && q <= 300e3)) return ''; const m = Math.ceil(q / 60e3); return `Demasiados intentos seguidos. Espera ${m === 1 ? '1 minuto' : `${m} minutos`} y prueba otra vez.`; },
  };
  /** Por qué no vale una contraseña ('' si vale). La base de datos de cuentas exige lo suyo; aquí se explica antes y se quitan las que se adivinan. */
  function pegaClave(c, correo) {
    if (c.length < 12) return 'Es corta: tiene que tener 12 caracteres o más.';
    if (new TextEncoder().encode(c).length > 72) return 'Es demasiado larga: 72 caracteres como mucho.';
    let r = c.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    for (const x of ['mentacanela', 'menta', 'canela', 'guadalajara', 'contrasena', 'password', 'qwertyuiop', 'qwerty', 'asdfghjkl', 'admin', 'barra', 'panel', ...String(correo || '').toLowerCase().split(/[@._+-]+/).filter((y) => y.length > 2)]) r = r.split(x).join('');
    let seguidas = 0; for (let i = 1; i < r.length; i++) if (Math.abs(r.charCodeAt(i) - r.charCodeAt(i - 1)) <= 1) seguidas++;
    return r.length < 6 || new Set(r).size < 5 || seguidas > r.length / 2 ? 'Es fácil de adivinar: no uses el nombre del local, tu correo, números seguidos ni letras repetidas.' : '';
  }

  let salirFn = () => location.reload();
  function entrarSupabase() {
    if (!window.supabase) { ver('config'); return; }
    // Cada petición, 12 segundos como mucho: con la wifi colgada, un botón no puede quedarse esperando para siempre.
    // no-store: los pedidos no se quedan en la caché del navegador.
    // Y otros 12 para que termine de llegar: una respuesta a medias ocupaba una de las seis conexiones del navegador, y con seis no entraba ni un pedido.
    const pide = (u, o = {}) => { const c = new AbortController(), t = setTimeout(() => c.abort(), 12000); if (o.signal) o.signal.addEventListener('abort', () => c.abort()); return fetch(u, Object.assign({}, o, { cache: 'no-store', signal: c.signal })).then((r) => { clearTimeout(t); setTimeout(() => c.abort(), 12000); return r; }, (e) => { clearTimeout(t); throw e; }); };
    const sb = window.supabase.createClient(cfg.supabase.url, cfg.supabase.clave, { auth: { storage: window.sessionStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }, global: { fetch: pide } });
    // Sin red, signOut no borra la sesión del aparato y al recargar se volvía a entrar: se borra siempre, conteste o no el servidor.
    const cierra = async () => { $('#v-app').hidden = true; await Promise.race([sb.auth.signOut().catch(() => {}), new Promise((ok) => setTimeout(ok, 3000))]); for (const k of Object.keys(sessionStorage)) if (k.startsWith('sb-')) sessionStorage.removeItem(k); };
    const msg = (id, t) => { $(`#${id}`).textContent = t || ''; };
    const sinRed = (e) => !(e && e.status >= 400 && e.status < 500); // la librería devuelve igual un corte que una contraseña mala: el corte no trae un 4xx
    const muchos = (e) => e.status === 429 || /rate|many/i.test(e.message || '');
    const ocupado = (form, si, txt) => { const b = $('button[type=submit]', form); if (si) { b.dataset.txt = b.textContent; b.textContent = txt; } else if (b.dataset.txt) b.textContent = b.dataset.txt; b.disabled = si; };
    $$('[data-ver]').forEach((b) => b.addEventListener('click', () => { const i = $(`#${b.dataset.ver}`); const v = i.type === 'password'; i.type = v ? 'text' : 'password'; b.textContent = v ? 'Ocultar' : 'Ver'; b.setAttribute('aria-pressed', String(v)); }));
    let factorId = null;
    // Contra robots (opcional, PANEL.md): Turnstile de Cloudflare. Supabase no mira ni la contraseña si no llega su prueba.
    let robot = null, prueba = '';
    if (cfg.supabase.captcha) {
      const s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true;
      s.onload = () => { robot = window.turnstile.render('#e-robot', { sitekey: cfg.supabase.captcha, language: 'es', size: 'flexible', callback: (t) => { prueba = t; }, 'expired-callback': () => { prueba = ''; } }); };
      s.onerror = () => msg('m-entrar', 'No se ha podido cargar la comprobación contra robots. Revisa la conexión y recarga la página.');
      document.head.append(s);
    }
    const otraPrueba = () => { prueba = ''; if (robot !== null) window.turnstile.reset(robot); };
    // La sesión caduca: a los 30 minutos sin tocar nada (salvo en la pantalla fija de la barra) y siempre a las 16 horas del
    // código. La base de datos aplica las 16 horas por su cuenta (es_admin); aquí se avisa en vez de dejar el panel mudo.
    const HORAS = 16, PARADA = 30 * 60e3;
    let cerrando = false; const caduca = async (motivo) => { if (cerrando) return; cerrando = true; sucio = false; sessionStorage.setItem('mc-panel-motivo', motivo); if (window.MCApp) window.MCApp.avisa('Entra otra vez en el panel', 'La sesión se ha cerrado y no llegan los pedidos.'); await cierra(); location.reload(); };
    const CADUCADO = 'Han pasado 16 horas: entra otra vez con tu código.';
    const horaCodigo = (nivel) => Math.max(0, ...(nivel.currentAuthenticationMethods || []).filter((m) => m && m.method === 'totp').map((m) => Number(m.timestamp) * 1000 || 0));
    function vigila(desde) {
      let toque = Date.now();
      for (const e of ['pointerdown', 'keydown', 'wheel']) document.addEventListener(e, () => { toque = Date.now(); }, { passive: true });
      const mira = () => {
        if (Date.now() - desde > HORAS * 3600e3) return caduca(CADUCADO);
        if (sessionStorage.getItem('mc-panel-fija') !== '1' && Date.now() - toque > PARADA) return caduca('Se ha cerrado la sesión tras 30 minutos sin uso.');
      };
      setInterval(mira, 20000);
    }
    const motivo = sessionStorage.getItem('mc-panel-motivo'); if (motivo) { sessionStorage.removeItem('mc-panel-motivo'); msg('m-entrar', motivo); }
    // Si el servidor no contesta al abrir el panel, no es falta de permiso: se dice y se reintenta solo, sin cerrar la sesión.
    let reintento = 0, yaDentro = false;
    // Ya dentro, una comprobación anterior que contesta tarde (wifi mala) no cambia de pantalla: dejaba la barra sin ver los pedidos.
    const sinServidor = () => { if (yaDentro) return; ver('entrar'); msg('m-entrar', 'No hay conexión con el servidor. Se vuelve a intentar solo cada pocos segundos.'); clearTimeout(reintento); reintento = setTimeout(siguiente, 5000); };
    async function siguiente() { clearTimeout(reintento); if (yaDentro) return; try { await pasoSiguiente(); } catch (_) { sinServidor(); } }
    async function pasoSiguiente() {
      const { data: { session } } = await sb.auth.getSession(); if (yaDentro) return;
      if (!session) { ver('entrar'); return; }
      const { data: nivel, error } = await sb.auth.mfa.getAuthenticatorAssuranceLevel(); if (yaDentro) return;
      if (error) { ver('entrar'); return; }
      if (nivel.currentLevel === 'aal2') { if (Date.now() - horaCodigo(nivel) > HORAS * 3600e3) { await caduca(CADUCADO); return; } await conPermiso(); return; }
      const { data: f, error: e1 } = await sb.auth.mfa.listFactors(); if (yaDentro) return; if (e1 && !(e1.status >= 400 && e1.status < 500 && e1.status !== 429)) { sinServidor(); return; }
      const hecho = (f?.totp || []).find((x) => x.status === 'verified');
      if (hecho) { factorId = hecho.id; $('#c-codigo').value = ''; msg('m-codigo', ''); ver('codigo'); return; }
      for (const x of (f?.all || [])) if (x.status !== 'verified') await sb.auth.mfa.unenroll({ factorId: x.id });
      const { data: alta, error: e2 } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'MentaCanela', issuer: 'MentaCanela' });
      if (e2) { msg('m-entrar', 'No se pudo preparar la verificación en dos pasos. Prueba otra vez.'); await sb.auth.signOut(); ver('entrar'); return; }
      factorId = alta.id; $('#a-qr').src = alta.totp.qr_code; $('#a-secreto').textContent = alta.totp.secret; ver('alta');
    }
    async function conPermiso() {
      const { data: ok, error, status } = await sb.rpc('es_admin');
      if (status !== 401 && status !== 403 && (error || typeof ok !== 'boolean')) { sinServidor(); return; }
      if (ok !== true) { await cierra(); ver('nopermiso'); return; }
      if (yaDentro) return; freno.quita();
      // la contraseña que le dio otra persona, o una floja, se cambia antes de seguir (lo apunta en su propia cuenta: clave_propia)
      const { data: { session } } = await sb.auth.getSession();
      const suya = session?.user?.user_metadata?.clave_propia, floja = sessionStorage.getItem('mc-panel-floja') === '1';
      if (!suya || floja) { pideClave(suya ? 'La que tienes es corta o fácil de adivinar. Cámbiala para seguir.' : 'Es la primera vez que entras: cambia la que te han dado por una que solo sepas tú.', session?.user?.email); return; }
      if (yaDentro) return; yaDentro = true; msg('m-entrar', '');
      const { data: nivel } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      vigila((nivel && horaCodigo(nivel)) || Date.now());
      if (sessionStorage.getItem('mc-panel-anotada') !== '1') { const { data: ajenas, error: e3 } = await sb.rpc('registra_entrada'); if (!e3) sessionStorage.setItem('mc-panel-anotada', '1'); if (ajenas > 0) avisaClave(ajenas); }
      $('#miCuenta').hidden = false;
      // cuenta de camarero: se le esconde lo que no puede cambiar (quien manda es la base de datos, que tampoco se lo deja)
      const { data: jefe } = await sb.rpc('es_encargado'); if (jefe === false) $('#v-app').dataset.rol = 'camarero';
      dentro(fuenteSupabase(sb, () => caduca('La sesión se ha cerrado o tu cuenta ya no tiene permiso. Entra otra vez para seguir recibiendo pedidos.')));
    }
    // --------------------------------------------------------------- cambiar la contraseña
    const avisaClave = (n) => { $('#claveAviso span').textContent = `Alguien ha escrito bien tu contraseña desde otro sitio ${n === 1 ? 'una vez' : `${n} veces`} esta semana, sin llegar a poner el código. Si no has sido tú, cámbiala ahora.`; $('#claveAviso').hidden = false; };
    function pideClave(porque, correo) {
      tocada = Date.now(); $('#claveSub').textContent = porque; $('#k-correo').value = correo || ''; for (const x of ['#k-actual', '#k-nueva']) $(x).value = ''; msg('m-clave', '');
      $('#claveVolver').hidden = !yaDentro; $('#claveSalir').hidden = yaDentro; ver('clave');
    }
    $('#claveVolver').addEventListener('click', () => ver('app'));
    // abierta en pleno servicio tapa las comandas: si nadie escribe en 2 minutos, vuelve sola
    let tocada = 0; for (const e of ['input', 'pointerdown']) $('#v-clave').addEventListener(e, () => { tocada = Date.now(); });
    setInterval(() => { if (yaDentro && !$('#v-clave').hidden && Date.now() - tocada > 120e3) ver('app'); }, 10000);
    $$('[data-cambia-clave]').forEach((b) => b.addEventListener('click', async () => { const { data } = await sb.auth.getSession(); pideClave('Los pedidos siguen llegando mientras la cambias.', data?.session?.user?.email); }));
    $('#f-clave').addEventListener('submit', async (e) => {
      e.preventDefault();
      const actual = $('#k-actual').value, nueva = $('#k-nueva').value;
      const pega = !actual ? 'Escribe la contraseña de ahora.' : actual === nueva ? 'La nueva tiene que ser distinta.' : pegaClave(nueva, $('#k-correo').value);
      if (pega) { msg('m-clave', pega); return; }
      ocupado(e.target, true, 'Guardando…'); msg('m-clave', '');
      try {
        const { error } = await sb.auth.updateUser({ password: nueva, current_password: actual, data: { clave_propia: new Date().toISOString() } });
        if (error) {
          msg('m-clave', muchos(error) ? 'Demasiados intentos. Espera unos minutos.' : sinRed(error) ? 'No hay conexión con el servidor. Prueba otra vez.' : /current/i.test(`${error.code} ${error.message}`) ? 'La contraseña de ahora no es esa.'
            : error.code === 'same_password' ? 'La nueva tiene que ser distinta.' : error.code === 'weak_password' ? 'Esa contraseña no vale: es floja o ha salido en una filtración. Prueba con otra.' : 'No se ha podido cambiar. Sal, entra otra vez y prueba.');
          return;
        }
        for (const x of ['#k-actual', '#k-nueva']) $(x).value = ''; sessionStorage.removeItem('mc-panel-floja'); $('#claveAviso').hidden = true;
        const { error: e2 } = await sb.auth.signOut({ scope: 'others' }); // quien la supiera, fuera
        if (yaDentro) ver('app'); else await conPermiso();
        toast(e2 ? 'Contraseña cambiada. No se ha podido cerrar la sesión en los demás aparatos: ciérrala en ellos.' : 'Contraseña cambiada. Se ha cerrado la sesión en los demás aparatos.', !!e2);
      } catch (_) { msg('m-clave', 'No hay conexión con el servidor. Prueba otra vez.'); } finally { ocupado(e.target, false); }
    });
    $('#f-entrar').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = $('#e-correo').value.trim().toLowerCase(), password = $('#e-clave').value;
      if (!email || !password) { msg('m-entrar', 'Escribe tu correo y tu contraseña.'); return; }
      if (freno.aviso()) { msg('m-entrar', freno.aviso()); return; }
      if (cfg.supabase.captcha && !prueba) { msg('m-entrar', 'Espera un segundo: se está comprobando que no eres un robot.'); return; }
      clearTimeout(reintento); ocupado(e.target, true, 'Entrando…'); msg('m-entrar', '');
      try {
        const { data, error } = await sb.auth.signInWithPassword({ email, password, ...(prueba ? { options: { captchaToken: prueba } } : {}) });
        if (error) {
          if (muchos(error)) msg('m-entrar', 'Demasiados intentos. Espera unos minutos.');
          else if (sinRed(error)) msg('m-entrar', 'No hay conexión con el servidor. Prueba otra vez.');
          else if (error.code === 'captcha_failed') msg('m-entrar', 'No se ha podido comprobar que no eres un robot. Prueba otra vez.');
          else { freno.falla(); msg('m-entrar', freno.aviso() || 'Correo o contraseña incorrectos.'); }
          return;
        }
        if (pegaClave(password, email) || data?.weakPassword) sessionStorage.setItem('mc-panel-floja', '1'); else sessionStorage.removeItem('mc-panel-floja');
        $('#e-clave').value = ''; sessionStorage.removeItem('mc-panel-anotada');
        if ($('#e-fija').checked) sessionStorage.setItem('mc-panel-fija', '1'); else sessionStorage.removeItem('mc-panel-fija');
        await siguiente();
      } catch (_) { msg('m-entrar', 'No hay conexión con el servidor. Prueba otra vez.'); } finally { ocupado(e.target, false); otraPrueba(); }
    });
    async function verifica(input, aviso, form) {
      const code = $(input).value.replace(/\D/g, '');
      if (code.length !== 6) { msg(aviso, 'El código tiene 6 cifras.'); return; }
      if (freno.aviso()) { msg(aviso, freno.aviso()); return; }
      ocupado(form, true, 'Comprobando…');
      try {
        const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code });
        if (error) {
          if (muchos(error)) msg(aviso, 'Demasiados intentos. Espera unos minutos.');
          else if (sinRed(error)) msg(aviso, 'No hay conexión con el servidor.');
          else if (freno.falla() >= 5) { await cierra(); ver('entrar'); msg('m-entrar', freno.aviso()); } // y otra vez desde la contraseña
          else { msg(aviso, 'Código incorrecto o caducado.'); $(input).select(); }
          return;
        }
        $(input).value = '';
        // con la hora del aparato mal no se verían los pedidos o echaría a los segundos con «han pasado 16 horas»: el código lleva la hora del servidor
        const { data: nv } = await sb.auth.mfa.getAuthenticatorAssuranceLevel(); const srv = nv ? horaCodigo(nv) : 0;
        if (srv && Math.abs(Date.now() - srv) > 3600e3) { await caduca(`Este aparato tiene mal la fecha o la hora: ahora son las ${new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(srv))}. Ponla en automático en los ajustes y vuelve a entrar.`); return; }
        await conPermiso();
      } catch (_) { msg(aviso, 'No hay conexión con el servidor.'); } finally { ocupado(form, false); }
    }
    $('#f-alta').addEventListener('submit', (e) => { e.preventDefault(); verifica('#a-codigo', 'm-alta', e.target); });
    $('#f-codigo').addEventListener('submit', (e) => { e.preventDefault(); verifica('#c-codigo', 'm-codigo', e.target); });
    for (const id of ['#a-codigo', '#c-codigo']) $(id).addEventListener('input', (e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 6); e.target.value = v; if (v.length === 6) e.target.form.requestSubmit(); });
    salirFn = async () => { await cierra(); location.reload(); };
    siguiente();
  }
  $$('[data-salir]').forEach((b) => b.addEventListener('click', () => { if (sucio && !confirm('Tienes cambios sin guardar. ¿Salir igualmente?')) return; sucio = false; salirFn(); }));

  // ================================================================ sonido y pantalla encendida
  // Apagado de salida; se enciende en Ajustes y se recuerda en este aparato. El navegador no deja sonar hasta el primer toque; la app, sí.
  let audio = null;
  function despiertaAudio() { if (!aparato.sonido) return; try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state !== 'running') audio.resume(); } catch (_) { /* sin sonido */ } }
  document.addEventListener('pointerdown', despiertaAudio, { capture: true, passive: true });
  function suena(tipo) {
    if (!aparato.sonido || !audio) return;
    const notas = tipo === 'recuerda' ? [740] : [660, 880, 1175];
    notas.forEach((f, i) => { const o = audio.createOscillator(), g = audio.createGain(); const t = audio.currentTime + i * 0.17; o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.17); });
  }
  let bloqueo = null;
  async function pantallaEncendida() { try { if ('wakeLock' in navigator && document.visibilityState === 'visible') bloqueo = await navigator.wakeLock.request('screen'); } catch (_) { /* no disponible */ } }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !$('#v-app').hidden) pantallaEncendida(); });

  // ================================================================ estado
  const pedidos = new Map(), estadosPendientes = new Map();
  let guardada = copia(F0), borrador = copia(F0), sucio = false, arrancado = false;

  async function dentro(f) {
    fuente = f; ver('app'); despiertaAudio(); if (window.MCApp) window.MCApp.pide('dentro', { si: true }).catch(() => {}); // la app sigue viva detrás de otra
    const demo = modo !== 'supabase'; $('#demoAviso').hidden = $('#cajaDemo').hidden = !demo; $$('[data-probar]').forEach((b) => { b.hidden = !fuente.probar; });
    if (window.MCApp) $$('#cajaQR, [data-pestana="movil"]').forEach((x) => x.remove()); // los QR se imprimen desde un ordenador
    pantallaEncendida();
    try { const p = await fuente.cargarParche(); if (p) { const C = MC.aplicaParche(F0, p); if (MC.cartaValida(C)) { guardada = C; sincronizado = parcheDe(C); verActual = p.ver || 0; apuntaVersion(p); } } } catch (_) { toast('No se ha podido leer la carta guardada: se usa la de la ficha.', true); }
    borrador = copia(guardada);
    pintaCarta(); pintaAjustes(); pintaComandas();
    await fuente.escuchar(llega);
    if (fuente.devoluciones) { pintaDevolver(); setInterval(pintaDevolver, 30000); pintaPasarela(); }
    setTimeout(() => { arrancado = true; }, 1500);
    pintaComandas();
    // una pantalla que no se cierra nunca no puede ir acumulando pedidos (y notas) de días: se quitan los de más de 12 horas
    setInterval(() => { const corte = Date.now() - 12 * 3600e3; let quita = false; for (const p of pedidos.values()) if (p.ts < corte) { pedidos.delete(p.id); quita = true; } pintaComandas(!quita); compruebaConexion(); }, 30000);
    setInterval(() => { if ([...pedidos.values()].some((p) => porHacer(p) && Date.now() - p.ts > 60000)) suena('recuerda'); }, 45000);
    setInterval(compruebaConexion, 5000);
    setInterval(() => traeCarta().catch(() => {}), 15000);
  }
  function compruebaConexion() {
    const mal = !navigator.onLine || (fuente && fuente.sinRed());
    const c = $('#conexion'); c.dataset.ok = mal ? 'no' : 'si'; c.hidden = !mal;
    c.lastElementChild.textContent = mal ? 'Sin conexión: los pedidos nuevos no están llegando. Se vuelve a intentar solo.' : cfg.modo === 'red' ? 'Demo con el móvil (wifi)' : cfg.modo === 'nube' ? 'Demo en internet' : modo === 'local' ? 'Modo prueba (este navegador)' : 'Conectado';
  }

  // versiones de la carta que ha visto este panel: cada pedido se revisa con la que estaba vigente cuando se hizo
  const HIST = `mc-panel-cartas-${String(cfg.canal || '').replace(/[^A-Za-z0-9_-]/g, '')}`;
  const historial = () => { try { return JSON.parse(localStorage.getItem(HIST) || '[]'); } catch (_) { return []; } };
  function apuntaVersion(parche) {
    if (!parche || !parche.ver) return;
    const h = historial().filter((x) => x.ver !== parche.ver); h.push({ ver: parche.ver, parche }); h.sort((a, b) => a.ver - b.ver);
    try { localStorage.setItem(HIST, JSON.stringify(h.slice(-25))); } catch (_) { /* sin sitio: se revisa con la actual */ }
  }
  let verActual = 0;
  function cartaEn(ts) {
    if (!verActual || verActual <= ts) return guardada;
    const v = historial().filter((x) => x.ver <= ts).pop();
    return v ? MC.aplicaParche(F0, v.parche) : null; // null: no sabemos qué precios tenía entonces
  }
  /** Revisa un pedido con la carta y la hora de cuando se hizo (si luego se agota algo, no es un error del pedido). */
  function revisa(p) {
    const tal = { ok: true, lineas: p.lineas || [], total: Number(p.total), cuadra: true };
    if (modo === 'supabase') return tal; // ya lo ha calculado el servidor con la carta de la base de datos
    const base = cartaEn(p.ts || Date.now());
    if (!base) return Object.assign(tal, { sinComprobar: true });
    const C = copia(base); for (const s of C.secciones) for (const x of s.platos) { x.agotado = false; x.oculto = false; }
    const r = MC.validaPedido(C, { mesa: p.mesa, pago: p.pago, nota: p.nota, lineas: p.lineas || [] }, MC.ahora(p.ts));
    if (!r.ok) return { ok: false, errores: r.errores, lineas: p.lineas || [], total: null };
    return { ok: true, lineas: r.pedido.lineas, total: r.pedido.total, cuadra: Math.abs(r.pedido.total - Number(p.total)) < 0.005 };
  }

  // al abrir el panel llegan de golpe todos los pedidos del día: se pinta una vez, no una por pedido
  let pintando = 0; const pintaLuego = () => { if (!pintando) pintando = setTimeout(() => { pintando = 0; pintaComandas(); }, 30); };
  // solo los estados que existen: «__proto__», una lista o cualquier invento dejaría el panel sin poder pintar ninguna comanda
  const estadoBueno = (e) => typeof e === 'string' && Object.keys(MC.ESTADOS).includes(e);
  function llega(ev) {
    if (!ev || !ev.t) return;
    const reciente = arrancado && (Date.now() - (ev.ts || 0) < 120000 || (ev.tarde && ev.estado === 'nuevo')); // el que llega tarde también suena
    if (ev.t === 'pedido') {
      if (pedidos.has(ev.id)) return;
      const p = Object.assign({}, ev, { estado: estadoBueno(ev.estado) ? ev.estado : 'nuevo', pagado: !!ev.pagado, ts: Number(ev.ts) > 0 && Number(ev.ts) < Date.now() + 864e5 ? Number(ev.ts) : Date.now(), lineas: Array.isArray(ev.lineas) ? ev.lineas.filter((l) => l && typeof l === 'object') : [] });
      const pend = estadosPendientes.get(ev.id); if (pend) { p.estado = pend.estado; p.pagado = pend.pagado; estadosPendientes.delete(ev.id); }
      p.rev = revisa(p);
      pedidos.set(p.id, p);
      if (aparato.auto && directa() && p.estado === 'nuevo' && !salieron()[p.id] && (reciente || p.ts > aparato.desde)) encola(p); // también los que entraron con el panel cerrado o recargando
      if (reciente) { p.recien = true; if (window.MCApp) window.MCApp.avisa(`Pedido nuevo · ${mesaTxt(p.mesa)}`, `${p.rev.lineas.reduce((s, l) => s + (Number(l.cant) || 0), 0)} productos · ${MC.euros(p.rev.total ?? Number(p.total))}`, aparato.sonido); suena('pedido'); if ($('#p-comandas').hidden) toast(`Pedido nuevo · ${mesaTxt(p.mesa)}`, false, ['Ver', () => $('[data-pestana=comandas]').click()]); anuncia(`Pedido nuevo de la ${p.mesa === 'barra' ? 'barra' : `mesa ${p.mesa}`}`); }
      pintaLuego();
    } else if (ev.t === 'estado') {
      const p = pedidos.get(ev.id);
      if (!estadoBueno(ev.estado)) return;
      if (!p) { estadosPendientes.set(ev.id, { estado: ev.estado, pagado: !!ev.pagado }); return; }
      p.estado = ev.estado;
      if ('pagado' in ev) p.pagado = !!ev.pagado;
      if (ev.pago) for (const k of ['pago', 'pagoMetodo', 'pagoAut', 'pagoPrueba']) p[k] = ev[k];
      p.recien = false; pintaLuego();
    }
  }

  // ================================================================ utilidades de hora y mesa
  const minutos = (ts) => Math.max(0, Math.floor((Date.now() - ts) / 60000));
  const espera = (ts) => { const m = minutos(ts); return m < 1 ? 'Ahora' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
  const hora = (ts) => new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
  const mesaTxt = (m) => (m === 'barra' ? 'Barra' : `Mesa ${m}`);

  // ================================================================ comandas
  let verTodos = false, ultimoToque = 0;
  // Un pedido está por hacer o está listo. «preparando» ya no se usa, pero la base de datos lo admite: si llega uno así, sigue por hacer.
  const porHacer = (p) => p.estado === 'nuevo' || p.estado === 'preparando';
  const importe = (p) => p.rev.total ?? Number(p.total), debe = (p) => p.pago === 'efectivo' && !p.pagado;
  const quieto = matchMedia('(prefers-reduced-motion: reduce)');
  function ponEspera(e, p) { const m = minutos(p.ts); e.textContent = espera(p.ts); e.dataset.edad = m >= 10 ? 'tarde' : m >= 5 ? 'tarda' : 'bien'; }
  function pintaComandas(soloTiempos) {
    const vivos = [...pedidos.values()].filter((p) => p.estado !== 'cancelado'), haz = vivos.filter(porHacer).sort((a, b) => a.ts - b.ts), hechos = vivos.filter((p) => !porHacer(p)).sort((a, b) => b.ts - a.ts);
    const bur = $('#numNuevos'); bur.hidden = !haz.length; bur.textContent = haz.length; $('#nNuevo').textContent = haz.length; $('#nServ').textContent = hechos.length;
    const deben = hechos.filter(debe).length, bc = $('#numCobrar'); bc.hidden = !deben; if (bc.firstChild?.data !== String(deben)) bc.replaceChildren(String(deben), el('span', 'sr', ' por cobrar')); // servidas y sin pagar: para no olvidarlas en la otra pestaña
    document.title = `${haz.length ? `(${haz.length}) ` : ''}Comandas · MentaCanela`;
    if (soloTiempos) { for (const p of haz) if (p.nodo) ponEspera($('.com-hora', p.nodo), p); return; }
    cuelga(haz); pintaListos(hechos); $('#sinPedidos').hidden = haz.length > 0; $('#sinListos').hidden = hechos.length > 0;
  }
  /** El tique de un pedido. Se guarda y solo se rehace si algo ha cambiado: así no parpadea ni pierde el foco cada vez que entra otro. Que haya salido su ticket se
      apunta sin rehacerlo: si justo entonces hay un dedo en «Listo», ese toque se perdería. */
  /** Lo que pone el botón del ticket. Cuando dice algo más que «Ticket» va sin el icono: con los dos no cabe en un tique estrecho. */
  const diceTicket = (tk, t) => { tk.lastElementChild.textContent = t; tk.classList.toggle('dice', t !== 'Ticket'); };
  const marcaTicket = (p) => { const tk = $('.com-ticket', p.nodo); if (!tk || tk.disabled) return; diceTicket(tk, p.impreso ? 'Ticket ✓' : 'Ticket'); tk.setAttribute('aria-label', tk.getAttribute('aria-label').replace(/^(Volver a imprimir|Imprimir)/, p.impreso ? 'Volver a imprimir' : 'Imprimir')); };
  function nodoDe(p) {
    const f = [porHacer(p), p.pagado, p.pago, p.pagoMetodo, p.pagoPrueba].join(); if (p.nodo && p.firma === f) { marcaTicket(p); return p.nodo; }
    try { p.nodo = tarjeta(p); } catch (e) { const m = el('article', 'comanda'); m.dataset.id = p.id; m.append(el('span', 'com-hora'), el('p', 'com-alerta', `⚠ El pedido #${p.codigo || '—'} ha llegado mal: pregunta en la ${mesaTxt(p.mesa).toLowerCase()}.`)); p.nodo = m; console.warn('Pedido ilegible', e); } // uno roto no esconde los demás
    p.firma = f; return p.nodo;
  }
  /** Reparte los tiques en las columnas que caben: cada uno, del más antiguo al más nuevo, va a la que está más corta. */
  let columnas = 1;
  const caben = () => { const z = $('#l-nuevo'); return z.clientWidth ? getComputedStyle(z).gridTemplateColumns.split(' ').length : columnas; };
  const largo = (p) => 6 + (p.nota ? 1.5 : 0) + (p.rev.ok && p.rev.cuadra ? 0 : 2) + p.rev.lineas.reduce((s, l) => s + 1.2 + (l.eleccion ? 0.7 : 0) + (l.nota ? 0.7 : 0), 0);
  function cuelga(v) {
    const z = $('#l-nuevo'); columnas = caben(); const mueve = !quieto.matches && z.clientWidth && v.length < 40, antes = new Map();
    if (mueve) for (const n of $$('.comanda', z)) antes.set(n, n.getBoundingClientRect());
    const cols = Array.from({ length: columnas }, () => ({ alto: 0, nodos: [] }));
    for (const p of v) { const c = cols.reduce((a, b) => (b.alto < a.alto ? b : a)); c.alto += largo(p); c.nodos.push(nodoDe(p)); ponEspera($('.com-hora', p.nodo), p); }
    while (z.children.length > columnas) z.lastElementChild.remove();
    while (z.children.length < columnas) z.append(el('div', 'colgados'));
    cols.forEach((c, k) => { // solo se mueve lo que cambia de sitio, por lo mismo
      const d = z.children[k]; for (const n of [...d.children]) if (!c.nodos.includes(n)) n.remove();
      c.nodos.forEach((n, i) => { if (d.children[i] !== n) d.insertBefore(n, d.children[i] || null); });
    });
    if (mueve) for (const [n, a] of antes) if (n.isConnected) { const b = n.getBoundingClientRect(), x = a.left - b.left, y = a.top - b.top; if (x || y) n.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2, .8, .2, 1)' }); }
  }
  if (window.ResizeObserver) new ResizeObserver(() => { if (caben() !== columnas) pintaComandas(); }).observe($('#l-nuevo')); // al girar la tablet caben otras
  /** Los que ya han salido: arriba los que faltan por cobrar, y debajo los cobrados. */
  function pintaListos(v) {
    const z = $('#l-servido'), falta = v.filter(debe), hecho = v.filter((p) => !debe(p)), suma = (x) => MC.euros(x.reduce((s, p) => s + importe(p), 0));
    const grupo = (t, lista, total, tope) => { // con cientos, solo los últimos: el resto, si se pide
      const s = el('section', 'listos'), h = el('h2', '', t); h.append(el('b', '', total)); s.append(h, ...(verTodos ? lista : lista.slice(0, tope)).map(nodoDe));
      if (lista.length > tope) { const b = el('button', 'btn btn-2 btn-peq mas-servidos', verTodos ? 'Ver menos' : `Ver los ${lista.length}`); b.type = 'button'; b.addEventListener('click', () => { verTodos = !verTodos; pintaComandas(); }); s.append(b); }
      return s;
    };
    const g = []; if (falta.length) g.push(grupo('Por cobrar', falta, suma(falta), 30));
    if (hecho.length) g.push(grupo('Cobrados', hecho, suma(hecho.filter((p) => p.pagado && !p.pagoPrueba && !p.pagoDemo)), 12));
    z.replaceChildren(...g);
  }
  /** Cambia el estado o el cobro y lo guarda. Cobrar no toca el estado: otra persona puede haberlo cambiado; y quizá lo cobró otra hace un momento. */
  async function cambia(p, estado, extra = {}) {
    const r = await fuente.cambiarEstado(p.id, estado, estado === p.estado && modo === 'supabase' ? Object.assign({ soloCobro: true }, extra) : extra);
    p.estado = (r && r.estado) || estado; if (r && 'pagado' in r) p.pagado = !!r.pagado; else if ('pagado' in extra) p.pagado = extra.pagado;
    if (r && r.pago) for (const k of ['pago', 'pagoMetodo', 'pagoAut', 'pagoPrueba']) p[k] = r[k];
  }
  const noGuardado = (e) => toast(e && e.motivo ? `${e.message}.` : 'No se ha podido guardar el cambio. Revisa la conexión.', true);
  /** Botón que guarda algo. Al irse un tique, otro ocupa su sitio: un segundo toque impaciente no puede caer en él. */
  function boton(txt, cls, fn, ico) {
    const b = el('button', `btn ${cls || ''}`); b.type = 'button'; if (ico) b.append(icono(ico)); b.append(el('span', '', txt));
    b.addEventListener('click', async () => { const ya = Date.now() - ultimoToque < 450; ultimoToque = Date.now(); if (ya) return; b.disabled = true; try { await fn(); ultimoToque = Date.now(); } catch (e) { noGuardado(e); } finally { b.disabled = false; } });
    return b;
  }
  const deshaz = (p, estado, extra) => ['Deshacer', async () => { try { await cambia(p, estado, extra); } catch (e) { noGuardado(e); } pintaComandas(); }];
  async function listo(p) { // el tique se descuelga mientras se guarda; si no se puede guardar, vuelve a su sitio
    const n = p.nodo, antes = p.estado; n.classList.add('sale');
    try { await Promise.all([cambia(p, 'servido'), new Promise((ok) => { setTimeout(ok, quieto.matches ? 0 : 200); })]); } finally { n.classList.remove('sale'); }
    pintaComandas(); toast(`${mesaTxt(p.mesa)}, listo`, false, deshaz(p, antes)); anuncia(`Pedido de la ${mesaTxt(p.mesa).toLowerCase()} listo`);
  }
  async function cobra(p) {
    await cambia(p, p.estado, { pagado: true }); pintaComandas();
    if (p.pago === 'movil' && (p.pagoMetodo || p.pagoAut) && !p.pagoPrueba) { toast(`${mesaTxt(p.mesa)}: ya lo había pagado con el móvil. No cobres otra vez: si te ha dado dinero, devuélveselo.`, true); return; } // el banco lo ha confirmado mientras iban a cobrar
    toast(`${mesaTxt(p.mesa)}: cobrado ${MC.euros(importe(p))}`, false, deshaz(p, p.estado, { pagado: false }));
  }
  const pagoDe = (p) => (p.pago === 'movil'
    ? el('span', `pago movil${p.pagado ? ' pagado' : ''}`, p.pagoDemo ? `${({ tarjeta: 'Tarjeta', bizum: 'Bizum', wallet: 'Apple/Google Pay' })[p.metodo] || 'Móvil'} · simulado` : p.pagoPrueba ? 'PRUEBA · no cobrado' : p.pagado ? `${p.pagoMetodo || 'Móvil'} · pagado` : 'Móvil · pendiente')
    : el('span', `pago${p.pagado ? ' pagado' : ''}`, p.pagado ? 'Cobrado' : 'Por cobrar'));
  const alertaDe = (p) => (!p.rev.ok ? el('p', 'com-alerta', `⚠ Este pedido no cuadra con la carta (${p.rev.errores[0]}). Confírmalo con la mesa antes de prepararlo.`)
    : !p.rev.cuadra ? el('p', 'com-alerta', `⚠ El móvil decía ${MC.euros(p.total)}; con la carta son ${MC.euros(p.rev.total)}. Cobra ${MC.euros(p.rev.total)}.`) : '');
  function botonesDe(p, haz) { // «Ticket» y «Listo»; lo demás, dentro de «Más»
    const acc = el('div', 'com-acciones'), de = `de la ${mesaTxt(p.mesa).toLowerCase()}, pedido ${p.codigo || ''}`;
    const tk = el('button', 'btn btn-2 com-ticket'); tk.type = 'button'; tk.append(icono('ticket'), el('span')); diceTicket(tk, p.impreso ? 'Ticket ✓' : 'Ticket'); tk.setAttribute('aria-label', `${p.impreso ? 'Volver a imprimir' : 'Imprimir'} el ticket ${de}`);
    tk.addEventListener('click', async () => { const t = tk.lastElementChild.textContent; tk.disabled = true; diceTicket(tk, T.elegida(aparato.via, aparato) ? 'Saliendo…' : 'Buscando…'); await imprimePedido(p); tk.disabled = false; diceTicket(tk, p.impreso ? 'Ticket ✓' : t); });
    acc.append(tk); if (haz) { const b = boton('Listo', 'com-listo', () => listo(p), 'hecho'); b.setAttribute('aria-label', `Listo: pedido ${de}`); acc.append(b); } else if (debe(p)) acc.append(boton('Cobrar', '', () => cobra(p)));
    return acc;
  }
  function tarjeta(p) {
    const haz = porHacer(p), a = el('article', `comanda${haz ? '' : ' fila'}`); a.dataset.estado = haz ? 'nuevo' : 'servido'; a.dataset.id = p.id;
    if (p.recien) { a.classList.add('recien'); p.recien = false; }
    const mas = el('button', 'com-mas'); mas.type = 'button'; mas.append(icono('mas')); mas.setAttribute('aria-label', `Ver el pedido ${p.codigo || ''} entero, ${haz ? 'anularlo o cobrarlo' : 'o devolverlo a comandas'}`); mas.addEventListener('click', () => abreComanda(p));
    a.addEventListener('click', (e) => { if (!e.target.closest('button') && Date.now() - ultimoToque > 450) abreComanda(p); }); // tocar el tique también lo abre
    const cab = el('div', 'com-cab'), mesa = el('span', 'com-mesa', mesaTxt(p.mesa)), dato = el('span', 'com-dato'); dato.append(el('span', 'com-cod', `#${p.codigo || '—'}`), ` · ${hora(p.ts)}`);
    const pie = el('div', 'com-pie'); pie.append(el('span', 'com-total', MC.euros(importe(p)))); if (haz || !debe(p)) pie.append(pagoDe(p)); if (p.rev.lineas.some((l) => l.alcohol) || p.alcohol) pie.append(el('span', 'pago alcohol', '+18'));
    if (!haz) { // ya ha salido: una fila, con lo justo para cobrar
      cab.append(mesa, dato); a.append(cab, el('p', 'com-resumen', p.rev.lineas.map((l) => `${l.cant} ${l.nombre || l.id}`).join(', ')), pie, botonesDe(p, false), mas); return a;
    }
    cab.append(mesa, el('span', 'com-hora'), dato, mas); a.append(cab);
    const ul = el('ul', 'com-lineas');
    for (const l of p.rev.lineas) {
      const li = el('li'); li.append(el('span', 'com-cant', String(l.cant)), el('span', 'com-n', l.nombre || l.id));
      if (l.eleccion) li.append(el('span', 'com-ex', l.eleccion)); if (l.nota) li.append(el('span', 'com-nota-l', `«${l.nota}»`)); ul.append(li);
    }
    a.append(ul); if (p.nota) a.append(el('p', 'com-nota', p.nota)); a.append(alertaDe(p), pie, botonesDe(p, true)); return a;
  }
  /** La comanda por dentro: el tique como sale en papel y lo que se hace de vez en cuando. «porque» explica por qué no se ha podido imprimir. */
  function abreComanda(p, porque) {
    const d = $('#dlgComanda'), z = $('#cmBotones'), di = (t) => { $('#cmAviso').textContent = t || ''; };
    $('#cmT').textContent = `${mesaTxt(p.mesa)} · #${p.codigo || '—'}`; di(porque); T.dibuja(ticketDe(p), $('#cmPapel'));
    const cierra = async (f) => { await f(); d.close(); pintaComandas(); }, cerrar = () => { const b = el('button', 'btn btn-2', 'Cerrar'); b.type = 'button'; b.addEventListener('click', () => d.close()); return b; };
    const im = el('button', 'btn', porque ? 'Probar otra vez' : 'Imprimir el ticket'); im.type = 'button'; im.addEventListener('click', async () => { im.disabled = true; im.textContent = T.elegida(aparato.via, aparato) ? 'Saliendo…' : 'Buscando la impresora…'; const antes = p.impreso; p.impreso = false; await imprimePedido(p); if (p.impreso) { if (d.open) d.close(); } else { p.impreso = antes; im.disabled = false; im.textContent = 'Probar otra vez'; } });
    const v = [im]; if (debe(p)) v.push(boton('Ya ha pagado', 'btn-2', () => cierra(() => cobra(p))));
    if (!porHacer(p)) v.push(boton('Volver a ponerlo en comandas', 'btn-2', () => cierra(() => cambia(p, 'nuevo'))));
    else {
      const an = el('button', 'btn btn-peligro', 'Anular el pedido'); an.type = 'button'; v.push(an);
      an.addEventListener('click', () => { // no se puede deshacer: pregunta antes
        di(`¿Anular este pedido? Díselo a la mesa: a su móvil no le llega ningún aviso.${p.pago === 'movil' && p.pagado && !p.pagoDemo ? ` Ya está pagado: hay que devolver ${MC.euros(p.total)} desde el banco.` : ''}`);
        const no = el('button', 'btn btn-2', 'No, dejarlo'); no.type = 'button'; no.addEventListener('click', () => abreComanda(p));
        z.replaceChildren(boton('Sí, anular', 'btn-mal', () => cierra(async () => { await cambia(p, 'cancelado'); pintaDevolver(); toast(`Pedido de la ${mesaTxt(p.mesa).toLowerCase()} anulado`); })), no);
      });
    }
    z.replaceChildren(...v, cerrar()); if (!d.open) d.showModal(); d.scrollTop = 0;
  }
  for (const d of $$('dialog')) d.addEventListener('click', (e) => { if ((e.target === d && d.id === 'dlgComanda') || e.target.closest('[data-cierra]')) d.close(''); }); // tocar fuera cierra la comanda. «Cancelar» no es un botón de enviar: la tecla Intro lo pulsaba a él y se perdía lo escrito
  // ================================================================ pagos con el móvil: lo que hay que devolver y si se está ofreciendo
  /** El banco cobró y el pedido no se va a servir (anulado, pagado dos veces…). Se queda a la vista hasta que alguien lo devuelva desde el banco. */
  async function pintaDevolver() {
    if (!fuente || !fuente.devoluciones) return; let v; try { v = await fuente.devoluciones(); } catch (_) { return; } if (!Array.isArray(v)) return; // sin red o contesta otra cosa: se queda lo que había
    $('#devolver').replaceChildren(...v.map((d) => {
      const x = el('p', 'tira'), b = el('button', 'btn btn-peq btn-2', 'Ya lo he devuelto'); b.type = 'button';
      x.append(el('span', '', `${d.prueba ? 'PRUEBA · ' : ''}Hay que devolver ${MC.euros(d.cent / 100)} del pedido #${d.codigo}: ${d.motivo}. Se hace en la web del banco (operación ${d.numero}${d.autorizacion ? `, autorización ${d.autorizacion}` : ''}).`), b);
      b.addEventListener('click', async () => { if (!confirm(`¿Seguro que ya has devuelto ${MC.euros(d.cent / 100)} desde la web del banco? Este botón no devuelve el dinero: solo quita el aviso.`)) return; b.disabled = true; try { await fuente.devuelto(d.numero); } catch (e) { toast(e && e.motivo ? e.message : 'No se ha podido guardar. Revisa la conexión.', true); } b.disabled = false; pintaDevolver(); });
      return x;
    }));
  }
  async function pintaPasarela() {
    let p; try { p = await fuente.pasarela(); } catch (_) { return; } if (!p || typeof p !== 'object') return; const a = $('#ajMovilAviso');
    a.textContent = !p.activa ? 'Todavía no se ofrece a los clientes, aunque lo marques: falta activar la pasarela del banco.' : p.prueba ? 'La pasarela está en pruebas: los pagos no se cobran.' : ''; a.hidden = !a.textContent;
  }
  // pedido de prueba (solo demostración): datos inventados
  $$('[data-probar]').forEach((b) => b.addEventListener('click', async () => {
    const g = MC.grupo(guardada, 'tipo-cafe'); const leche = g && (g.items.find((i) => /leche/.test(i.id)) || g.items[0]);
    const lineas = [{ id: 'cafe', cant: 2, sel: leche ? { 'tipo-cafe': [leche.id] } : {}, nota: '' }, { id: 'red-velvet', cant: 1, sel: {}, nota: '' }];
    const mesa = 1 + Math.floor(Math.random() * guardada.mesas);
    const r = MC.validaPedido(guardada, { mesa, pago: guardada.pagos.efectivo ? 'efectivo' : 'movil', nota: 'Pedido de prueba', lineas });
    if (!r.ok) { toast(`No se puede: ${r.errores[0]}`, true); return; }
    try { await fuente.probar(Object.assign({}, r.pedido, { pagoDemo: r.pedido.pago === 'movil' })); toast(`Pedido de prueba enviado (mesa ${mesa})`); } catch (_) { toast('No se ha podido enviar. Revisa la conexión.', true); }
  }));

  // ================================================================ pestañas
  $$('[data-pestana]').forEach((b) => b.addEventListener('click', () => {
    const t = b.dataset.pestana, en = { mesas: 'ajustes', movil: 'ajustes' }[t] || t; // los QR se abren desde Ajustes
    $$('.carril [data-pestana]').forEach((x) => { if (x.dataset.pestana === en) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
    for (const k of ['comandas', 'listos', 'nota', 'carta', 'movil', 'mesas', 'ajustes']) $(`#p-${k}`).hidden = k !== t;
    $('#toast').hidden = true;
    if (t === 'nota') pintaNota(); if (t === 'carta') marcaSeccion();
    if (t === 'mesas') pintaQRs();
    if (t === 'movil') pintaProbar();
    if (t === 'ajustes') { pintaAparato(); if (window.MCApp && aparato.via === 'red' && !buscando) T.recuerda('red', aparato).catch(() => {}); } // lo que diga de la impresora, que sea de ahora
    $(`#p-${t}`).scrollTop = 0;
  }));

  // ================================================================ carta
  const CAMPOS = ['nombre', 'precio', 'desc', 'agotado', 'oculto'];
  function parcheDe(C) {
    const base = new Map(); for (const s of F0.secciones) for (const p of s.platos) base.set(p.id, p);
    const platos = {}, nuevos = [];
    for (const s of C.secciones) for (const p of s.platos) {
      const b = base.get(p.id);
      if (!b) { nuevos.push({ sec: s.id, plato: { id: p.id, nombre: p.nombre, precio: p.precio, desc: p.desc || '', agotado: !!p.agotado, oculto: !!p.oculto, etiquetas: p.etiquetas || [], alergenos: p.alergenos || [] } }); continue; }
      const c = {};
      const al = (x) => JSON.stringify([...(x.alergenos || [])].sort());
      if (al(p) !== al(b)) c.alergenos = [...(p.alergenos || [])];
      for (const k of CAMPOS) { const bool = k === 'agotado' || k === 'oculto'; const x = bool ? !!p[k] : (p[k] ?? ''); const y = bool ? !!b[k] : (b[k] ?? ''); if (x !== y) c[k] = x; }
      if (Object.keys(c).length) platos[p.id] = c;
    }
    const P = { platos, nuevos, borrados: [] };
    if (JSON.stringify(C.horario) !== JSON.stringify(F0.horario)) P.horario = C.horario;
    if (C.mesas !== F0.mesas) P.mesas = C.mesas;
    if (JSON.stringify(C.pagos) !== JSON.stringify(F0.pagos)) P.pagos = C.pagos;
    if (C.desayunosHasta !== F0.desayunosHasta) P.desayunosHasta = C.desayunosHasta;
    return P;
  }
  const busca = (C, id) => { for (const s of C.secciones) { const p = s.platos.find((x) => x.id === id); if (p) return p; } return null; };
  // Dos personas pueden tener el panel abierto a la vez: antes de publicar se trae lo que haya guardado la otra y se le suma solo
  // lo que he cambiado yo (si las dos tocan el mismo dato, gana la última). Sin esto, la segunda borraba lo de la primera.
  let sincronizado = { platos: {}, nuevos: [], borrados: [] };
  const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function fusiona(base, mio, suyo) {
    const R = copia(suyo); R.platos = R.platos || {}; R.nuevos = R.nuevos || [];
    const pon = (o, k, v) => { if (v === undefined) delete o[k]; else o[k] = copia(v); };
    for (const id of new Set([...Object.keys(base.platos || {}), ...Object.keys(mio.platos || {})])) {
      const b = (base.platos || {})[id] || {}, m = (mio.platos || {})[id] || {};
      for (const k of new Set([...Object.keys(b), ...Object.keys(m)])) if (!igual(b[k], m[k])) { R.platos[id] = R.platos[id] || {}; pon(R.platos[id], k, m[k]); if (!Object.keys(R.platos[id]).length) delete R.platos[id]; }
    }
    const por = (P) => new Map((P.nuevos || []).map((n) => [n.plato.id, n])); const nb = por(base), nm = por(mio), nr = por(R);
    for (const [id, n] of nm) {
      if (!nb.has(id)) { nr.set(id, copia(n)); continue; }
      const b = nb.get(id), r = nr.get(id); if (!r) { if (!igual(b, n)) nr.set(id, copia(n)); continue; } // la otra lo borró: vuelve solo si yo lo he cambiado
      for (const k of Object.keys(n.plato)) if (!igual(b.plato[k], n.plato[k])) r.plato[k] = copia(n.plato[k]);
    }
    for (const id of nb.keys()) if (!nm.has(id)) nr.delete(id);
    R.nuevos = [...nr.values()];
    for (const k of ['horario', 'mesas', 'pagos', 'desayunosHasta']) if (!igual(base[k], mio[k])) pon(R, k, mio[k]);
    return R;
  }
  const editando = () => !!document.querySelector('dialog[open]') || (document.activeElement && document.activeElement.matches('#cartaEditor input, #cartaEditor textarea, #p-ajustes input'));
  /** Trae la carta si otra persona la ha cambiado. Con algo a medio escribir no se toca la pantalla: se junta al guardar. */
  let trayendo = false; // una lectura a la vez: si la red va lenta no se amontonan delante de la de los pedidos
  async function traeCarta() {
    if (trayendo || publicando || sucio || editando()) return;
    trayendo = true; let p; try { p = await fuente.cargarParche(); } finally { trayendo = false; } if (!p || !p.ver || p.ver === verActual || publicando || sucio || editando()) return;
    const C = MC.aplicaParche(F0, p); if (!MC.cartaValida(C)) return;
    guardada = C; borrador = copia(C); sincronizado = parcheDe(C); verActual = p.ver; apuntaVersion(p);
    pintaCarta(); pintaAjustes(); if (!$('#p-mesas').hidden) pintaQRs(); if (!$('#p-nota').hidden) pintaNota();
  }
  let publicando = 0, turno = Promise.resolve();
  /** Publica «guardada». Una detrás de otra: dos toques seguidos no se pisan. Si falla, el que llama deshace su cambio. */
  function publica(txt) {
    publicando++;
    const r = turno.then(() => publicaYa(txt)).finally(() => { publicando--; });
    turno = r.catch(() => {}); return r;
  }
  async function publicaYa(txt) {
    try {
     let parche, r;
     for (let k = 0; ; k++) {
      const mio = parcheDe(guardada); const suyo = await fuente.cargarParche();
      parche = mio;
      if (suyo && suyo.ver && suyo.ver !== verActual) {
        parche = fusiona(sincronizado, mio, parcheDe(MC.aplicaParche(F0, suyo)));
        const b = sucio ? fusiona(sincronizado, parcheDe(borrador), parche) : parche;
        guardada = MC.aplicaParche(F0, parche); borrador = MC.aplicaParche(F0, b); parche = parcheDe(guardada);
        sincronizado = parcheDe(MC.aplicaParche(F0, suyo)); verActual = suyo.ver; // si hay que reintentar, se parte de aquí
        setTimeout(() => { if (!editando()) { pintaCarta(); pintaAjustes(); } }, 0);
      }
      r = await fuente.publicarParche(parche, suyo && suyo.ver);
      if (!r || !r.conflicto) break;
      if (k >= 5) throw new Error('no guardado'); // sin permiso, o seis choques seguidos
      await new Promise((ok) => setTimeout(ok, 40 + Math.random() * 160));
     }
      if (r && r.ok === false) throw new Error('no guardado');
      sincronizado = copia(parcheDe(guardada));
      verActual = parche.ver || Date.now(); apuntaVersion(parche);
      if (modo === 'demo' && r && r.todos === false) toast(`${txt}, pero solo en este navegador: ${r.motivo || 'no llega al canal'}.`, true); else toast(`Guardado: ${txt}`);
      return true;
    } catch (_) { toast('No se ha podido guardar. Revisa la conexión y vuelve a intentarlo.', true); return false; }
  }
  function marcaSucio(si) {
    sucio = si; $('#barraGuardar').hidden = !si; $('#v-app').classList.toggle('con-guardar', si);
  }
  // con el cursor en un precio, la rueda del ratón lo cambiaba sin querer al bajar por la lista: se suelta el campo y la página baja
  document.addEventListener('wheel', (e) => { const a = document.activeElement; if (a && a.type === 'number' && a === e.target) a.blur(); }, { passive: true, capture: true });
  window.addEventListener('beforeunload', (e) => { if (sucio) { e.preventDefault(); e.returnValue = ''; } });

  /** «2,40», «2.40» y «2,40 €» son lo mismo. Con un campo de número, en una tablet que no esté en español la coma se perdía y quedaba 240. */
  const leePrecio = (t) => { const s = String(t).replace(/[\s€]/g, '').replace(',', '.'); return /^(\d+(\.\d*)?|\.\d+)$/.test(s) ? Number(s) : NaN; }, precioTxt = (v) => Number(v).toFixed(2).replace('.', ',');
  const precioVale = (v) => v >= 0.05 && v <= 500; // por debajo se redondea a 0 y la carta entera dejaba de valer
  function pintaCarta() {
    const c = $('#cartaEditor'); c.innerHTML = '';
    for (const s of borrador.secciones) {
      const sec = el('section', 'sec-ed'); sec.dataset.sec = s.id;
      const cab = el('div', 'sec-ed-cab'); cab.append(el('h2', '', s.nombre));
      const nb = el('button', 'btn btn-peq btn-2', '+ Producto nuevo'); nb.type = 'button'; nb.addEventListener('click', () => abreNuevo(s.id)); cab.append(nb);
      sec.append(cab);
      const filas = el('div', 'filas-ed');
      for (const p of s.platos) filas.append(filaPlato(p));
      sec.append(filas); c.append(sec);
    }
    $('#cartaSecs').replaceChildren(...borrador.secciones.map((s) => { const b = el('button', '', s.nombre); b.type = 'button'; b.dataset.sec = s.id; b.addEventListener('click', () => vaASeccion(s.id)); return b; }));
    filtraCarta(); marcaSeccion();
  }
  /** Los apartados de arriba: saltan a su sitio, y queda marcado el que se está viendo. */
  function vaASeccion(id) {
    if ($('#buscaCarta').value) { $('#buscaCarta').value = ''; filtraCarta(); }
    $(`.sec-ed[data-sec="${id}"]`).scrollIntoView({ block: 'start' }); saltado = Date.now(); marcaSeccion(id);
  }
  function marcaSeccion(id) {
    const z = $('#p-carta'), tope = z.getBoundingClientRect().top + 130, v = $$('.sec-ed', z).filter((s) => !s.hidden), s = id ? { dataset: { sec: id } } : v.filter((x) => x.getBoundingClientRect().top <= tope).pop() || v[0], c = $('#cartaSecs');
    for (const b of c.children) { const si = !!s && b.dataset.sec === s.dataset.sec; if (si === (b.getAttribute('aria-current') === 'true')) continue; if (si) { b.setAttribute('aria-current', 'true'); c.scrollLeft = b.offsetLeft - (c.clientWidth - b.offsetWidth) / 2; } else b.removeAttribute('aria-current'); }
  }
  let mirando = 0, saltado = 0; $('#p-carta').addEventListener('scroll', () => { if (!mirando) mirando = setTimeout(() => { mirando = 0; if (Date.now() - saltado > 400) marcaSeccion(); }, 120); }, { passive: true });
  function filaPlato(p) {
    const g = busca(guardada, p.id);
    const f = el('div', 'fila-ed'); f.dataset.id = p.id;
    f.classList.toggle('es-agotado', !!p.agotado); f.classList.toggle('es-oculto', !!p.oculto);
    f.classList.toggle('cambiado', !g || g.nombre !== p.nombre || Number(g.precio) !== Number(p.precio));
    const n = el('div', 'fe-nombre');
    const inN = el('textarea'), cj = el('div', 'fe-texto'); inN.rows = 1; inN.value = cj.dataset.v = p.nombre; inN.maxLength = 80; cj.append(inN); // ocupa las líneas que pida: en una sola, «Desayuno: bebida y tostada con…» parecían todos el mismo
    inN.setAttribute('aria-label', `Nombre de ${p.nombre}`);
    // al juntar los cambios de otra persona el borrador es otro, y con el cursor aquí la fila no se repinta: se escribe siempre en el de ahora
    const vivo = () => busca(borrador, p.id) || p;
    inN.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); }); // un nombre no lleva saltos de línea
    inN.addEventListener('input', () => { if (/[\r\n]/.test(inN.value)) inN.value = inN.value.replace(/\s*[\r\n]+\s*/g, ' '); cj.dataset.v = inN.value; if (inN.value.trim()) inN.removeAttribute('aria-invalid'); else inN.setAttribute('aria-invalid', 'true'); vivo().nombre = inN.value.trim() || p.nombre; marcaSucio(true); f.classList.add('cambiado'); });
    const ext = [(p.grupos || []).length ? 'con opciones' : '', p.desc || ''].filter(Boolean).join(' · ');
    n.append(cj); if (ext) n.append(el('small', '', ext));
    const PL = window.MCPlantillas; const als = (p.alergenos || []).filter((a) => PL && PL.NOMBRE_AL[a]);
    if (als.length) { const s = el('span', 'fe-alergs'); s.setAttribute('aria-label', `Alérgenos: ${als.map((a) => PL.NOMBRE_AL[a]).join(', ')}`); als.forEach((a) => { const i = el('img'); i.src = PL.icoAl(a); i.alt = ''; i.title = PL.NOMBRE_AL[a]; i.width = 18; i.height = 18; s.append(i); }); n.append(s); }
    const pr = el('div', 'fe-precio');
    const inP = el('input'); inP.type = 'text'; inP.inputMode = 'decimal'; inP.maxLength = 9; inP.autocomplete = 'off'; inP.value = precioTxt(p.precio); inP.setAttribute('aria-label', `Precio de ${p.nombre} en euros`);
    inP.addEventListener('input', () => { const v = leePrecio(inP.value); if (precioVale(v)) { vivo().precio = MC.redondea(v); marcaSucio(true); f.classList.add('cambiado'); inP.removeAttribute('aria-invalid'); } else { inP.setAttribute('aria-invalid', 'true'); marcaSucio(true); } });
    pr.append(inP, el('span', '', '€'));
    // se guarda al momento; si no se puede, el interruptor vuelve a como estaba (la pantalla no dice «agotado» si la carta no lo sabe)
    const cambiaYa = async (campo, v, cls, txt) => {
      const pon = (x) => { for (const C of [borrador, guardada]) { const q = busca(C, p.id); if (q) q[campo] = x; } p[campo] = x; f.classList.toggle(cls, x); };
      const antes = !!p[campo]; pon(v); const ok = await publica(txt); if (!ok) pon(antes); return ok;
    };
    const ag = interruptor('Agotado', !!p.agotado, true, (v) => cambiaYa('agotado', v, 'es-agotado', `${p.nombre} ${v ? 'agotado' : 'disponible otra vez'}`));
    const vi = interruptor('En la carta', !p.oculto, false, (v) => cambiaYa('oculto', !v, 'es-oculto', `${p.nombre} ${v ? 'vuelve a la carta' : 'quitado de la carta'}`));
    const ed = el('button', 'btn btn-peq btn-2 fe-editar', 'Editar'); ed.type = 'button'; ed.setAttribute('aria-label', `Editar ${p.nombre}`);
    ed.addEventListener('click', () => abreEditar(p.id));
    f.append(n, pr, ag, vi, ed);
    if (/^n-/.test(p.id)) {
      const q = el('button', 'btn btn-peq btn-peligro', 'Borrar'); q.type = 'button';
      q.addEventListener('click', async () => {
        if (!confirm(`¿Borrar «${p.nombre}» de la carta?`)) return; const donde = [borrador, guardada].map((C) => C.secciones.map((s) => s.platos)); q.disabled = true;
        for (const C of [borrador, guardada]) for (const s of C.secciones) s.platos = s.platos.filter((x) => x.id !== p.id);
        if (!(await publica(`«${p.nombre}» borrado`))) [borrador, guardada].forEach((C, i) => C.secciones.forEach((s, k) => { if (donde[i][k].some((x) => x.id === p.id) && !s.platos.some((x) => x.id === p.id)) s.platos.push(donde[i][k].find((x) => x.id === p.id)); })); pintaCarta();
      });
      f.append(q);
    }
    return f;
  }
  function interruptor(txt, on, rojo, fn) {
    const l = el('label', `interruptor${rojo ? ' rojo' : ''}`);
    const i = el('input'); i.type = 'checkbox'; i.checked = on; i.setAttribute('role', 'switch');
    i.addEventListener('change', async () => { i.disabled = true; try { if (await fn(i.checked) === false) i.checked = !i.checked; } finally { i.disabled = false; } });
    l.append(i, document.createTextNode(txt)); return l;
  }
  function filtraCarta() {
    const q = MC.norm($('#buscaCarta').value);
    $$('.sec-ed').forEach((s) => { let n = 0; $$('.fila-ed', s).forEach((f) => { const p = busca(borrador, f.dataset.id); const si = !q || MC.norm(`${p.nombre} ${p.desc || ''}`).includes(q); f.hidden = !si; if (si) n++; }); s.hidden = !n && !!q; });
  }
  $('#buscaCarta').addEventListener('input', filtraCarta);

  // ficha de edición de un producto: nombre, precio, descripción, alérgenos y estado; se publica al guardar
  let idEditar = null;
  function abreEditar(id) {
    const p = busca(borrador, id); if (!p) return; idEditar = id;
    const s = borrador.secciones.find((x) => x.platos.includes(p));
    $('#e-sec').textContent = s ? s.nombre : '';
    $('#e-nombre').value = p.nombre; $('#e-precio').value = precioTxt(p.precio); $('#e-desc').value = p.desc || '';
    $('#e-agotado').checked = !!p.agotado; $('#e-visible').checked = !p.oculto; $('#m-editar').textContent = '';
    const fo = $('#e-foto'); if (p.foto) { fo.src = `img/fotos/${encodeURIComponent(p.foto)}.webp`; fo.hidden = false; fo.onerror = () => { fo.hidden = true; }; } else fo.hidden = true;
    const op = $('#e-opciones'); const gs = p.grupos || [];
    op.hidden = !gs.length; op.textContent = gs.length ? `Opciones: ${gs.map((g) => g.nombre).join(', ')}. Para cambiarlas, pide a ImpactWere que lo ajuste en la ficha.` : '';
    const caja = $('#e-alerg'); caja.innerHTML = ''; const PL = window.MCPlantillas; const tiene = new Set(p.alergenos || []);
    for (const [aid, nom] of (PL ? PL.ALERGENOS : [])) {
      const l = el('label', 'al-ed'); const i = el('input'); i.type = 'checkbox'; i.value = aid; i.checked = tiene.has(aid); const marca = () => l.classList.toggle('si', i.checked); marca(); i.addEventListener('change', marca);
      const im = el('img'); im.src = PL.icoAl(aid); im.alt = ''; im.width = 30; im.height = 30;
      l.append(i, im, el('span', '', nom)); caja.append(l);
    }
    $('#dlgEditar').showModal(); $('#e-nombre').focus();
  }
  $('#b-editarOk').addEventListener('click', async (e) => {
    e.preventDefault();
    const nombre = $('#e-nombre').value.trim(), precio = leePrecio($('#e-precio').value), desc = $('#e-desc').value.trim();
    if (!nombre) { $('#m-editar').textContent = 'Escribe el nombre.'; return; }
    if (!precioVale(precio)) { $('#m-editar').textContent = 'El precio tiene que estar entre 0,05 y 500 €.'; return; }
    { const g = busca(guardada, idEditar); if (g && saltoPrecio(Number(g.precio), precio) && !preguntaPrecios([[nombre, g.precio, precio]])) return; }
    const cambios = { nombre, precio: MC.redondea(precio), desc, alergenos: $$('#e-alerg input:checked').map((i) => i.value), agotado: $('#e-agotado').checked, oculto: !$('#e-visible').checked };
    const antes = [borrador, guardada].map((C) => { const p = busca(C, idEditar); return p && copia(p); });
    [borrador, guardada].forEach((C) => { const p = busca(C, idEditar); if (p) Object.assign(p, copia(cambios)); });
    $('#b-editarOk').disabled = true;
    const ok = await publica(`${nombre} actualizado`);
    $('#b-editarOk').disabled = false;
    if (!ok) { [borrador, guardada].forEach((C, i) => { const p = busca(C, idEditar); if (p && antes[i]) { for (const k of Object.keys(cambios)) if (!(k in antes[i])) delete p[k]; Object.assign(p, antes[i]); } }); $('#m-editar').textContent = 'No se ha guardado. Revisa la conexión y prueba otra vez.'; }
    if (ok) { $('#dlgEditar').close('ok'); pintaCarta(); const f = $(`.fila-ed[data-id="${idEditar}"]`); if (f) { f.classList.remove('cambiado'); f.classList.add('recien'); f.scrollIntoView({ block: 'center' }); } }
  });

  // producto nuevo
  function abreNuevo(sid) {
    $('#n-sec').replaceChildren(...borrador.secciones.map((s) => { const o = el('option', '', s.nombre); o.value = s.id; return o; })); $('#n-sec').value = sid;
    $('#n-nombre').value = ''; $('#n-precio').value = ''; $('#n-desc').value = ''; $('#m-nuevo').textContent = '';
    $('#dlgNuevo').showModal(); $('#n-nombre').focus();
  }
  $('#b-nuevoOk').addEventListener('click', async (e) => { // se publica al añadirlo, como al editar
    e.preventDefault(); const b = $('#b-nuevoOk'), nombre = $('#n-nombre').value.trim(), precio = leePrecio($('#n-precio').value), desc = $('#n-desc').value.trim(), sid = $('#n-sec').value;
    if (!nombre) { $('#m-nuevo').textContent = 'Escribe el nombre.'; return; }
    if (!precioVale(precio)) { $('#m-nuevo').textContent = 'El precio tiene que estar entre 0,05 y 500 €.'; return; }
    const id = `n-${MC.norm(nombre).replace(/ /g, '-').slice(0, 30)}-${Date.now().toString(36).slice(-4)}`.replace(/-+/g, '-');
    const x = { id, nombre, precio: MC.redondea(precio), desc, etiquetas: [], agotado: false, oculto: false, claves: [] };
    for (const C of [borrador, guardada]) C.secciones.find((s) => s.id === sid).platos.push(copia(x));
    b.disabled = true; const ok = await publica(`«${nombre}» ya está en la carta`); b.disabled = false;
    if (!ok) { for (const C of [borrador, guardada]) for (const s of C.secciones) s.platos = s.platos.filter((y) => y.id !== id); $('#m-nuevo').textContent = 'No se ha guardado. Revisa la conexión y prueba otra vez.'; return; }
    $('#dlgNuevo').close('ok'); pintaCarta(); const f = $(`.fila-ed[data-id="${id}"]`); if (f) { f.hidden = false; f.classList.add('recien'); f.scrollIntoView({ block: 'center' }); }
  });

  // ================================================================ ajustes
  function pintaAjustes() {
    const c = $('#horarioEditor'); c.innerHTML = '';
    borrador.horario.forEach((h, d) => {
      const fila = el('div', 'dia-ed'); fila.dataset.dia = d;
      fila.append(el('b', '', h.dia));
      const ce = el('label', 'check'); const ci = el('input'); ci.type = 'checkbox'; ci.checked = !h.tramos.length; ce.append(ci, document.createTextNode('Cerrado'));
      const tr = el('div', 'tramos');
      for (let k = 0; k < 2; k++) {
        const t = h.tramos[k] || ['', ''];
        const w = el('div', 'tramo');
        const a = el('input'); a.type = 'time'; a.value = t[0]; a.setAttribute('aria-label', `${h.dia}, tramo ${k + 1}, abre`);
        const z = el('input'); z.type = 'time'; z.value = t[1]; z.setAttribute('aria-label', `${h.dia}, tramo ${k + 1}, cierra`);
        w.append(a, el('span', '', 'a'), z); tr.append(w);
      }
      fila.classList.toggle('cerrado', ci.checked);
      fila.append(ce, tr); c.append(fila);
      fila.addEventListener('change', () => { fila.classList.toggle('cerrado', ci.checked); leeHorario(); });
    });
    $('#ajMesas').value = borrador.mesas; $('#ajDesayunos').value = borrador.desayunosHasta;
    $('#ajEfectivo').checked = !!borrador.pagos.efectivo; $('#ajMovil').checked = !!borrador.pagos.movil;
  }
  function leeHorario() {
    borrador.horario = $$('.dia-ed').map((f, d) => {
      const cerrado = $('input[type=checkbox]', f).checked;
      const t = $$('input[type=time]', f).map((i) => i.value);
      const tramos = cerrado ? [] : [[t[0], t[1]], [t[2], t[3]]].filter(([a, z]) => /^\d{2}:\d{2}$/.test(a) && /^\d{2}:\d{2}$/.test(z));
      return { dia: borrador.horario[d].dia, tramos };
    });
    marcaSucio(true);
  }
  $('#ajMesas').addEventListener('input', () => { const n = Math.floor(Number($('#ajMesas').value)); if (n >= 1 && n <= 80) { borrador.mesas = n; marcaSucio(true); } });
  $('#ajDesayunos').addEventListener('input', () => { const v = $('#ajDesayunos').value; if (/^\d{2}:\d{2}$/.test(v)) { borrador.desayunosHasta = v; for (const s of borrador.secciones) if (s.soloHasta) s.soloHasta = v; marcaSucio(true); } });
  for (const k of ['Efectivo', 'Movil']) $(`#aj${k}`).addEventListener('change', () => { borrador.pagos[k.toLowerCase()] = $(`#aj${k}`).checked; marcaSucio(true); });

  // ================================================================ guardar / descartar
  /** Lo que un despiste deja mal y antes se guardaba sin decir nada. Devuelve el aviso, o '' si está todo bien. */
  function despiste() {
    const malo = $('#cartaEditor [aria-invalid="true"]');
    if (malo) { const f = malo.closest('.fila-ed'); $('[data-pestana="carta"]').click(); f.hidden = false; malo.focus(); f.scrollIntoView({ block: 'center' }); const g = busca(guardada, f.dataset.id) || busca(borrador, f.dataset.id); return malo.closest('.fe-precio') ? `Revisa el precio de «${g.nombre}»: entre 0,05 y 500 €.` : `Falta el nombre de «${g.nombre}».`; }
    if ($('#ajMesas').value === '' || Math.floor(Number($('#ajMesas').value)) !== borrador.mesas) return 'El número de mesas tiene que estar entre 1 y 80.';
    for (const f of $$('.dia-ed')) {
      if ($('input[type=checkbox]', f).checked) continue;
      const dia = borrador.horario[f.dataset.dia].dia.toLowerCase(), t = $$('input[type=time]', f).map((i) => i.value); const tr = [[t[0], t[1]], [t[2], t[3]]];
      if (tr.some(([a, z]) => !!a !== !!z)) return `Horario del ${dia}: falta una hora de abrir o de cerrar.`;
      const v = tr.filter(([a]) => a).map(([a, z]) => { const x = MC.aMin(a); let y = MC.aMin(z); if (y <= x) y += 1440; return [x, y, a === z && a !== '00:00']; });
      if (!v.length) return `Horario del ${dia}: pon las horas o marca «Cerrado».`;
      if (v.some((x) => x[2])) return `Horario del ${dia}: abre y cierra a la misma hora.`;
      if (v.length === 2 && v[1][0] < v[0][1]) return `Horario del ${dia}: el segundo turno empieza antes de que acabe el primero.`;
    }
    return '';
  }
  // un cero de más o de menos: si el precio cambia muchísimo, se pregunta antes de publicar
  const saltoPrecio = (de, a) => de > 0 && (a >= de * 2.5 || a <= de * 0.4);
  const preguntaPrecios = (v) => !v.length || confirm(`Cambio de precio muy grande. ¿Está bien?\n\n${v.slice(0, 8).map(([n, de, a]) => `${n}: de ${MC.euros(de)} a ${MC.euros(a)}`).join('\n')}${v.length > 8 ? `\n…y ${v.length - 8} más` : ''}`);
  $('#b-guardar').addEventListener('click', async () => {
    if (!borrador.pagos.efectivo && !borrador.pagos.movil) { toast('Deja al menos una forma de pago activada.', true); return; }
    if (!MC.cartaValida(borrador)) { toast('Hay algún dato que no vale (precio vacío o a cero). Revísalo.', true); return; }
    const fallo = despiste(); if (fallo) { toast(fallo, true); return; }
    const saltos = MC.platos(borrador).map((x) => { const g = busca(guardada, x.id); return g && saltoPrecio(Number(g.precio), Number(x.precio)) ? [x.nombre, g.precio, x.precio] : null; }).filter(Boolean);
    if (!preguntaPrecios(saltos)) return;
    if (borrador.horario.every((h) => !h.tramos.length) && guardada.horario.some((h) => h.tramos.length) && !confirm('Has marcado los siete días como cerrado: nadie podrá pedir. ¿Es lo que quieres?')) return;
    const antes = guardada; guardada = copia(borrador);
    const b = $('#b-guardar'); b.disabled = true; b.textContent = 'Guardando…';
    const ok = await publica('cambios de la carta y los ajustes');
    b.disabled = false; b.textContent = 'Guardar cambios';
    if (!ok) { guardada = antes; return; }
    marcaSucio(false); pintaCarta(); if (!$('#p-mesas').hidden) pintaQRs();
  });
  $('#b-descartar').addEventListener('click', () => { borrador = copia(guardada); marcaSucio(false); pintaCarta(); pintaAjustes(); toast('Cambios descartados'); });

  // ================================================================ QR de las mesas
  function svgQR(texto) { const q = window.qrcode(0, 'M'); q.addData(texto); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
  // En la versión real cada QR lleva la clave de su mesa. Se piden cada vez: un QR con una clave vieja no serviría. Devuelve si han salido todos.
  async function pintaQRs() {
    const c = $('#qrs');
    if (!window.qrcode) { c.textContent = 'No se ha podido cargar el generador de QR.'; return false; }
    let claves = null;
    if (fuente && fuente.claves) {
      try { claves = await fuente.claves(); } catch (_) { claves = {}; }
      if (!claves.barra || [...Array(guardada.mesas).keys()].some((i) => !claves[i + 1])) { c.textContent = 'No se han podido leer las claves de las mesas. Revisa la conexión y vuelve a abrir esta pestaña.'; return false; }
    }
    c.innerHTML = '';
    const logo = $('[data-logo]') ? $('[data-logo]').innerHTML : '';
    const mesas = [...Array(guardada.mesas).keys()].map((i) => i + 1).concat(['barra']);
    for (const m of mesas) {
      const url = `${WEB}?mesa=${m}${claves ? `#k=${claves[m]}` : ''}`;
      const t = el('div', 'qr-tarjeta');
      const lg = el('div', 'logo'); lg.innerHTML = logo; // mismo SVG del propio sitio
      const q = el('div', 'qr-cod'); q.innerHTML = svgQR(url); // SVG generado aquí a partir de la URL
      const s = q.querySelector('svg'); if (s) { s.setAttribute('role', 'img'); s.setAttribute('aria-label', `Código QR de la ${m === 'barra' ? 'barra' : `mesa ${m}`}`); }
      t.append(lg, q, el('p', 'qr-mesa', m === 'barra' ? 'Barra' : `Mesa ${m}`), el('p', 'qr-txt', 'Escanea para ver la carta y pedir desde aquí'));
      if (!claves) t.append(el('p', 'qr-url', url)); // la clave no se escribe debajo
      c.append(t);
    }
    return true;
  }

  // ================================================================ este aparato: tamaño e impresora (no se comparte con los demás)
  const T = window.MCTicket, APARATO = 'mc-panel-aparato';
  let elegida = ''; // la vía que eligió una persona: si un día no está (el panel se abrió a medias, sin la app), se usa otra, pero no se guarda encima
  const aparato = (() => { let g = {}; try { g = JSON.parse(localStorage.getItem(APARATO)) || {}; } catch (_) { /* sin guardar o roto: lo normal */ } const vias = T.vias(); if (typeof g.via === 'string') elegida = g.via; return { tam: ['1', '1.2', '1.4'].includes(g.tam) ? g.tam : 'auto', via: vias.includes(g.via) ? g.via : vias[0], ancho: g.ancho === 58 ? 58 : 80, auto: g.auto === true, desde: Number(g.desde) || Date.now(), tildes: g.tildes !== false, sonido: g.sonido === true, ip: /^[\d.]{7,15}$/.test(g.ip) ? g.ip : '' }; })();
  const guardaAparato = () => { try { localStorage.setItem(APARATO, JSON.stringify({ ...aparato, via: elegida || aparato.via })); } catch (_) { toast('Este navegador no deja guardar los ajustes del aparato.', true); } };
  if (aparato.auto) guardaAparato(); // que «desde» quede escrito: sin él, lo que entra mientras se recarga no se imprimiría
  // Una pantalla táctil grande (los terminales de caja de 15") se usa de pie y a un brazo: con el tamaño normal, la letra queda pequeña.
  const tactilGrande = matchMedia('(pointer: coarse) and (min-width: 1600px)');
  const ponTam = () => document.documentElement.style.setProperty('--z', aparato.tam === 'auto' ? (tactilGrande.matches ? 1.25 : 1) : aparato.tam);
  tactilGrande.addEventListener('change', ponTam); ponTam();
  const directa = () => ['bluetooth', 'serie', 'red', 'usb'].includes(aparato.via);
  const VIAS = {
    red: ['Por cable de red', ''], // estas dos son de la app: las busca ella
    usb: ['Por cable USB', ''],
    rawbt: ['App RawBT (Bluetooth, wifi o USB)', 'Instala la app gratuita «RawBT» de Google Play, empareja la impresora en ella y listo: al pulsar «Imprimir», el ticket sale por RawBT.'],
    bluetooth: ['Bluetooth directo, sin instalar nada', 'Solo para impresoras Bluetooth de bajo consumo (BLE). Al recargar el panel hay que volver a conectarla.'],
    serie: ['Impresora emparejada con este ordenador', 'Empareja antes la impresora en el Bluetooth del ordenador, o conéctala por USB si se instala como puerto COM.'],
    sistema: ['La ventana de imprimir de siempre', 'Vale para cualquier impresora instalada en este aparato. Pide confirmar cada ticket.'],
  };
  // Tickets que ya han salido en este aparato (12 horas): al recargar o volver a abrir no se repite ninguno. El navegador tarda unos segundos en
  // guardarlo en disco: si se apaga de golpe se pierde lo último. Por eso la app lleva su propia lista (Salidos.java) y manda la suya.
  const SALIERON = 'mc-panel-tickets';
  const salieron = () => { try { const v = JSON.parse(localStorage.getItem(SALIERON)); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; } };
  const apuntaTicket = (id) => { const v = salieron(), corte = Date.now() - 12 * 3600e3; v[id] = Date.now(); for (const k of Object.keys(v)) if (!(v[k] > corte)) delete v[k]; try { localStorage.setItem(SALIERON, JSON.stringify(v)); } catch (_) { /* sin sitio: como mucho se repite uno */ } };
  async function imprimePedido(p) { // a mano, desde la comanda
    if (saliendo.has(p.id)) { toast('Ese ticket ya está saliendo'); return; }
    if (!T.elegida(aparato.via, aparato)) { // primer ticket: se conecta aquí mismo (y al conectar ya sale la cola). Si no hay impresora, se enseña el tique y el motivo
      const enCola = pendientes.has(p.id), no = await conectaImpresora(true); if (no) { abreComanda(p, no); return; } if (enCola || !T.conectada(aparato.via)) return;
    }
    const enCola = pendientes.delete(p.id); saliendo.add(p.id); // sale una vez: o por la cola o por aquí
    try { avisaPapel(await T.imprimir(ticketDe(p), aparato, { clave: p.id, repite: true })); p.impreso = true; apuntaTicket(p.id); pintaLuego(); anuncia(`Ticket de la ${mesaTxt(p.mesa).toLowerCase()} enviado a la impresora`); } catch (e) {
      toast(`No se ha impreso el pedido #${p.codigo}. ${motivoImpresora(e)}`, true); pintaAparato();
      if (enCola && !(e && e.enviado)) { porque = motivoImpresora(e); pendientes.set(p.id, p); if (!imprimiendo) { clearTimeout(reintento); reintento = setTimeout(vacia, 10000); } }
    }
    saliendo.delete(p.id); pintaPendientes();
  }
  const ticketDe = (p) => T.lineas(p, { direccion: F0.direccion, demo: modo !== 'supabase' });
  let papelDicho = 0; const avisaPapel = (r) => { if (r && r.poco && Date.now() - papelDicho > 30 * 60e3) { papelDicho = Date.now(); toast('Queda poco papel en la impresora.', true); } };
  // Los automáticos van a una cola. Si la impresora está apagada o sin papel, esperan y salen solos cuando vuelve. Si se corta a mitad, no se
  // repite solo (saldría dos veces): se avisa para que alguien mire el papel.
  const pendientes = new Map(), saliendo = new Set(); let imprimiendo = false, reintento = 0, porque = '';
  function encola(p) { if (!pendientes.has(p.id) && !saliendo.has(p.id)) { pendientes.set(p.id, p); vacia(); } }
  async function vacia() {
    if (imprimiendo) return; imprimiendo = true; clearTimeout(reintento);
    while (pendientes.size && directa()) { // los que entran mientras tanto salen detrás, sin esperar
      const p = pendientes.values().next().value; let dudoso = false; if (p.estado === 'cancelado' || !pedidos.has(p.id)) { pendientes.delete(p.id); continue; }
      saliendo.add(p.id);
      try { avisaPapel(await T.imprimir(ticketDe(p), aparato, { clave: p.id })); p.impreso = true; } catch (e) {
        if (e && e.enviado) dudoso = true; else { porque = motivoImpresora(e); saliendo.delete(p.id); break; } // sin salir nada: se queda en la cola, y los de detrás también
      }
      saliendo.delete(p.id); pendientes.delete(p.id); apuntaTicket(p.id);
      if (dudoso) { const t = `Mira el ticket del pedido #${p.codigo} (${mesaTxt(p.mesa).toLowerCase()}): puede haber salido a medias. Si falta, pulsa «Ticket» en su comanda.`; toast(t, true); anuncia(t); if (window.MCApp) window.MCApp.avisa('Mira la impresora', t, aparato.sonido); }
    }
    imprimiendo = false; pintaPendientes(); pintaLuego(); pintaAparato();
    if (pendientes.size) reintento = setTimeout(vacia, 10000);
  }
  let dichos = 0;
  function pintaPendientes() {
    const k = pendientes.size, a = $('#ticketAviso'); a.hidden = !k || !porque; if (!k) { dichos = 0; porque = ''; return; } if (!porque) return;
    a.firstElementChild.textContent = `${k === 1 ? '1 ticket sin imprimir' : `${k} tickets sin imprimir`}. ${porque} Se vuelve a intentar solo.`;
    if (k > dichos && window.MCApp) window.MCApp.avisa(k === 1 ? '1 ticket sin imprimir' : `${k} tickets sin imprimir`, porque, aparato.sonido); dichos = k;
  }
  $('#ticketYa').addEventListener('click', vacia);
  const motivoImpresora = (e) => (/^(Conecta|La impresora|Ese aparato|La app|No se ha encontrado)/.test(e && e.message) ? e.message : 'Mira que la impresora esté encendida, cerca y con papel.');
  function pintaAparato() {
    const s = $('#apVia'); if (!s.options.length) for (const v of T.vias()) { const o = el('option', '', VIAS[v][0]); o.value = v; s.append(o); }
    s.value = aparato.via; $('#apTam').value = aparato.tam; $('#apAncho').value = aparato.ancho; $('#apAuto').checked = aparato.auto; $('#apSinTildes').checked = !aparato.tildes; $('#apSonido').checked = aparato.sonido;
    const d = directa(), si = d && T.conectada(aparato.via), app = !!window.MCApp, hay = T.elegida(aparato.via, aparato), b = $('#apConecta'); if (si) sinHallar = '';
    $('#apAutoL').hidden = !d; $('#apTildesL').hidden = aparato.via === 'sistema'; $('#apIpL').hidden = aparato.via !== 'red'; if (document.activeElement !== $('#apIp')) $('#apIp').value = aparato.ip;
    b.hidden = !app && !d; b.disabled = buscando; b.textContent = buscando ? 'Buscando…' : app ? (si ? 'Buscar otra' : 'Buscar impresora') : si ? 'Cambiar de impresora' : 'Conectar la impresora'; $('#apPrueba').hidden = app && d && !hay;
    b.classList.toggle('btn-2', si); $('#apPrueba').classList.toggle('btn-2', !si || !d); // el botón lleno es el siguiente paso: primero buscarla y, ya conectada, probarla
    const otra = !hay || !halladas.some(esta), k = halladas.length, dice = buscando ? 'Buscando en la red del local y por USB…' : !d ? '' : si ? 'Impresora conectada.' : sinHallar ? sinHallar : k && otra ? (k > 1 ? `Hay ${k} impresoras: elige la de la barra.` : `La de siempre${aparato.via === 'red' ? ` (${aparato.ip})` : ''} no contesta, pero hay esta otra:`) : !app ? 'Impresora sin conectar.' : hay ? T.fallo() || 'La impresora no contesta.' : 'Todavía no hay impresora.';
    const e = $('#apEstado'); if (e.textContent !== dice) e.textContent = dice; e.hidden = !dice; e.dataset.ok = buscando ? '' : si ? 'si' : 'no'; if (sinHallar) $('#apMas').open = true;
    $('#apAyuda').textContent = !app || !d ? VIAS[aparato.via][1] : hay ? dondeEsta({ via: aparato.via, ip: aparato.ip }).join(' · ') : 'Enciéndela y conéctala al router con su cable de red, o a este aparato por USB. Después, pulsa «Buscar impresora».'; $('#apAyuda').hidden = !$('#apAyuda').textContent || buscando || (app && d && !!k && otra);
    pintaHalladas(); $('#b-impresora').hidden = $('#impresoraAviso').hidden = !(d && aparato.auto && !si) || !$('#ticketAviso').hidden;
    const v = navigator.userAgent.match(/(Android [\d.]+|Windows NT [\d.]+|Mac OS X [\d_]+|iPhone OS [\d_]+)/), n = navigator.userAgent.match(/(Edg|Chrome|Firefox|Version)\/(\d+)/);
    $('#apDatos').textContent = `Pantalla de ${innerWidth} × ${innerHeight} (densidad ${devicePixelRatio}), ${matchMedia('(pointer: coarse)').matches ? 'táctil' : 'con ratón'}. ${v ? v[1].replace(/_/g, '.') : 'Sistema desconocido'}, ${n ? `${n[1]} ${n[2]}` : 'navegador desconocido'}${/; wv\)/.test(navigator.userAgent) ? ' dentro de otra app' : ''}. Puede imprimir por: ${T.vias().join(', ')}.`;
  }
  /** Por qué no se llega a la impresora, si se puede saber. La red de este aparato la dice la app («192.168.0.34/24»; las primeras versiones no la decían). */
  let sinHallar = '';
  async function pista(ip) {
    if (ip === '192.168.1.123') return 'Esa dirección la pone la impresora cuando no está conectada al router: mira su cable de red.'; // guía de Epos Now de la POS80GX
    let v; try { v = (await window.MCApp.pide('datos')).redes; } catch (_) { /* sin pista */ } if (!Array.isArray(v)) return '';
    if (!v.length) return 'Este aparato no está conectado a la red del local: mira su wifi o su cable.';
    const num = (x) => x.split('.').reduce((a, b) => a * 256 + Number(b), 0), mias = v.map((x) => x.split('/')).map(([yo, n]) => ({ yo, t: 2 ** (32 - n) })), cual = [...new Set(mias.map((r) => r.yo.replace(/\d+$/, 'x')))].join(' y ');
    if (!ip) return `Se ha buscado en la red de este aparato (${cual}). Para saber la dirección de la impresora: apágala, mantén pulsado el botón «Feed» y enciéndela; la imprime en una hoja. Si pone 192.168.1.123, no está conectada al router.`;
    return mias.some((r) => Math.floor(num(r.yo) / r.t) === Math.floor(num(ip) / r.t)) ? '' : `Esa dirección no es de la red de este aparato (${cual}): los dos tienen que estar en el mismo router.`;
  }
  // La app busca a la vez en la red del local y por USB: nadie tiene que saber cómo está conectada la impresora
  let buscando = false, halladas = [];
  const esta = (x) => x.via === aparato.via && (x.via !== 'red' || x.ip === aparato.ip), dondeEsta = (x) => (x.via === 'usb' ? ['Por cable USB', x.nombre] : ['Por cable de red', x.ip]).filter(Boolean);
  function pintaHalladas() { // solo si hay algo que elegir
    const z = $('#apHalladas'); z.hidden = buscando || !halladas.length || (halladas.length === 1 && esta(halladas[0]));
    z.replaceChildren(...halladas.map((x) => {
      const li = el('li'), t = el('span', 'ap-cual'), [como, cual] = dondeEsta(x); t.append(el('b', '', como)); if (cual) t.append(el('small', '', cual)); li.append(icono(x.via), t);
      if (esta(x)) li.append(el('span', 'ap-uso', 'En uso')); else { const b = el('button', 'btn btn-peq btn-2', 'Usar esta'); b.type = 'button'; b.setAttribute('aria-label', `Usar la impresora ${[como, cual].filter(Boolean).join(' ').toLowerCase()}`); b.addEventListener('click', () => usa(x)); li.append(b); }
      return li;
    }));
  }
  const eligeEsta = (x) => { aparato.via = elegida = x.via; if (x.ip) aparato.ip = x.ip; guardaAparato(); };
  /** Se queda con esa impresora y mira si contesta. */
  async function usa(x) {
    eligeEsta(x); sinHallar = ''; try { await T.conectar(x.via, aparato); toast(halladas.length > 1 ? 'Impresora conectada. Imprime una prueba para ver si es la de la barra.' : 'Impresora conectada'); vacia(); }
    catch (e) { sinHallar = x.via === 'red' ? await pista(x.ip) : ''; toast(sinHallar || motivoImpresora(e), true); } pintaAparato();
  }
  /** Si solo hay una, es esa. Si hay varias, o la de siempre no está y hay otra, elige una persona: el ticket no puede salir por la que no es. */
  let unaBusqueda = null; const buscaImpresora = () => unaBusqueda || (unaBusqueda = busca1().finally(() => { unaBusqueda = null; })); // dos «Ticket» seguidos esperan a la misma
  async function busca1() {
    const iba = T.conectada(aparato.via); buscando = true; sinHallar = ''; halladas = []; pintaAparato();
    try {
      const v = await T.busca(), a = [...v.usb.slice(0, 1).map((nombre) => ({ via: 'usb', nombre })), ...v.red.map((ip) => ({ via: 'red', ip }))];
      if (aparato.ip && !v.red.includes(aparato.ip) && (!a.length || (iba && aparato.via === 'red')) && await T.conectar('red', aparato).then(() => true, () => false)) a.push({ via: 'red', ip: aparato.ip }); // la dirección que ya tiene vale aunque la búsqueda no la vea
      halladas = a;
    } finally { buscando = false; }
    if (!halladas.length) { sinHallar = await pista(''); throw new Error('No se ha encontrado ninguna impresora. Mira que esté encendida y con su cable puesto: al mismo router que este aparato, o a este aparato por USB.'); }
    const hay = T.elegida(aparato.via, aparato) && directa(); if (hay && halladas.some(esta)) return true;
    if (halladas.length === 1 && !hay) { eligeEsta(halladas[0]); return true; }
    pintaAparato(); if ($('#p-ajustes').hidden) $('[data-pestana=ajustes]').click(); toast(halladas.length > 1 ? 'Hay varias impresoras: elige la de la barra e imprime una prueba.' : 'La impresora de siempre no contesta, pero se ha encontrado otra. Si es la de la barra, pulsa «Usar esta».', true); return false;
  }
  const ponIp = (ip) => { halladas = []; return usa({ via: 'red', ip }); };
  $('#apIp').addEventListener('change', (e) => { const v = e.target.value.trim().replace(/,/g, '.'); if (!v) { aparato.ip = ''; guardaAparato(); pintaAparato(); } else if (/^(10|172|192)(\.\d{1,3}){3}$/.test(v)) ponIp(v); else toast('Esa dirección no es de la red del local. Suele empezar por 192.168.', true); });
  /** Conecta la impresora. Con «callado» devuelve el motivo si no se puede, en vez de avisar. */
  async function conectaImpresora(callado) {
    let no = ''; try { if (window.MCApp && !(await buscaImpresora())) return ''; await T.conectar(aparato.via, aparato); toast(halladas.length > 1 ? `Impresora conectada. Se han encontrado ${halladas.length}: abajo puedes cambiar.` : 'Impresora conectada'); if (pendientes.size) vacia(); }
    catch (e) { if (!e || !['NotFoundError', 'AbortError'].includes(e.name)) { no = motivoImpresora(e); if (callado !== true) toast(`No se ha podido conectar. ${no}`, true); } }
    pintaAparato(); return no;
  }
  $('#apTam').addEventListener('change', (e) => { aparato.tam = e.target.value; guardaAparato(); ponTam(); });
  $('#apVia').addEventListener('change', (e) => {
    aparato.via = elegida = e.target.value; halladas = []; sinHallar = ''; guardaAparato(); pintaAparato(); if (!pendientes.size) return;
    if (directa()) { vacia(); return; } // salen por la nueva
    toast(`${pendientes.size === 1 ? 'Queda 1 ticket' : `Quedan ${pendientes.size} tickets`} sin imprimir: pulsa «Ticket» en su comanda.`, true); pendientes.clear(); pintaPendientes(); // por esta vía hay que darle a cada uno
  });
  $('#apAncho').addEventListener('change', (e) => { aparato.ancho = Number(e.target.value); guardaAparato(); });
  $('#apAuto').addEventListener('change', (e) => { aparato.auto = e.target.checked; aparato.desde = Date.now(); if (!aparato.auto) { pendientes.clear(); pintaPendientes(); } guardaAparato(); pintaAparato(); }); // «desde»: los de antes de activarlo no se imprimen solos
  $('#apSinTildes').addEventListener('change', (e) => { aparato.tildes = !e.target.checked; guardaAparato(); });
  $('#apConecta').addEventListener('click', conectaImpresora); $('#b-impresora').addEventListener('click', conectaImpresora);
  $('#apSonido').addEventListener('change', (e) => { aparato.sonido = e.target.checked; guardaAparato(); despiertaAudio(); suena('pedido'); });
  if (window.MCApp) $('#apMas').firstElementChild.after($('#apViaL')); // lo encuentra el buscador: a mano, solo si algo falla
  // Cómo se coloca la pantalla lo guarda la app (desde la 1.4): en un navegador lo decide el aparato
  if (window.MCApp) window.MCApp.pide('datos').then((v) => { if (v && v.giro) { $('#apGiro').value = v.giro; $('#apGiroL').hidden = false; } }).catch(() => {});
  $('#apGiro').addEventListener('change', (e) => { window.MCApp.pide('giro', { modo: e.target.value }).catch(() => {}); });
  $('#apPrueba').addEventListener('click', async () => { try { const r = await T.imprimir(T.prueba(), aparato); if (directa()) toast(r && r.impreso === false ? 'Prueba enviada, pero la impresora no confirma. Mira si ha salido el papel.' : 'Prueba enviada a la impresora'); } catch (e) { toast(`No se ha impreso. ${motivoImpresora(e)}`, true); } pintaAparato(); });
  $('#apPantalla').hidden = !document.documentElement.requestFullscreen;
  $('#apPantalla').addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => toast('Este aparato no deja poner la pantalla completa.', true)); });
  T.alCambiar(pintaAparato); T.recuerda(aparato.via, aparato).catch(() => {}).finally(pintaAparato);

  // ================================================================ tomar nota (para quien no pide con su móvil)
  const USUALES = 'mc-panel-usuales';
  // De salida, lo típico de una cafetería; en cuanto se usa, manda lo que más se apunta en este aparato.
  const DE_SALIDA = [['cafe', { 'tipo-cafe': ['con-leche'] }], ['cafe', { 'tipo-cafe': ['solo'] }], ['cafe', { 'tipo-cafe': ['cortado'] }], ['te'], ['colacao'], ['agua'], ['coca-fanta'], ['copa-mahou'], ['tostada-tomate'], ['croissant-dulce'], ['tarta-dia']];
  let apunte = { mesa: '', lineas: [], id: null, codigo: null }, secNota = 'usuales', enviando = false, alaVista = false;
  const usos = () => { try { const v = JSON.parse(localStorage.getItem(USUALES)); return Array.isArray(v) ? v.filter((x) => x && typeof x.id === 'string' && Number(x.n) > 0).slice(0, 40) : []; } catch (_) { return []; } };
  const mismo = (a, b) => a.id === b.id && igual(a.sel || {}, b.sel || {});
  function apuntaUso(ls) { const v = usos(); for (const l of ls) { const x = v.find((y) => mismo(y, l)); if (x) x.n += l.cant; else v.push({ id: l.id, sel: l.sel, n: l.cant }); } v.sort((a, b) => b.n - a.n); try { localStorage.setItem(USUALES, JSON.stringify(v.slice(0, 40))); } catch (_) { /* sin sitio: se quedan los de salida */ } }
  const opcionesDe = (p) => (p.grupos || []).map((g) => [g, MC.grupo(guardada, g)]).filter((x) => x[1]);
  function usuales() {
    const v = []; for (const x of [...usos(), ...DE_SALIDA.map(([id, sel]) => ({ id, sel: sel || {} }))]) { if (v.length >= 12) break; const p = MC.plato(guardada, x.id); if (p && !p.oculto && !v.some((y) => mismo(y, x))) v.push({ p, id: x.id, sel: x.sel || {} }); }
    return v;
  }
  // Si se perdió la respuesta, el id se conserva aunque se cambie el pedido: si aquel sí llegó, el servidor lo dice en vez de apuntar dos.
  const otroApunte = () => { if (!apunte.duda) apunte.id = null; };
  function cambiaApunte() { otroApunte(); $('#notaAviso').textContent = ''; pintaNota(); } // otro contenido, otro pedido
  function suma(id, sel, nota) {
    const l = apunte.lineas.find((x) => mismo(x, { id, sel }) && x.nota === (nota || '')); if (l && l.cant >= 20) { toast('Como mucho 20 de cada producto por pedido.', true); return; }
    if (l) l.cant++; else apunte.lineas.push({ id, sel, nota: nota || '', cant: 1 }); cambiaApunte();
  }
  const vale = (id, sel) => MC.validaLinea(guardada, { id, sel, cant: 1 });
  function botonPlato(p, sel) {
    const r = sel && vale(p.id, sel), directo = r ? r.ok : !opcionesDe(p).length, no = p.agotado ? 'Agotado' : MC.fueraDeHora(p) ? 'Fuera de hora' : '';
    const b = el('button', 'plato'); b.type = 'button'; b.disabled = !!no; b.dataset.id = p.id;
    b.append(el('span', 'plato-n', p.corto || p.nombre)); if (r && r.ok && r.linea.eleccion) b.append(el('span', 'plato-ex', r.linea.eleccion));
    b.append(el('span', 'plato-p', no || MC.euros(r && r.ok ? r.linea.unidad : MC.desde(guardada, p))));
    const n = apunte.lineas.filter((l) => l.id === p.id && (!sel || !directo || igual(l.sel, sel))).reduce((s, l) => s + l.cant, 0); if (n) { b.classList.add('puesto'); b.append(el('span', 'plato-c', String(n))); }
    b.addEventListener('click', () => (directo ? suma(p.id, sel || {}) : abreOpciones(p))); return b;
  }
  function pintaPlatos() {
    const q = MC.norm($('#notaBusca').value.slice(0, 60)), c = $('#notaPlatos'); c.innerHTML = '';
    $$('#notaSecs button').forEach((b) => b.setAttribute('aria-pressed', String(!q && b.dataset.sec === secNota)));
    let v; if (q) v = MC.platos(guardada).filter((p) => !p.oculto && MC.norm(`${p.nombre} ${p.corto || ''} ${(p.claves || []).join(' ')} ${p.secNombre}`).includes(q)).map((p) => botonPlato(p));
    else if (secNota === 'usuales') v = usuales().map((x) => botonPlato(x.p, x.sel)); else v = MC.platos(guardada).filter((p) => p.sec === secNota && !p.oculto).map((p) => botonPlato(p));
    if (v.length) c.append(...v); else c.append(el('p', 'ayuda', 'No hay nada con ese nombre en la carta.'));
  }
  function pintaNota() {
    const secs = $('#notaSecs'); secs.innerHTML = ''; if (secNota !== 'usuales' && !guardada.secciones.some((s) => s.id === secNota)) secNota = 'usuales';
    for (const [id, n] of [['usuales', 'Lo de siempre'], ...guardada.secciones.map((s) => [s.id, s.nombre])]) { const b = el('button', '', n); b.type = 'button'; b.dataset.sec = id; b.addEventListener('click', () => { secNota = id; $('#notaBusca').value = ''; pintaPlatos(); $('#notaPlatos').scrollTop = 0; }); secs.append(b); }
    const ms = $('#notaMesas'), foco = document.activeElement && ms.contains(document.activeElement) ? document.activeElement.value : ''; ms.innerHTML = '';
    if (apunte.mesa !== 'barra' && Number(apunte.mesa) > guardada.mesas) apunte.mesa = '';
    for (const m of [...Array(guardada.mesas).keys()].map((i) => String(i + 1)).concat('barra')) { const l = el('label'), i = el('input'); i.type = 'radio'; i.name = 'notaMesa'; i.value = m; i.checked = apunte.mesa === m; i.setAttribute('aria-label', mesaTxt(m)); i.addEventListener('change', () => { apunte.mesa = m; otroApunte(); $('#notaAviso').textContent = ''; }); l.append(i, el('span', '', m === 'barra' ? 'Barra' : m)); ms.append(l); if (foco === m) i.focus({ preventScroll: true }); }
    const ul = $('#notaLineas'); ul.innerHTML = ''; let total = 0, n = 0;
    apunte.lineas.forEach((l, k) => {
      const r = MC.validaLinea(guardada, l), p = MC.plato(guardada, l.id), nombre = p ? p.corto || p.nombre : l.id, li = el('li'); n += l.cant; if (r.ok) total += r.linea.importe;
      const paso = (txt, d, dice) => { const b = el('button', 'paso', txt); b.type = 'button'; b.setAttribute('aria-label', `${dice} ${nombre}`); b.disabled = d > 0 && l.cant >= 20; b.addEventListener('click', () => { l.cant += d; if (l.cant < 1) apunte.lineas.splice(k, 1); cambiaApunte(); }); return b; };
      const t = el('div', 'nl-t'); t.append(el('b', '', nombre)); if (r.ok && r.linea.eleccion) t.append(el('small', '', r.linea.eleccion)); if (l.nota) t.append(el('small', 'nl-nota', `«${l.nota}»`)); if (!r.ok) t.append(el('small', 'nl-mal', r.error));
      li.append(paso('−', -1, l.cant > 1 ? 'Quitar uno de' : 'Quitar'), el('span', 'nl-c', String(l.cant)), paso('+', 1, 'Añadir otro de'), t, el('span', 'nl-i', r.ok ? MC.euros(r.linea.importe) : '')); ul.append(li);
    });
    total = MC.redondea(total); $('#notaVacia').hidden = !!n; $('#notaBorra').disabled = !n || enviando; $('#notaEnvia').disabled = !n || enviando;
    $('#notaEnvia').textContent = enviando ? 'Enviando…' : n ? `Enviar a la barra · ${MC.euros(total)}` : 'Enviar a la barra';
    const ir = $('#notaIr'); ir.hidden = !n || alaVista; ir.textContent = `Ver el pedido · ${n} · ${MC.euros(total)}`; pintaPlatos();
  }
  // opciones de un producto (tipo de café, pan, extras…)
  let enOpciones = null;
  const elegido = () => { const sel = {}; for (const i of $$('#opGrupos input:checked')) (sel[i.name] = sel[i.name] || []).push(i.value); return sel; };
  function abreOpciones(p) {
    enOpciones = p; $('#opT').textContent = p.nombre; $('#opNota').value = ''; $('#opAviso').textContent = ''; const c = $('#opGrupos'); c.innerHTML = '';
    for (const [gid, g] of opcionesDe(p)) {
      const f = el('fieldset', 'op-grupo'), max = g.tipo === 'uno' ? 1 : g.max || g.items.length; f.append(el('legend', '', g.nombre)); const w = el('div', 'op-items');
      for (const it of g.items) {
        const l = el('label'), i = el('input'); i.type = g.tipo === 'uno' && g.obligatorio ? 'radio' : 'checkbox'; i.name = gid; i.value = it.id;
        i.addEventListener('change', () => { const m = $$('input:checked', f); if (m.length > max) m.find((x) => x !== i).checked = false; $('#opAviso').textContent = ''; pintaOpcion(); });
        l.append(i, el('span', '', `${it.nombre}${Number(it.precio) > 0 ? ` +${MC.euros(it.precio)}` : ''}`)); w.append(l);
      }
      f.append(w); c.append(f);
    }
    pintaOpcion(); $('#dlgOpciones').showModal();
  }
  const pintaOpcion = () => { $('#opOk').textContent = `Añadir · ${MC.euros(MC.precioUnidad(guardada, enOpciones, elegido()))}`; };
  $('#opOk').addEventListener('click', (e) => { const sel = elegido(), r = vale(enOpciones.id, sel); if (!r.ok) { e.preventDefault(); $('#opAviso').textContent = r.error; return; } suma(enOpciones.id, r.linea.sel, $('#opNota').value.trim()); });
  // «Ver el pedido» flota sobre la carta en el móvil: con el pedido ya a la vista sobra, y taparía «Enviar a la barra»
  new IntersectionObserver((v) => { alaVista = v[v.length - 1].isIntersecting; $('#notaIr').hidden = alaVista || !apunte.lineas.length; }, { root: $('#p-nota'), rootMargin: '0px 0px -90px 0px' }).observe($('#notaPedido'));
  $('#notaBusca').addEventListener('input', pintaPlatos);
  $('#notaTxt').addEventListener('input', otroApunte);
  $('#notaBorra').addEventListener('click', () => { if (confirm('¿Vaciar este pedido?')) { apunte.lineas = []; $('#notaTxt').value = ''; cambiaApunte(); } });
  $('#notaEnvia').addEventListener('click', async () => {
    if (enviando) return; const di = (t) => { $('#notaAviso').textContent = t; $('#notaAviso').scrollIntoView({ block: 'nearest' }); };
    if (!apunte.mesa) { di('Elige la mesa.'); $('#notaMesas input').focus(); return; }
    const r = MC.validaPedido(guardada, { mesa: apunte.mesa, pago: guardada.pagos.efectivo ? 'efectivo' : 'movil', nota: $('#notaTxt').value, lineas: apunte.lineas }); if (!r.ok) { di(r.errores[0]); return; }
    if (!apunte.id) { apunte.id = MC.uuid(); apunte.codigo = MC.codigo(); } // si la respuesta se pierde, al repetir no se duplica
    const firma = JSON.stringify([r.pedido.mesa, r.pedido.nota, r.pedido.lineas.map((l) => [l.id, l.cant, l.sel, l.nota])]);
    enviando = true; pintaNota();
    try {
      const d = await fuente.tomar(Object.assign({}, r.pedido, { id: apunte.id, codigo: apunte.codigo, pagoDemo: false }));
      if (d && d.repetido && apunte.duda && apunte.duda !== firma) { Object.assign(apunte, { id: null, duda: '' }); di(`El pedido de antes sí llegó (#${d.codigo}, ${MC.euros(d.total)}): míralo en Comandas. Lo de ahora no se ha enviado: deja solo lo que falte y vuelve a enviarlo.`); return; }
      apuntaUso(r.pedido.lineas); toast(`Pedido de la ${mesaTxt(apunte.mesa).toLowerCase()} enviado`); apunte = { mesa: '', lineas: [], id: null, codigo: null }; $('#notaTxt').value = ''; $('#p-nota').scrollTop = 0;
    } catch (e) { if (modo === 'supabase') { if (e && e.motivo) Object.assign(apunte, { id: null, duda: '' }); else apunte.duda = apunte.duda || firma; } di(e && e.motivo ? e.message : 'No se ha podido enviar. Revisa la conexión y vuelve a pulsar: no se duplica.'); } finally { enviando = false; pintaNota(); }
  });

  if (window.MCApp) { $('#e-fija').checked = true; $('#apPantalla').hidden = true; } // la app es la pantalla fija de la barra
  $('#b-imprimir').addEventListener('click', async () => { if (await pintaQRs()) window.print(); else toast('No se han podido preparar los QR. Prueba otra vez.', true); });

  // ================================================================ probar con el móvil: una mesa, su QR en grande
  const enRed = cfg.modo === 'red';
  function pintaProbar() {
    const sel = $('#probarMesa'), antes = sel.value || '4';
    sel.replaceChildren(...[...Array(guardada.mesas).keys()].map((i) => { const o = el('option', null, `Mesa ${i + 1}`); o.value = String(i + 1); return o; }), (() => { const o = el('option', null, 'Barra'); o.value = 'barra'; return o; })());
    sel.value = [...sel.options].some((o) => o.value === antes) ? antes : '1';
    const url = `${WEB}?mesa=${sel.value}`;
    const q = $('#probarQR');
    if (window.qrcode) { q.innerHTML = svgQR(url); const s = q.querySelector('svg'); if (s) { s.setAttribute('role', 'img'); s.setAttribute('aria-label', `Código QR de la ${sel.value === 'barra' ? 'barra' : `mesa ${sel.value}`}`); } }
    else q.textContent = 'No se ha podido cargar el generador de QR.';
    $('#probarURL').textContent = url; $('#probarAbrir').href = url;
    const e = $('#probarEstado');
    if (enRed) { e.dataset.ok = 'si'; e.textContent = 'Demo con el móvil activa: el móvil tiene que estar en la misma wifi que este ordenador.'; }
    else if (cfg.modo === 'nube') { e.dataset.ok = 'si'; e.textContent = 'Demo en internet: escanéalo con cualquier móvil (con datos o con wifi) y el pedido llega aquí en un par de segundos.'; }
    else if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) { e.dataset.ok = 'no'; e.textContent = 'Así el móvil no llega a este ordenador. Arranca la demo con «python pruebas/demo-movil.py» (en la carpeta de la web) y abre el panel con la dirección que te da.'; }
    else { e.dataset.ok = 'no'; e.textContent = 'En esta versión publicada el pedido del móvil no llega a este panel (la demo no tiene servidor). Para probarlo de verdad, arranca la demo con «python pruebas/demo-movil.py».'; }
  }
  $('#probarMesa').addEventListener('change', pintaProbar);
  // ================================================================ arranque (al final: todo lo de arriba ya existe)
  if (modo === 'sinconfig' || !MC || !F0) { ver('config'); return; }
  if (modo === 'supabase') entrarSupabase(); else dentro(fuenteEnlace()); // la demostración no tiene puerta: se abre en las comandas
  window.MCPanel = { pedidos, parcheDe, guardada: () => guardada };
})();
