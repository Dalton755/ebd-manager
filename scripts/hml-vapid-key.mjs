// Gera um par de chaves VAPID (ECDSA P-256) exclusivo da homologação de Avaliações e o imprime no formato do
// `wrangler secret bulk` ({"PUSH_VAPID_JWK": "..."}). Usado pelo workflow somente quando o Worker ainda não tem o secret,
// para não invalidar inscrições existentes. A saída vai direto para o wrangler e nunca é exibida no log.
const pair = await crypto.subtle.generateKey({name: "ECDSA", namedCurve: "P-256"}, true, ["sign", "verify"]);
const {kty, crv, x, y, d} = await crypto.subtle.exportKey("jwk", pair.privateKey);
process.stdout.write(JSON.stringify({PUSH_VAPID_JWK: JSON.stringify({kty, crv, x, y, d})}));
