// Redsys (TPV virtual del banco), pago por redirección: la tarjeta se escribe en la página del banco, nunca aquí. Las dos firmas de su documentación:
//   HMAC_SHA512_V2: clave = base64(AES-128-CBC(16 primeros caracteres de la clave, IV a ceros, pedido)) · la que se manda
//   HMAC_SHA256_V1: clave = 3DES-CBC(clave del comercio en base64, IV a ceros, pedido con relleno a ceros) · se acepta en los avisos
// Mismo código que SERVIDOR_aj7-servidor/pagos-redsys.mjs, ya probado contra el banco.
import crypto from 'node:crypto'; import { Buffer } from 'node:buffer';

export const BANCO = { prueba: 'https://sis-t.redsys.es:25443/sis/realizarPago', real: 'https://sis.redsys.es/sis/realizarPago' };
export const CLAVE_PRUEBA = 'sq7HjrUOBfKmC576ILgskD5srU870gJ7'; // la publica Redsys para su entorno de pruebas (comercio 999008881). No es un secreto
const METODOS = { 54: 'PayPal', 68: 'Bizum', 71: 'Google Pay o Apple Pay', 72: 'Google Pay o Apple Pay' };

function claveV1(clave, pedido) {
  const c = crypto.createCipheriv('des-ede3-cbc', Buffer.from(clave, 'base64'), Buffer.alloc(8)); c.setAutoPadding(false);
  const d = Buffer.from(String(pedido)); return Buffer.concat([c.update(Buffer.concat([d, Buffer.alloc((8 - (d.length % 8)) % 8)])), c.final()]);
}
function claveV2(clave, pedido) {
  const c = crypto.createCipheriv('aes-128-cbc', Buffer.from(String(clave).slice(0, 16).padEnd(16, '0')), Buffer.alloc(16));
  return Buffer.concat([c.update(String(pedido), 'utf8'), c.final()]).toString('base64');
}
export const firma = (clave, pedido, params, version) => (version === 'HMAC_SHA512_V2'
  ? crypto.createHmac('sha512', claveV2(clave, pedido)).update(params).digest('base64url')
  : crypto.createHmac('sha256', claveV1(clave, pedido)).update(params).digest('base64'));
const aUrl = (s) => String(s || '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Los tres campos del formulario que lleva al cliente a la página del banco. */
export function peticion({ clave, numero, cent, comercio, terminal, aviso, vuelta, descripcion }, version = 'HMAC_SHA512_V2') {
  const p = { DS_MERCHANT_AMOUNT: String(cent), DS_MERCHANT_ORDER: numero, DS_MERCHANT_MERCHANTCODE: comercio, DS_MERCHANT_CURRENCY: '978', DS_MERCHANT_TRANSACTIONTYPE: '0', DS_MERCHANT_TERMINAL: terminal,
    DS_MERCHANT_MERCHANTURL: aviso, DS_MERCHANT_URLOK: `${vuelta}?pago=ok`, DS_MERCHANT_URLKO: `${vuelta}?pago=ko`, DS_MERCHANT_PRODUCTDESCRIPTION: descripcion.slice(0, 125), DS_MERCHANT_CONSUMERLANGUAGE: '1' };
  const b = Buffer.from(JSON.stringify(p)).toString(version === 'HMAC_SHA512_V2' ? 'base64url' : 'base64');
  return { Ds_SignatureVersion: version, Ds_MerchantParameters: b, Ds_Signature: firma(clave, numero, b, version) };
}

/** El contenido de un aviso, todavía sin creérselo. null si no se entiende. */
export function abreAviso({ Ds_MerchantParameters: mp } = {}) {
  let d; try { d = JSON.parse(Buffer.from(aUrl(mp), 'base64url').toString('utf8')); } catch { return null; }
  const t = (x) => (x == null ? '' : String(x)), n = t(d?.Ds_Order); if (!/^\d{12}$/.test(n)) return null;
  return { numero: n, cent: Number(d.Ds_Amount), moneda: t(d.Ds_Currency), comercio: t(d.Ds_MerchantCode), terminal: t(d.Ds_Terminal), respuesta: t(d.Ds_Response), tipo: t(d.Ds_TransactionType), aut: t(d.Ds_AuthorisationCode).trim(), metodo: METODOS[Number(d.Ds_ProcessedPayMethod)] || 'Tarjeta' };
}
export function firmado(clave, numero, { Ds_MerchantParameters: mp, Ds_Signature: s, Ds_SignatureVersion: v } = {}) {
  if (!clave || !['HMAC_SHA256_V1', 'HMAC_SHA512_V2'].includes(v)) return false;
  const a = Buffer.from(aUrl(firma(clave, numero, String(mp), v))), b = Buffer.from(aUrl(s)); return a.length === b.length && crypto.timingSafeEqual(a, b);
}
