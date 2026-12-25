// Función «pago» de Supabase: npx supabase functions deploy pago --project-ref <ref>. Todo lo que hace está en maneja.mjs.
// Secretos (npx supabase secrets set …): WEB_URL, la dirección de la carta, y REDSYS_CLAVE, la que da el banco (en pruebas no hace falta).
import { maneja } from './maneja.mjs';

const E = (k: string) => Deno.env.get(k) ?? '';
const base = E('SUPABASE_URL'), servicio = E('SUPABASE_SERVICE_ROLE_KEY');
async function rpc(nombre: string, datos: unknown) {
  const r = await fetch(`${base}/rest/v1/rpc/${nombre}`, { method: 'POST', headers: { apikey: servicio, Authorization: `Bearer ${servicio}`, 'Content-Type': 'application/json' }, body: JSON.stringify(datos), signal: AbortSignal.timeout(10000) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(`${nombre}: ${r.status} ${j?.code ?? ''}`), { motivo: j?.code === 'P0001' ? j.message : undefined });
  return j;
}
Deno.serve((req: Request) => maneja(req, { rpc, clave: E('REDSYS_CLAVE'), web: E('WEB_URL') || 'https://impactwere.com/mentacanela/', aviso: `${base}/functions/v1/pago/aviso`, apunta: (t: string) => console.log(t) }));
