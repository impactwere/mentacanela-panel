// ¿Está todo al día? Mira en npm las librerías que sirve el panel (vendor/) y las de la copia diaria: que sean las originales, que no
// tengan fallos de seguridad conocidos y si hay versión nueva. Pasarlo una vez al mes y antes de abrir. No manda nada del proyecto.
//   node pruebas/al-dia.mjs
import crypto from 'node:crypto'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), COPIAS = path.join(RAIZ, '../../../.github/copias/package-lock.json');
let mal = 0; const ok = (c, t, x = '') => { if (!c) mal++; console.log(`  ${c ? '✓' : '✗'} ${t}${c || !x ? '' : ` → ${x}`}`); };
const pide = async (u, o) => { const r = await fetch(u, { ...o, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(`${u} responde ${r.status}`); return r.json(); };

const libs = [...fs.readFileSync(path.join(RAIZ, 'vendor/LICENCIAS.txt'), 'utf8').matchAll(/^(\S+) (\d+\.\d+\.\d+) .*?sha256 ([0-9a-f]{64})$/gm)].map(([, n, v, h]) => ({ n, v, h }));
const archivos = fs.readdirSync(path.join(RAIZ, 'vendor')).filter((f) => f.endsWith('.js'));
ok(libs.length === archivos.length && libs.length > 0, 'cada librería tiene su versión, su licencia y su huella en LICENCIAS.txt', `${archivos.length} archivos y ${libs.length} apuntadas`);
const huellas = archivos.map((f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(RAIZ, 'vendor', f), 'utf8').replace(/\r\n/g, '\n')).digest('hex'));
for (const l of libs) ok(huellas.includes(l.h), `${l.n} ${l.v} es la original, sin tocar`);

const usadas = Object.fromEntries(libs.map((l) => [l.n, [l.v]]));
if (fs.existsSync(COPIAS)) for (const [r, p] of Object.entries(JSON.parse(fs.readFileSync(COPIAS, 'utf8')).packages)) if (r) usadas[r.replace(/^.*node_modules\//, '')] = [p.version];
try {
  const avisos = await pide('https://registry.npmjs.org/-/npm/v1/security/advisories/bulk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(usadas) });
  ok(!Object.keys(avisos).length, `sin fallos de seguridad conocidos (${Object.keys(usadas).length} paquetes)`, Object.entries(avisos).map(([n, v]) => `${n}: ${v.map((x) => x.title).join(', ')}`).join(' | '));
  for (const l of libs) { const d = await pide(`https://registry.npmjs.org/${l.n.replace('/', '%2F')}`); const u = d['dist-tags'].latest; if (u !== l.v) console.log(`  · ${l.n}: hay una más nueva, la ${u} (del ${d.time[u].slice(0, 10)}). Dejar pasar una semana desde que sale, cambiarla y repetir las pruebas.`); }
} catch (e) { ok(false, 'npm contesta', e.message); }
console.log(mal ? `\n${mal} mal` : '\nAl día · 0 mal'); process.exitCode = mal ? 1 : 0;
