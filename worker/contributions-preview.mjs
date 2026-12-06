import {ensureContributionSchema} from "./contribution-migrations.mjs";
import {getSession} from './auth-preview.mjs';
import {asaas, FinanceError, validateContribution, paymentSnapshot, safeProviderUrl, withLock, setupWebhook} from './asaas-preview.mjs';
const ORIGIN='https://ebd-manager-d1-preview.rochadalton00.workers.dev';
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const idPath=id=>encodeURIComponent(id);
const ref=id=>'ebd-preview:'+id;
const now=()=>new Date().toISOString();
export const isFinanceOwner=(user,env)=>!!(env.PLATFORM_OWNER_EMAIL||env.BIBLE_METRICS_ADMIN_EMAIL) && String(user?.email||'').toLowerCase()===String(env.PLATFORM_OWNER_EMAIL||env.BIBLE_METRICS_ADMIN_EMAIL).trim().toLowerCase();
async function readBody(req,max=8192){
 if(!req.headers.get('Content-Type')?.startsWith('application/json')) throw new FinanceError('Envie JSON.',415);
 const reader=req.body?.getReader();if(!reader)throw new FinanceError('Dados ausentes.',400);
 const chunks=[];let size=0;for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw new FinanceError('Dados excedem o limite.',413);}chunks.push(value);}
 const buffer=new Uint8Array(size);let pos=0;for(const c of chunks){buffer.set(c,pos);pos+=c.length;}
 try{return JSON.parse(new TextDecoder().decode(buffer));}catch{throw new FinanceError('JSON inválido.',400);}
}
async function findContribution(env,id,person){
 const c=await env.DB.prepare('SELECT * FROM platform_contributions WHERE id=? AND pessoa_id=?').bind(id,person).first();
 if(!c)throw new FinanceError('Contribuição não encontrada.',404);return c;
}
async function customer(env,person,body){
 await env.DB.prepare('INSERT OR IGNORE INTO platform_contribution_customers(pessoa_id) VALUES (?)').bind(person.id).run();
 const c=await env.DB.prepare('SELECT * FROM platform_contribution_customers WHERE pessoa_id=?').bind(person.id).first();
 if(c.provider_customer_id)return c.provider_customer_id;
 const found=await asaas(env,'/customers?externalReference='+encodeURIComponent(ref(person.id)));
 let remote=found.data?.find(x=>x.externalReference===ref(person.id));
 if(!remote){
  if(c.creation_state==='ATTEMPTED')throw new FinanceError('Cadastro aguardando reconciliação. Não envie uma nova contribuição agora.',409);
  await env.DB.prepare("UPDATE platform_contribution_customers SET creation_state='ATTEMPTED' WHERE pessoa_id=?").bind(person.id).run();
  try {remote=await asaas(env,'/customers','POST',{name:body.name,cpfCnpj:body.document,externalReference:ref(person.id),notificationDisabled:true});}
  catch(e){if(!e.uncertain)await env.DB.prepare("UPDATE platform_contribution_customers SET creation_state='NEW' WHERE pessoa_id=?").bind(person.id).run();throw e;}
 }
 if(typeof remote.id!=='string')throw new FinanceError('Cliente sem identificação no Asaas.');
 await env.DB.prepare("UPDATE platform_contribution_customers SET provider_customer_id=?,creation_state='READY' WHERE pessoa_id=?").bind(remote.id,person.id).run();return remote.id;
}
async function savePayment(env,c,p,observedAt){
 if(p.customer!==c.provider_customer_id || (p.subscription ? p.subscription!==c.provider_subscription_id : p.externalReference!==ref(c.id)))throw new FinanceError('Vínculo financeiro inconsistente.',409);
 const s=paymentSnapshot(p);
 await env.DB.batch([
  env.DB.prepare(`INSERT INTO platform_contribution_payments(provider_payment_id,contribution_id,amount_cents,status,paid_at,provider_status,net_cents,refunded_cents,due_date,invoice_url,boleto_url,observed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(provider_payment_id) DO UPDATE SET amount_cents=excluded.amount_cents,status=excluded.status,paid_at=COALESCE(excluded.paid_at,platform_contribution_payments.paid_at),provider_status=excluded.provider_status,net_cents=excluded.net_cents,refunded_cents=excluded.refunded_cents,due_date=excluded.due_date,invoice_url=excluded.invoice_url,boleto_url=excluded.boleto_url,observed_at=excluded.observed_at,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE platform_contribution_payments.contribution_id=excluded.contribution_id AND platform_contribution_payments.observed_at<=excluded.observed_at`).bind(p.id,c.id,s.amount,s.status,s.paid,s.provider,s.net,s.refunded,p.dueDate||null,safeProviderUrl(p.invoiceUrl),safeProviderUrl(p.bankSlipUrl),observedAt),
  env.DB.prepare("UPDATE platform_contributions SET creation_state='READY',status=CASE WHEN frequency='ONCE' THEN ? ELSE status END WHERE id=?").bind(s.status,c.id)
 ]);
}
async function syncPayment(env,c,id){
 return withLock(env,'payment:'+id,async()=>{const started=Date.now();const p=await asaas(env,'/payments/'+idPath(id));await savePayment(env,c,p,started);return p;});
}
async function allPayments(env,path){
 const list=[];for(let offset=0;offset<10000;offset+=100){const page=await asaas(env,path+(path.includes('?')?'&':'?')+'limit=100&offset='+offset);list.push(...(page.data||[]));if(!page.hasMore)return list;}throw new FinanceError('Histórico extenso. Reconciliação requer revisão.',503);
}
async function reconcile(env,c){
 if(!c.provider_customer_id)return;
 if(c.frequency==='MONTHLY'){
  if(!c.provider_subscription_id){
   const page=await asaas(env,'/subscriptions?externalReference='+encodeURIComponent(ref(c.id))+'&customer='+idPath(c.provider_customer_id));
   const sub=page.data?.find(x=>x.externalReference===ref(c.id));
   if(!sub)return;
   await env.DB.prepare("UPDATE platform_contributions SET provider_subscription_id=?,subscription_status=?,creation_state='READY' WHERE id=?").bind(sub.id,sub.status||'ACTIVE',c.id).run();c={...c,provider_subscription_id:sub.id};
  }
  const sub=await asaas(env,'/subscriptions/'+idPath(c.provider_subscription_id));
  await env.DB.prepare('UPDATE platform_contributions SET subscription_status=? WHERE id=?').bind(sub.deleted?'CANCELED':sub.status||'ACTIVE',c.id).run();
 }
 const path=c.provider_subscription_id?'/subscriptions/'+idPath(c.provider_subscription_id)+'/payments':'/payments?externalReference='+encodeURIComponent(ref(c.id))+'&customer='+idPath(c.provider_customer_id);
 const payments=await allPayments(env,path);
 for(const p of payments)await syncPayment(env,c,p.id);
 // Deleted charges may be absent from listing; re-read those already in our ledger.
 const existing=await env.DB.prepare('SELECT provider_payment_id FROM platform_contribution_payments WHERE contribution_id=?').bind(c.id).all();
 for(const p of existing.results)if(!payments.some(x=>x.id===p.provider_payment_id))await syncPayment(env,c,p.provider_payment_id);
 await env.DB.prepare('UPDATE platform_contributions SET last_reconciled_at=? WHERE id=?').bind(now(),c.id).run();
}
async function create(env,person,body,key){
 return withLock(env,'person:'+person.id,async()=>{
 let c=await env.DB.prepare('SELECT * FROM platform_contributions WHERE pessoa_id=? AND request_key=?').bind(person.id,key).first();
 if(c){
  if(c.amount_cents!==body.amount_cents||c.frequency!==body.frequency||c.billing_type!==body.billing_type)throw new FinanceError('Esta tentativa já foi usada com outros dados.',409);
  if(c.creation_state==='READY')return {id:c.id};
  if(c.creation_state==='ATTEMPTED'){await reconcile(env,c);return {id:c.id,pending:true};}
 }else{
  const uncertain=await env.DB.prepare("SELECT id FROM platform_contributions WHERE pessoa_id=? AND creation_state='ATTEMPTED' LIMIT 1").bind(person.id).first();
  if(uncertain)throw new FinanceError('Existe uma operação aguardando confirmação. Atualize seu histórico antes de gerar outra.',409);
  const rate=await env.DB.prepare("SELECT COUNT(*) AS n FROM platform_contributions WHERE pessoa_id=? AND created_at>strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 hour')").bind(person.id).first();
  if(rate.n>=10)throw new FinanceError('Limite de tentativas atingido. Tente novamente em uma hora.',429);
  c={id:crypto.randomUUID(),pessoa_id:person.id,amount_cents:body.amount_cents,frequency:body.frequency,billing_type:body.billing_type};
  await env.DB.prepare('INSERT INTO platform_contributions(id,pessoa_id,amount_cents,frequency,billing_type,request_key) VALUES (?,?,?,?,?,?)').bind(c.id,person.id,c.amount_cents,c.frequency,c.billing_type,key).run();
 }
 const customerId=await customer(env,person,body);c.provider_customer_id=customerId;
 await env.DB.prepare("UPDATE platform_contributions SET provider_customer_id=?,creation_state='ATTEMPTED' WHERE id=?").bind(customerId,c.id).run();
 const due=new Date(Date.now()+3*86400000).toISOString().slice(0,10);
 const payload={customer:customerId,billingType:c.billing_type,value:c.amount_cents/100,externalReference:ref(c.id),description:'Contribuição voluntária — EBD Manager (teste Sandbox)',fine:{value:0},interest:{value:0}};
 let remote;
 try{
  remote=c.frequency==='MONTHLY'?await asaas(env,'/subscriptions','POST',{...payload,cycle:'MONTHLY',nextDueDate:due,pixAutomaticAuthorizationMode:'DISABLED'}):await asaas(env,'/payments','POST',{...payload,dueDate:due});
 }catch(e){if(!e.uncertain)await env.DB.prepare("UPDATE platform_contributions SET creation_state='NEW',status='FAILED' WHERE id=?").bind(c.id).run();throw e;}
 if(c.frequency==='MONTHLY'){
  c.provider_subscription_id=remote.id;
  await env.DB.prepare("UPDATE platform_contributions SET provider_subscription_id=?,subscription_status='ACTIVE',creation_state='READY',status='PENDING' WHERE id=?").bind(remote.id,c.id).run();
  // The provider may generate the first charge asynchronously. History can retry safely.
  await reconcile(env,c);
 }else await savePayment(env,c,remote,Date.now());
 return {id:c.id};
 });
}
async function history(env,person){
 const contributions=await env.DB.prepare('SELECT id,amount_cents,frequency,billing_type,status,creation_state,subscription_status,created_at FROM platform_contributions WHERE pessoa_id=? ORDER BY created_at DESC LIMIT 100').bind(person).all();
 const payments=await env.DB.prepare('SELECT p.* FROM platform_contribution_payments p JOIN platform_contributions c ON c.id=p.contribution_id WHERE c.pessoa_id=? ORDER BY COALESCE(p.due_date,p.updated_at) DESC LIMIT 300').bind(person).all();
 return {contributions:contributions.results,payments:payments.results};
}
async function webhook(req,env){
 if(req.method!=='POST')return json({error:'Método inválido.'},405);
 if(!env.ASAAS_WEBHOOK_TOKEN)return json({error:'Webhook indisponível.'},503);
 const actual=new TextEncoder().encode(req.headers.get('asaas-access-token')||'');
 const expected=new TextEncoder().encode(env.ASAAS_WEBHOOK_TOKEN);
 const hashes=await Promise.all([actual,expected].map(x=>crypto.subtle.digest('SHA-256',x)));
 let diff=0;const a=new Uint8Array(hashes[0]),b=new Uint8Array(hashes[1]);for(let i=0;i<a.length;i++)diff|=a[i]^b[i];
 if(diff)return json({error:'Token inválido.'},401);
 await ensureContributionSchema(env);
 const event=await readBody(req,65536);
 if(typeof event.id!=='string'||event.id.length>200||typeof event.event!=='string'||event.event.length>100)throw new FinanceError('Evento inválido.',400);
 if(!event.event.startsWith('PAYMENT_')&&!event.event.startsWith('SUBSCRIPTION_'))return json({ignored:true});
 const resource=event.payment||event.subscription;
 if(typeof resource?.id!=='string'||resource.id.length>200)throw new FinanceError('Identificador inválido.',400);
 return withLock(env,'event:'+event.id,async()=>{
 const old=await env.DB.prepare('SELECT processed_at FROM platform_contribution_events WHERE provider_event_id=?').bind(event.id).first();if(old?.processed_at)return json({duplicate:true});
 await env.DB.prepare('INSERT OR IGNORE INTO platform_contribution_events(provider_event_id,provider_payment_id,event_type) VALUES (?,?,?)').bind(event.id,resource.id,event.event).run();
 let c;
 if(event.payment){
  // Always verify against the provider. Never apply the potentially stale webhook snapshot.
  const p=await asaas(env,'/payments/'+idPath(resource.id));
  c=await env.DB.prepare('SELECT c.* FROM platform_contributions c LEFT JOIN platform_contribution_payments p ON p.contribution_id=c.id WHERE p.provider_payment_id=? OR c.provider_subscription_id=? OR c.id=? LIMIT 1').bind(p.id,p.subscription||'',String(p.externalReference||'').startsWith('ebd-preview:')?p.externalReference.slice(12):'').first();
  if(c){
   if(p.subscription&&!c.provider_subscription_id){await reconcile(env,c);c=await env.DB.prepare('SELECT * FROM platform_contributions WHERE id=?').bind(c.id).first();}
   await syncPayment(env,c,p.id);
  }
 }else{
  c=await env.DB.prepare('SELECT * FROM platform_contributions WHERE provider_subscription_id=?').bind(resource.id).first();
  if(c)await withLock(env,'person:'+c.pessoa_id,()=>reconcile(env,c));
 }
 // A webhook can beat the POST response. Retry our namespace if mapping is not yet durable.
 if(!c&&String(resource.externalReference||'').startsWith('ebd-preview:'))throw new FinanceError('Aguardando registro da contribuição.',503);
 await env.DB.prepare('UPDATE platform_contribution_events SET processed_at=?,contribution_id=? WHERE provider_event_id=?').bind(now(),c?.id||null,event.id).run();
 return json({received:true});
 });
}
export async function reconcileContributions(env){
 if(!env.DB)return;
 await ensureContributionSchema(env);
 if(!env.ASAAS_API_KEY)return;
 // Fair round-robin, including old charges for refunds missed during webhook outages.
 const rows=await env.DB.prepare("SELECT * FROM platform_contributions WHERE provider_customer_id IS NOT NULL AND creation_state IN ('READY','ATTEMPTED') ORDER BY COALESCE(last_reconciled_at,'') ASC LIMIT 3").all();
 for(const c of rows.results){try{await withLock(env,'person:'+c.pessoa_id,()=>reconcile(env,c));}catch{await env.DB.prepare('UPDATE platform_contributions SET last_reconciled_at=? WHERE id=?').bind(now(),c.id).run();}}
}
export async function contributionsApi(req,env){
 try{
  const u=new URL(req.url),path=u.pathname;
  if(u.origin!==ORIGIN)throw new FinanceError('Origem inválida.',403);
  if(path==='/api/contributions/webhook')return await webhook(req,env);
  const user=await getSession(req,env);if(!user)throw new FinanceError('Entre na sua conta.',401);
  if(!['GET','POST'].includes(req.method))throw new FinanceError('Método inválido.',405);
  if(req.method==='POST'&&req.headers.get('Origin')!==ORIGIN)throw new FinanceError('Origem inválida.',403);
  await ensureContributionSchema(env);
  if(path==='/api/contributions/config'&&req.method==='GET')return json({sandbox:true,min_cents:500,max_cents:5000000,available:!!env.ASAAS_API_KEY&&!!env.ASAAS_WEBHOOK_TOKEN,owner:isFinanceOwner(user,env)});
  if(path.startsWith('/api/contributions/admin')){
   if(!isFinanceOwner(user,env))throw new FinanceError('Acesso exclusivo do proprietário da plataforma.',403);
   if(path==='/api/contributions/admin/setup-webhook'&&req.method==='POST')return json(await setupWebhook(env));
   if(path==='/api/contributions/admin/status'&&req.method==='GET'){
    const migration=await env.DB.prepare('SELECT creation_state FROM platform_contributions LIMIT 1').all();
    return json({sandbox:true,api_key_configured:!!env.ASAAS_API_KEY,webhook_token_configured:!!env.ASAAS_WEBHOOK_TOKEN,owner_configured:!!(env.PLATFORM_OWNER_EMAIL||env.BIBLE_METRICS_ADMIN_EMAIL),migration_ready:!!migration});
   }
   if(path==='/api/contributions/admin'&&req.method==='GET'){const {financialReport}=await import('./contribution-report.mjs');return json(await financialReport(env,u.searchParams));}
   if(path==='/api/contributions/admin/reconcile'&&req.method==='POST'){await reconcileContributions(env);return json({success:true});}
   throw new FinanceError('Rota não encontrada.',404);
  }
  const person=await env.DB.prepare("SELECT p.id FROM pessoas p LEFT JOIN igrejas i ON i.id=p.igreja_id WHERE p.user_id=? AND p.ativo=1 AND p.status='ATIVO' AND (p.igreja_id IS NULL OR i.ativa=1)").bind(user.id).first();
  if(!person)throw new FinanceError('Seu cadastro precisa estar ativo para contribuir.',403);
  if(path==='/api/contributions'&&req.method==='GET')return json(await history(env,person.id));
  if(path==='/api/contributions'&&req.method==='POST'){
   if(!env.ASAAS_WEBHOOK_TOKEN)throw new FinanceError('Confirmação financeira ainda não configurada.');
   const key=req.headers.get('Idempotency-Key');if(!key||! /^[a-zA-Z0-9_-]{16,100}$/.test(key))throw new FinanceError('Identificador da tentativa inválido.',400);
   return json(await create(env,person,validateContribution(await readBody(req)),key),201);
  }
  const match=path.match(/^\/api\/contributions\/([^/]+)\/(refresh|cancel|payment)$/);
  if(match){const c=await findContribution(env,match[1],person.id);
   if(match[2]==='refresh'&&req.method==='POST'){await withLock(env,'person:'+person.id,()=>reconcile(env,c));return json(await history(env,person.id));}
   if(match[2]==='cancel'&&req.method==='POST'){
    if(!c.provider_subscription_id)throw new FinanceError('Esta contribuição não possui recorrência.',400);
    await withLock(env,'person:'+person.id,async()=>{
     if(c.subscription_status!=='CANCELED'){
      const current=await asaas(env,'/subscriptions/'+idPath(c.provider_subscription_id));
      if(!current.deleted)await asaas(env,'/subscriptions/'+idPath(c.provider_subscription_id),'DELETE');
      await env.DB.prepare("UPDATE platform_contributions SET subscription_status='CANCELED',status='CANCELED' WHERE id=?").bind(c.id).run();
     }
     const saved=await env.DB.prepare('SELECT provider_payment_id FROM platform_contribution_payments WHERE contribution_id=?').bind(c.id).all();
     for(const p of saved.results)await syncPayment(env,c,p.provider_payment_id);
    });return json({success:true});
   }
   if(match[2]==='payment'&&req.method==='GET'){
    const p=await env.DB.prepare('SELECT * FROM platform_contribution_payments WHERE contribution_id=? AND provider_payment_id=?').bind(c.id,u.searchParams.get('id')||'').first();if(!p)throw new FinanceError('Pagamento não encontrado.',404);
    const current=await syncPayment(env,c,p.provider_payment_id);
    if(current.deleted||!['PENDING','OVERDUE'].includes(current.status))return json({status:current.status,invoice_url:safeProviderUrl(current.invoiceUrl)});
    const result={status:current.status,invoice_url:safeProviderUrl(current.invoiceUrl),boleto_url:safeProviderUrl(current.bankSlipUrl)};
    if(c.billing_type==='PIX')result.pix=await asaas(env,'/payments/'+idPath(p.provider_payment_id)+'/pixQrCode');
    else result.boleto=await asaas(env,'/payments/'+idPath(p.provider_payment_id)+'/identificationField');
    return json(result);
   }
  }
  throw new FinanceError('Rota não encontrada.',404);
 }catch(e){return json({error:e instanceof FinanceError?e.message:'Financeiro temporariamente indisponível. O aplicativo continua disponível.'},e instanceof FinanceError?e.status:503);}
}
