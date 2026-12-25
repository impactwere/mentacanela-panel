// Lo que hace la función «pago», sin nada de Supabase dentro para poder probarla en local (pruebas/pago.mjs).
//   POST …/abrir   { id, token }  la carta, para ir al banco. El importe lo pone la base de datos.
//   POST …/aviso   formulario     el banco, de servidor a servidor. Es el que manda.
//   POST …/vuelta  { Ds_… }       la carta, si el banco devuelve al cliente con el resultado firmado: por si el aviso se retrasa o se pierde.
import { BANCO, CLAVE_PRUEBA, peticion, abreAviso, firmado } from './redsys.mjs';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** rpc(nombre, datos) → lo que devuelve la base de datos, o lanza { motivo } si se le puede decir al cliente. */
export async function maneja(req, { rpc, clave, web, aviso, apunta = () => {} }) {
  const cab = { 'Access-Control-Allow-Origin': new URL(web).origin, Vary: 'Origin', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  const di = (n, o) => new Response(JSON.stringify(o), { status: n, headers: { ...cab, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cab, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'content-type, apikey, authorization', 'Access-Control-Max-Age': '3600' } });
  const que = new URL(req.url).pathname.split('/').pop(); if (req.method !== 'POST' || !['abrir', 'aviso', 'vuelta'].includes(que)) return di(404, { error: 'No existe' });
  if (Number(req.headers.get('content-length')) > 20000) return di(413, { error: 'Demasiado largo' });
  const crudo = await req.text(); if (crudo.length > 20000) return di(413, { error: 'Demasiado largo' });
  let b; try { b = que === 'aviso' ? Object.fromEntries(new URLSearchParams(crudo)) : JSON.parse(crudo); } catch { return di(400, { error: 'No se entiende' }); }
  // la clave de pruebas es pública: con ella nunca se da por bueno un pago de verdad
  const claveDe = (prueba) => (prueba ? CLAVE_PRUEBA : clave && clave !== CLAVE_PRUEBA ? clave : null);
  try {
    if (que === 'abrir') {
      if (!UUID.test(b?.id) || !UUID.test(b?.token)) return di(400, { error: 'No se entiende' });
      const p = await rpc('pago_abre', { p_id: b.id, p_token: b.token }); if (p.pagado) return di(200, { pagado: true });
      const k = claveDe(p.prueba); if (!k) { apunta('falta REDSYS_CLAVE en los secretos de la función'); return di(503, { error: 'El pago con el móvil no está disponible' }); }
      return di(200, { url: p.prueba ? BANCO.prueba : BANCO.real, campos: peticion({ ...p, clave: k, aviso, vuelta: web, descripcion: `MentaCanela · pedido ${p.codigo} · ${p.mesa === 'barra' ? 'barra' : `mesa ${p.mesa}`}` }) });
    }
    const a = abreAviso(b); if (!a) return di(400, { error: 'No se entiende' });
    const prueba = await rpc('pago_prueba', { p_numero: a.numero });
    if (typeof prueba !== 'boolean' || !firmado(claveDe(prueba), a.numero, b)) { apunta(`aviso rechazado: ${a.numero}, ${typeof prueba === 'boolean' ? 'la firma no es del banco' : 'operación desconocida'}`); return di(400, { error: 'No es válido' }); }
    if (a.tipo !== '0') return di(200, { ok: true }); // las devoluciones se hacen y se miran en el banco
    const r = await rpc('pago_resuelve', { p_numero: a.numero, p_cent: Number.isSafeInteger(a.cent) ? a.cent : -1, p_moneda: a.moneda, p_comercio: a.comercio, p_terminal: a.terminal, p_respuesta: a.respuesta, p_aut: a.aut, p_metodo: a.metodo });
    apunta(`${que} ${a.numero}: ${r.estado}${r.repetido ? ' (repetido)' : ''}`); return di(200, { ok: true, estado: r.estado });
  } catch (e) { if (e && e.motivo) return di(409, { motivo: e.motivo }); apunta(`error: ${e && e.message}`); return di(500, { error: 'No se ha podido' }); }
}
