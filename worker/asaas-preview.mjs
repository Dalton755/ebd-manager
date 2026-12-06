// Deliberately fixed to Sandbox. No caller can select another host.
export const ASAAS_URL = 'https://api-sandbox.asaas.com/v3';
export class FinanceError extends Error {
  constructor(message, status = 503, uncertain = false) { super(message); this.status = status; this.uncertain = uncertain; }
}
export async function asaas(env, path, method = 'GET', body) {
  if (!env.ASAAS_API_KEY) throw new FinanceError('Integração indisponível. O restante do aplicativo continua gratuito.');
  let response; const started = Date.now();
  try {
    response = await fetch(ASAAS_URL + path, {
      method, headers: {access_token: env.ASAAS_API_KEY, 'User-Agent': 'EBD-Manager-Sandbox/1.0', 'Content-Type': 'application/json'},
      ...(body === undefined ? {} : {body: JSON.stringify(body)}), signal: AbortSignal.timeout(30000), redirect: 'manual'
    });
  } catch (error) { const kind = ['TimeoutError','AbortError'].includes(error?.name) ? 'timeout' : 'transport'; const raw = String(error?.message || ''); const reason = /redirect/i.test(raw) ? 'redirect' : /dns|resolve/i.test(raw) ? 'dns' : /tls|ssl|certificate/i.test(raw) ? 'tls' : /header|invalid character|byte.?string/i.test(raw) ? 'invalid_header' : /abort|timeout/i.test(raw) ? 'timeout' : /connect|network|fetch/i.test(raw) ? 'network' : 'unknown'; console.warn('Asaas Sandbox request failed', {method, resource: path.split('?')[0].split('/')[1], kind, reason, elapsedMs: Date.now()-started}); throw new FinanceError('Sem resposta do Asaas (' + kind + ': '+reason+'). Consulte o histórico antes de tentar novamente.', 503, true); }
  if(response.status>=300 && response.status<400){ console.warn('Asaas Sandbox redirect', {status:response.status, elapsedMs:Date.now()-started}); throw new FinanceError('Asaas retornou redirecionamento HTTP '+response.status+'. Nenhuma credencial foi encaminhada.',503,true); }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    // Never expose provider payloads, documents or credentials in responses/logs.
    const messages = {400:'O Asaas recusou os dados. Confira nome, CPF/CNPJ e valor.',401:'Credencial Sandbox recusada pelo Asaas.',403:'Operação indisponível na conta Sandbox.',429:'Limite temporário do Asaas. Aguarde e consulte o histórico.'};
    throw new FinanceError(messages[response.status] || 'Não foi possível consultar o Asaas.', response.status === 400 ? 422 : 503, response.status >= 500 || response.status === 429);
  }
  if (!data) throw new FinanceError('Resposta inconclusiva do Asaas. Consulte o histórico.',503,true);
  return data;
}
export function validDocument(value) {
  if (typeof value !== 'string') return false;
  const n = value.replace(/[.\/\-\s]/g,'');
  if (!/^\d{11}$|^\d{14}$/.test(n) || /^(\d)\1+$/.test(n)) return false;
  const digits = [...n].map(Number);
  const check = (arr, weights) => {const r = arr.reduce((sum,x,i)=>sum+x*weights[i],0)%11; return r<2?0:11-r;};
  if(n.length===11) return check(digits.slice(0,9),[10,9,8,7,6,5,4,3,2])===digits[9] && check(digits.slice(0,10),[11,10,9,8,7,6,5,4,3,2])===digits[10];
  return check(digits.slice(0,12),[5,4,3,2,9,8,7,6,5,4,3,2])===digits[12] && check(digits.slice(0,13),[6,5,4,3,2,9,8,7,6,5,4,3,2])===digits[13];
}
export function validateContribution(body) {
  if(!body || typeof body!=="object" || Array.isArray(body)) throw new FinanceError("Dados inválidos.",400);
  if (!Number.isSafeInteger(body.amount_cents) || body.amount_cents<500 || body.amount_cents>5000000) throw new FinanceError('Informe um valor entre R$ 5,00 e R$ 50.000,00.',400);
  if(!['ONCE','MONTHLY'].includes(body.frequency)||!['PIX','BOLETO'].includes(body.billing_type)) throw new FinanceError('Escolha a modalidade e a forma de pagamento.',400);
  if(typeof body.name!=='string'||body.name.trim().length<3||body.name.trim().length>150||!validDocument(body.document)) throw new FinanceError('Informe nome completo e CPF ou CNPJ válido.',400);
  return {...body,name:body.name.trim(),document:body.document.replace(/\D/g,'')};
}
export function safeProviderUrl(value) {
  try {const u=new URL(value); return u.protocol==='https:'&&(u.hostname==='asaas.com'||u.hostname.endsWith('.asaas.com'))?u.href:null;}catch{return null;}
}
export function paymentSnapshot(p) {
  const cents=n=>Math.round(Number(n)*100);
  if(!Number.isFinite(Number(p.value))||cents(p.value)<=0) throw new FinanceError('Valor inválido retornado pelo Asaas.');
  const refunded=p.status==='REFUNDED'?cents(p.value):(p.refunds||[]).filter(r=>r.status==='DONE').reduce((a,r)=>a+cents(r.value),0);
  const status=p.deleted?'CANCELED':({RECEIVED:'CONFIRMED',RECEIVED_IN_CASH:'CONFIRMED',CONFIRMED:'PENDING',OVERDUE:'OVERDUE',REFUNDED:'REFUNDED',REFUND_REQUESTED:'PENDING',REFUND_IN_PROGRESS:'PENDING',CHARGEBACK_REQUESTED:'PENDING',CHARGEBACK_DISPUTE:'PENDING',AWAITING_CHARGEBACK_REVERSAL:'PENDING'})[p.status]||'PENDING';
  return {status,amount:cents(p.value),net:p.netValue==null?null:cents(p.netValue),refunded:Math.min(cents(p.value),Math.max(0,refunded)),paid:p.paymentDate||p.clientPaymentDate||null,provider:p.deleted?'DELETED':String(p.status||'UNKNOWN')};
}
export async function withLock(env,id,fn) {
  const token=crypto.randomUUID(),now=Date.now();
  const r=await env.DB.prepare('INSERT INTO platform_finance_locks(id,token,expires_at) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET token=excluded.token,expires_at=excluded.expires_at WHERE platform_finance_locks.expires_at<?').bind(id,token,now+120000,now).run();
  if(!r.meta.changes) throw new FinanceError('Operação em andamento. Aguarde e consulte o histórico.',409);
  try{return await fn();}finally{await env.DB.prepare('DELETE FROM platform_finance_locks WHERE id=? AND token=?').bind(id,token).run();}
}
export const WEBHOOK_EVENTS=['PAYMENT_CREATED','PAYMENT_UPDATED','PAYMENT_CONFIRMED','PAYMENT_RECEIVED','PAYMENT_OVERDUE','PAYMENT_DELETED','PAYMENT_RESTORED','PAYMENT_REFUNDED','PAYMENT_PARTIALLY_REFUNDED','PAYMENT_REFUND_IN_PROGRESS','PAYMENT_REFUND_DENIED','PAYMENT_RECEIVED_IN_CASH_UNDONE','PAYMENT_CHARGEBACK_REQUESTED','PAYMENT_CHARGEBACK_DISPUTE','PAYMENT_AWAITING_CHARGEBACK_REVERSAL','PAYMENT_BANK_SLIP_CANCELLED','SUBSCRIPTION_CREATED','SUBSCRIPTION_UPDATED','SUBSCRIPTION_DELETED','SUBSCRIPTION_INACTIVATED'];
export async function setupWebhook(env){
 if(!env.ASAAS_WEBHOOK_TOKEN||!(env.PLATFORM_OWNER_EMAIL||env.BIBLE_METRICS_ADMIN_EMAIL))throw new FinanceError('Configuração financeira incompleta.');
 return withLock(env,'webhook-setup',async()=>{
 const url='https://ebd-manager-d1-preview.rochadalton00.workers.dev/api/contributions/webhook';
 const list=await asaas(env,'/webhooks?limit=100');
 const existing=list.data?.filter(w=>w.url===url)||[];
 if(existing.length>1)throw new FinanceError('Há webhooks duplicados para esta URL. Revise o painel do Asaas.',409);
 const payload={name:'EBD Manager — contribuições Sandbox',url,email:env.PLATFORM_OWNER_EMAIL||env.BIBLE_METRICS_ADMIN_EMAIL,authToken:env.ASAAS_WEBHOOK_TOKEN,enabled:true,interrupted:false,sendType:'SEQUENTIALLY',events:WEBHOOK_EVENTS};
 const saved=existing[0]?await asaas(env,'/webhooks/'+encodeURIComponent(existing[0].id),'PUT',payload):await asaas(env,'/webhooks','POST',payload);
 return {id:saved.id,url,events:WEBHOOK_EVENTS};
 });
}
