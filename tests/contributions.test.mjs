import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {contributionsApi,isFinanceOwner} from '../worker/contributions-preview.mjs';
import {validDocument,validateContribution,paymentSnapshot,safeProviderUrl} from '../worker/asaas-preview.mjs';
import {financialReport,reportFilters} from '../worker/contribution-report.mjs';
const origin='https://ebd-manager-d1-preview.rochadalton00.workers.dev';
const token='a'.repeat(43),otherToken='b'.repeat(43);
function fixture(legacy=false){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
 db.exec(readFileSync(new URL('../d1/migrations/0001_core.sql',import.meta.url),'utf8'));
 db.exec(`CREATE TABLE usuarios(id TEXT PRIMARY KEY,email TEXT,nome TEXT,foto_url TEXT,created_at TEXT,ativo INTEGER);CREATE TABLE sessoes(token_hash TEXT,usuario_id TEXT,expira_em TEXT);`);
 for(const [i,t] of [[1,token],[2,otherToken]]){db.prepare('INSERT INTO usuarios VALUES (?,?,?,?,?,1)').run('u'+i,i===1?'owner@example.test':'admin@example.test','Test',null,'2026-01-01');db.prepare('INSERT INTO sessoes VALUES (?,?,?)').run(createHash('sha256').update(t).digest('base64url'),'u'+i,'2099-01-01');db.prepare("INSERT INTO pessoas(id,user_id,nome,email,perfil,status) VALUES (?,?,?,?,'ADMIN','ATIVO')").run('p'+i,'u'+i,'Test','person'+i+'@example.test');}
 for(const f of (legacy?['0011_contributions.sql']:['0011_contributions.sql','0012_contribution_operations.sql']))db.exec(readFileSync(new URL('../d1/migrations/'+f,import.meta.url),'utf8'));
 const adapter={prepare(sql){let args=[];const wrapped={bind(...a){args=a;return wrapped;},async first(){return db.prepare(sql).get(...args)||null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return {meta:{changes:Number(db.prepare(sql).run(...args).changes)}};}};return wrapped;},async batch(stmts){db.exec('BEGIN');try{const r=[];for(const s of stmts)r.push(await s.run());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const env={DB:adapter,ASAAS_API_KEY:'test-only',ASAAS_WEBHOOK_TOKEN:'webhook-test',PLATFORM_OWNER_EMAIL:'owner@example.test'};
 const payments=new Map(),customers=[],subscriptions=new Map(),calls=[];let failAfterPayment=false;
 const mock=async(url,options={})=>{assert.ok(url.startsWith('https://api-sandbox.asaas.com/v3/'));const u=new URL(url),path=u.pathname.slice(3),method=options.method||'GET',body=options.body?JSON.parse(options.body):null;calls.push({path,method,body});
  if(path==='/customers'&&method==='GET')return Response.json({data:customers.filter(c=>c.externalReference===u.searchParams.get('externalReference'))});
  if(path==='/customers'&&method==='POST'){const c={...body,id:'cus_'+(customers.length+1)};customers.push(c);return Response.json(c);}
  if(path==='/payments'&&method==='POST'){const p={...body,id:'pay_'+(payments.size+1),status:'PENDING',invoiceUrl:'https://sandbox.asaas.com/i/test',bankSlipUrl:'https://sandbox.asaas.com/b/pdf',netValue:body.value-0.5};payments.set(p.id,p);if(failAfterPayment)throw new Error('Simulated network loss after commit');return Response.json(p);}
  if(path==='/payments'&&method==='GET')return Response.json({data:[...payments.values()].filter(p=>p.externalReference===u.searchParams.get('externalReference')),hasMore:false});
  if(path==='/subscriptions'&&method==='GET')return Response.json({data:[...subscriptions.values()].filter(p=>p.externalReference===u.searchParams.get('externalReference'))});
  if(path==='/subscriptions'&&method==='POST'){const s={...body,id:'sub_'+(subscriptions.size+1),status:'ACTIVE'};subscriptions.set(s.id,s);const p={...body,id:'pay_'+(payments.size+1),subscription:s.id,status:'PENDING',dueDate:body.nextDueDate,netValue:body.value-0.5};payments.set(p.id,p);return Response.json(s);}
  const sm=path.match(/^\/subscriptions\/([^/]+)(\/payments)?$/);if(sm){const s=subscriptions.get(sm[1]);if(sm[2])return Response.json({data:[...payments.values()].filter(p=>p.subscription===s.id&&!p.deleted),hasMore:false});if(method==='DELETE'){s.deleted=true;for(const p of payments.values())if(p.subscription===s.id&&['PENDING','OVERDUE'].includes(p.status))p.deleted=true;return Response.json({deleted:true});}return Response.json(s);}
  const pm=path.match(/^\/payments\/([^/]+)(\/.*)?$/);if(pm){if(pm[2]==='/pixQrCode')return Response.json({encodedImage:'dGVzdA==',payload:'test-qr',expirationDate:'2026-12-30'});if(pm[2]==='/identificationField')return Response.json({identificationField:'000-test'});return Response.json(payments.get(pm[1]));}
  throw new Error('Unexpected provider route: '+path);
 };
 const req=(path='',method='GET',body,opts={})=>new Request(origin+'/api/contributions'+path,{method,headers:{Cookie:'__Host-ebd_session='+(opts.token||token),Origin:opts.origin||origin,'Content-Type':'application/json','Idempotency-Key':opts.key||'request-test-key-00001',...opts.headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const api=(...args)=>contributionsApi(req(...args),env);
 return {db,env,api,req,mock,payments,subscriptions,customers,calls,setFail:()=>{failAfterPayment=true;}};
}
const body={amount_cents:1000,frequency:'ONCE',billing_type:'PIX',name:'Test Sandbox',document:'52998224725'};
test('validates money, modality and document; provider URLs cannot inject scripts',()=>{
 assert.ok(validDocument(body.document));assert.ok(validDocument('11222333000181'));assert.equal(validDocument('11111111111'),false);assert.equal(validDocument('52998224726'),false);
 for(const n of [0,499,500.5,NaN,Infinity,5000001,'1000'])assert.throws(()=>validateContribution({...body,amount_cents:n}));
 assert.equal(validateContribution({...body,amount_cents:500}).amount_cents,500);assert.throws(()=>validateContribution({...body,frequency:'AUTO'}));assert.equal(safeProviderUrl('javascript:alert(1)'),null);assert.equal(safeProviderUrl('https://asaas.com.evil.test/'),null);
});
test('confirmed is not settled; partial/full refunds and chargebacks are conservative',()=>{
 assert.equal(paymentSnapshot({value:10,status:'CONFIRMED'}).status,'PENDING');assert.equal(paymentSnapshot({value:10,status:'RECEIVED'}).status,'CONFIRMED');assert.equal(paymentSnapshot({value:10,status:'REFUNDED'}).refunded,1000);assert.equal(paymentSnapshot({value:10,status:'RECEIVED',refunds:[{status:'DONE',value:3}]}).refunded,300);assert.equal(paymentSnapshot({value:10,status:'CHARGEBACK_REQUESTED'}).status,'PENDING');
});
test('authentication, CSRF, owner-only admin, and absent configuration fail closed',async()=>{
 const f=fixture();assert.equal((await contributionsApi(new Request(origin+'/api/contributions'),f.env)).status,401);
 assert.equal((await f.api('','POST',body,{origin:'https://evil.test'})).status,403);
 assert.equal((await f.api('/admin','GET',undefined,{token:otherToken})).status,403);
 assert.equal(isFinanceOwner({email:'owner@example.test'},{}),false);
 assert.equal((await f.api('/webhook','POST',{id:'e',event:'PAYMENT_RECEIVED',payment:{id:'p'}})).status,401);
 assert.equal((await f.api('','POST',{...body,amount_cents:1})).status,400);
 assert.equal((await f.api('/admin?from=2026-02-30')).status,400);
 assert.throws(()=>reportFilters(new URLSearchParams("status=' OR 1=1 --")));
 f.db.close();
});
test('unique Pix -> QR -> received webhook -> ledger; duplicates/out-of-order events/refunds',async(t)=>{
 const f=fixture();t.mock.method(globalThis,'fetch',f.mock);
 const created=await f.api('','POST',body);assert.equal(created.status,201);const c=await created.json();
 const repeated=await f.api('','POST',body);assert.equal((await repeated.json()).id,c.id);assert.equal(f.payments.size,1);assert.equal(f.customers.length,1);
 const p=[...f.payments.values()][0];assert.equal((await f.api('/'+c.id+'/payment?id='+p.id)).status,200);
 assert.equal((await f.api('/'+c.id+'/payment?id='+p.id,'GET',undefined,{token:otherToken})).status,404);
 assert.equal((await financialReport(f.env,new URLSearchParams())).totals.received_cents,0);
 const hook=async(id,event='PAYMENT_RECEIVED')=>f.api('/webhook','POST',{id,event,payment:{...p,status:'PENDING'}},{headers:{'asaas-access-token':'webhook-test'}});
 p.status='RECEIVED';p.paymentDate=new Date().toISOString().slice(0,10);
 assert.equal((await hook('evt1')).status,200);assert.equal((await (await hook('evt1')).json()).duplicate,true);
 let r=await financialReport(f.env,new URLSearchParams());assert.equal(r.totals.received_cents,1000);assert.equal(r.totals.known_net_cents,950);assert.equal(r.totals.contributors,1);assert.equal(r.totals.month_cents,1000);assert.equal(r.totals.year_cents,1000);
 assert.equal((await hook('evt-old','PAYMENT_CREATED')).status,200);assert.equal(f.db.prepare('SELECT status FROM platform_contribution_payments').get().status,'CONFIRMED');
 p.refunds=[{status:'DONE',value:3}];await hook('evt-partial','PAYMENT_PARTIALLY_REFUNDED');r=await financialReport(f.env,new URLSearchParams());assert.equal(r.totals.received_cents,700);assert.equal(r.totals.net_unavailable_count,1);
 p.status='REFUNDED';await hook('evt-refund','PAYMENT_REFUNDED');assert.equal((await financialReport(f.env,new URLSearchParams())).totals.received_cents,0);assert.equal(f.db.prepare('SELECT count(*) n FROM platform_contribution_payments').get().n,1);f.db.close();
});
test('uncertain POST never repeats; reconciliation recovers original payment',async(t)=>{
 const f=fixture();t.mock.method(globalThis,'fetch',f.mock);f.setFail();
 assert.equal((await f.api('','POST',body)).status,503);assert.equal(f.payments.size,1);
 assert.equal((await f.api('','POST',body,{key:'another-request-00002'})).status,409);
 assert.equal((await f.api('','POST',body)).status,201);assert.equal(f.payments.size,1);assert.equal(f.calls.filter(c=>c.path==='/payments'&&c.method==='POST').length,1);
 assert.equal(f.db.prepare('SELECT creation_state FROM platform_contributions').get().creation_state,'READY');f.db.close();
});
test('monthly boleto, future payment webhook, cancellation preserves paid history and customer reuse',async(t)=>{
 const f=fixture();t.mock.method(globalThis,'fetch',f.mock);
 const res=await f.api('','POST',{...body,frequency:'MONTHLY',billing_type:'BOLETO'});assert.equal(res.status,201);const c=await res.json();const p=[...f.payments.values()][0];
 assert.equal(f.calls.find(c=>c.path==='/subscriptions'&&c.method==='POST').body.pixAutomaticAuthorizationMode,'DISABLED');
 assert.equal((await (await f.api('/'+c.id+'/payment?id='+p.id)).json()).boleto.identificationField,'000-test');
 p.status='RECEIVED';p.paymentDate='2026-12-06';const next={...p,id:'pay_next',status:'PENDING',paymentDate:null,dueDate:'2027-01-06'};f.payments.set(next.id,next);
 assert.equal((await f.api('/webhook','POST',{id:'evt-new-cycle',event:'PAYMENT_CREATED',payment:next},{headers:{'asaas-access-token':'webhook-test'}})).status,200);
 assert.equal((await f.api('/'+c.id+'/cancel','POST')).status,200);
 const ledger=f.db.prepare('SELECT provider_payment_id,status FROM platform_contribution_payments ORDER BY provider_payment_id').all();assert.equal(ledger.length,2);assert.equal(ledger[0].status,'CONFIRMED');assert.equal(ledger[1].status,'CANCELED');
 assert.equal((await f.api('/'+c.id+'/cancel','POST')).status,200);
 assert.equal((await f.api('','POST',body,{key:'new-once-key-00002'})).status,201);assert.equal(f.customers.length,1);
 const r=await financialReport(f.env,new URLSearchParams());assert.equal(r.totals.canceled_subscriptions,1);assert.equal(r.totals.estimated_mrr_cents,0);f.db.close();
});
test('migrations retain original rows and enforce request uniqueness and foreign keys',()=>{
 const f=fixture();assert.throws(()=>f.db.prepare("INSERT INTO platform_contributions(id,pessoa_id,amount_cents,frequency,billing_type) VALUES ('bad','missing',500,'ONCE','PIX')").run());
 assert.equal(f.db.prepare("PRAGMA foreign_key_check").all().length,0);assert.equal(f.db.prepare("SELECT COUNT(*) n FROM pessoas").get().n,2);f.db.close();
});
test('concurrent submissions create a single provider charge and reject payload reuse',async(t)=>{
 const f=fixture();let release,entered;
 const gate=new Promise(resolve=>{release=resolve;}),started=new Promise(resolve=>{entered=resolve;});
 t.mock.method(globalThis,'fetch',async(url,options)=>{if(url.endsWith('/payments')&&options.method==='POST'){entered();await gate;}return f.mock(url,options);});
 const first=f.api('','POST',body);await started;
 assert.equal((await f.api('','POST',body)).status,409);release();assert.equal((await first).status,201);assert.equal(f.payments.size,1);
 assert.equal((await f.api('','POST',{...body,amount_cents:2000})).status,409);f.db.close();
});
test('provider outages do not consume events; retry succeeds; forged customer does not alter ledger',async(t)=>{
 const f=fixture();let offline=false;
 t.mock.method(globalThis,'fetch',async(...args)=>{if(offline)throw new Error('offline');return f.mock(...args);});
 await f.api('','POST',body);const p=[...f.payments.values()][0];p.status='RECEIVED';p.paymentDate='2026-12-06';
 const hook=()=>f.api('/webhook','POST',{id:'retry-event',event:'PAYMENT_RECEIVED',payment:p},{headers:{'asaas-access-token':'webhook-test'}});
 offline=true;assert.equal((await hook()).status,503);assert.equal(f.db.prepare('SELECT processed_at FROM platform_contribution_events').get().processed_at,null);
 offline=false;p.customer='wrong-customer';assert.equal((await hook()).status,409);assert.equal(f.db.prepare('SELECT status FROM platform_contribution_payments').get().status,'PENDING');
 p.customer=f.customers[0].id;assert.equal((await hook()).status,200);assert.ok(f.db.prepare('SELECT processed_at FROM platform_contribution_events').get().processed_at);f.db.close();
});
test('webhook setup is owner-only and never returns the private token',async(t)=>{
 const f=fixture();const hooks=[];t.mock.method(globalThis,'fetch',async(url,options)=>{const u=new URL(url);if(u.pathname==='/v3/webhooks'&&options.method==='GET')return Response.json({data:hooks});if(u.pathname==='/v3/webhooks'&&options.method==='POST'){hooks.push({...JSON.parse(options.body),id:'hook1'});return Response.json(hooks[0]);}if(u.pathname==='/v3/webhooks/hook1'&&options.method==='PUT')return Response.json(hooks[0]);throw new Error('Unexpected');});
 assert.equal((await f.api('/admin/setup-webhook','POST',undefined,{token:otherToken})).status,403);
 let r=await f.api('/admin/setup-webhook','POST');assert.equal(r.status,200);assert.equal((await r.text()).includes('webhook-test'),false);
 r=await f.api('/admin/setup-webhook','POST');assert.equal(r.status,200);assert.equal(hooks.length,1);f.db.close();
});
test('automatic financial migrations are repeatable and preserve existing contribution records',async()=>{
 const {ensureContributionSchema}=await import('../worker/contribution-migrations.mjs');
 const f=fixture(true);f.db.prepare("INSERT INTO platform_contributions(id,pessoa_id,amount_cents,frequency,billing_type) VALUES ('preserved','p1',500,'ONCE','PIX')").run();
 await ensureContributionSchema(f.env);await ensureContributionSchema(f.env);
 assert.equal(f.db.prepare('SELECT id FROM platform_contributions').get().id,'preserved');
 assert.deepEqual(f.db.prepare('SELECT name FROM d1_migrations ORDER BY name').all().map(r=>r.name),['0011_contributions.sql','0012_contribution_operations.sql']);
 assert.equal(f.db.prepare('PRAGMA foreign_key_check').all().length,0);f.db.close();
});
test('financial owner may reuse explicitly configured existing platform owner; never church role',()=>{
 assert.equal(isFinanceOwner({email:'owner@example.test'},{BIBLE_METRICS_ADMIN_EMAIL:'owner@example.test'}),true);
 assert.equal(isFinanceOwner({email:'admin@example.test',perfil:'ADMIN'},{BIBLE_METRICS_ADMIN_EMAIL:'owner@example.test'}),false);
});
