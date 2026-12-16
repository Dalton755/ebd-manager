/* global TextEncoder, crypto, btoa, URL */
// nethanel-sig v1 — implementação de referência (JavaScript puro, WebCrypto; roda em Cloudflare Workers e Node 20+).
// Copiada sem alterações para os apps parceiros (EBD Manager, KERYGMA). Especificação: docs/INTEGRATIONS.md.
// Não guarda segredo: quem chama passa o segredo lido de `env` (wrangler secret).

export const SIG_VERSION = 'nethanel-sig-v1';
export const MAX_SKEW_S = 300;
const NONCE_RE = /^[A-Za-z0-9_-]{22,64}$/;
const SERVICE_RE = /^[a-z0-9][a-z0-9-]{2,59}$/;
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function sha256Hex(text) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

export function canonical({ service, keyId, timestamp, nonce, method, pathAndQuery, bodySha256 }) {
  return [SIG_VERSION, service, keyId, timestamp, nonce, method.toUpperCase(), pathAndQuery, bodySha256].join('\n');
}

export async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return 'v1=' + hex(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export function newNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Cabeçalhos de uma requisição assinada. */
export async function sign({ service, keyId, secret, method, pathAndQuery, body = '', timestamp, nonce }) {
  const ts = String(timestamp ?? Math.floor(Date.now() / 1000));
  const n = nonce ?? newNonce();
  const sig = await hmac(secret, canonical({ service, keyId, timestamp: ts, nonce: n, method, pathAndQuery, bodySha256: await sha256Hex(body) }));
  return { 'X-Nethanel-Service': service, 'X-Nethanel-Key-Id': keyId, 'X-Nethanel-Timestamp': ts, 'X-Nethanel-Nonce': n, 'X-Nethanel-Signature': sig };
}

/**
 * Verifica uma requisição recebida.
 * @param {Request} request
 * @param {{ secrets: Record<string, string|undefined>, expectedService: string, claimNonce: (service: string, nonce: string) => Promise<boolean>, now?: number }} opts
 *   secrets: { A: '...', B: '...' } (só slots ativos, ≥ 32 caracteres); claimNonce devolve false se o nonce já foi usado.
 * @returns {Promise<{ ok: true, keyId: string, nonce: string, body: string } | { ok: false, reason: string }>}
 */
export async function verify(request, { secrets, expectedService, claimNonce, now = Date.now() }) {
  const h = request.headers;
  if (h.get('Cookie') !== null) return { ok: false, reason: 'cookie' };
  const service = h.get('X-Nethanel-Service') ?? '';
  const keyId = h.get('X-Nethanel-Key-Id') ?? '';
  const ts = h.get('X-Nethanel-Timestamp') ?? '';
  const nonce = h.get('X-Nethanel-Nonce') ?? '';
  const signature = h.get('X-Nethanel-Signature') ?? '';
  if (!SERVICE_RE.test(service) || service !== expectedService) return { ok: false, reason: 'service' };
  if (keyId !== 'A' && keyId !== 'B') return { ok: false, reason: 'key' };
  const secret = secrets[keyId];
  if (!secret || secret.length < 32) return { ok: false, reason: 'key' };
  if (!/^\d{9,11}$/.test(ts) || Math.abs(now / 1000 - Number(ts)) > MAX_SKEW_S) return { ok: false, reason: 'timestamp' };
  if (!NONCE_RE.test(nonce)) return { ok: false, reason: 'nonce' };
  const body = request.method === 'GET' || request.method === 'HEAD' ? '' : await request.text();
  if (body.length > 65536) return { ok: false, reason: 'size' };
  const url = new URL(request.url);
  const expected = await hmac(secret, canonical({ service, keyId, timestamp: ts, nonce, method: request.method, pathAndQuery: url.pathname + url.search, bodySha256: await sha256Hex(body) }));
  if (!safeEqual(signature, expected)) return { ok: false, reason: 'signature' };
  if (!(await claimNonce(service, nonce))) return { ok: false, reason: 'replay' };
  return { ok: true, keyId, nonce, body };
}

/** Cabeçalhos de uma resposta assinada (prova que quem respondeu conhece o segredo). */
export async function signResponse({ service, keyId, secret, nonce, pathAndQuery, body }) {
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = await hmac(secret, canonical({ service, keyId, timestamp: ts, nonce, method: 'RESPONSE', pathAndQuery, bodySha256: await sha256Hex(body) }));
  return { 'X-Nethanel-Service': service, 'X-Nethanel-Key-Id': keyId, 'X-Nethanel-Timestamp': ts, 'X-Nethanel-Nonce': nonce, 'X-Nethanel-Signature': sig };
}

/** Confere a resposta assinada de uma chamada feita com `sign`. */
export async function verifyResponse(response, text, { secret, keyId, expectedService, nonce, pathAndQuery, now = Date.now() }) {
  const h = response.headers;
  const ts = h.get('X-Nethanel-Timestamp') ?? '';
  if (h.get('X-Nethanel-Service') !== expectedService || !/^\d{9,11}$/.test(ts) || Math.abs(now / 1000 - Number(ts)) > MAX_SKEW_S) return false;
  const expected = await hmac(secret, canonical({ service: expectedService, keyId, timestamp: ts, nonce, method: 'RESPONSE', pathAndQuery, bodySha256: await sha256Hex(text) }));
  return safeEqual(h.get('X-Nethanel-Signature') ?? '', expected);
}
