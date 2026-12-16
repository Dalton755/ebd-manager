// Testes de contrato da integração EBD Manager ↔ Igreja ADVE (Missão 08.2 da Igreja ADVE).
// Banco: migrations reais do EBD (d1/migrations) num SQLite em memória, com dados sintéticos.
// A "ADVE" é simulada com a mesma implementação de referência do protocolo: prova o contrato,
// não substitui o teste real entre homologações.
import {test} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readdirSync,readFileSync} from "node:fs";
import {adveInbound,adveApi,subjectFor} from "../worker/adve-integration.mjs";
import {sign,verify,signResponse,verifyResponse,newNonce,sha256Hex} from "../worker/nethanel-sig.mjs";

const KEY="k".repeat(40);
const ORIGIN="https://ebd-hml.exemplo.dev";
const sessionToken="T".repeat(43);
function d1(){
 const db=new DatabaseSync(":memory:");
 for(const f of readdirSync(new URL("../d1/migrations/",import.meta.url)).filter(f=>f.endsWith(".sql")).sort())db.exec(readFileSync(new URL("../d1/migrations/"+f,import.meta.url),"utf8"));
 // usuarios/sessoes são anteriores às migrations versionadas (mesmo esquema usado em contributions.test.mjs).
 db.exec("CREATE TABLE IF NOT EXISTS usuarios(id TEXT PRIMARY KEY,email TEXT,nome TEXT,foto_url TEXT,created_at TEXT,ativo INTEGER DEFAULT 1);CREATE TABLE IF NOT EXISTS sessoes(token_hash TEXT,usuario_id TEXT,expira_em TEXT);");
 const stmt=sql=>{let args=[];const s={bind:(...a)=>{args=a;return s},first:async()=>db.prepare(sql).get(...args)??null,all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>{const r=db.prepare(sql).run(...args);return {meta:{changes:Number(r.changes)}}}};return s};
 return {raw:db,prepare:stmt,batch:async list=>{for(const s of list)await s.run()}};
}
const day=n=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo"}).format(new Date(Date.now()+n*86400000));
async function seed(DB){
 const x=(sql,...a)=>DB.raw.prepare(sql).run(...a);
 x("INSERT INTO igrejas(id,nome) VALUES('ig1','Igreja Sintética'),('ig2','Outra Igreja')");
 x("INSERT INTO classes(id,igreja_id,nome,codigo_acesso) VALUES('c1','ig1','Jovens','11111111'),('c2','ig2','Adultos','22222222')");
 x("INSERT INTO usuarios(id,email,nome) VALUES('u1','aluna@exemplo.dev','Aluna Teste'),('u2','outra@exemplo.dev','Outra Pessoa')");
 x("INSERT INTO pessoas(id,user_id,igreja_id,classe_id,nome,email,perfil,status) VALUES('p1','u1','ig1','c1','Aluna Teste Sintética','aluna@exemplo.dev','ALUNO','ATIVO'),('p2',NULL,'ig1','c1','Colega Sintético','colega@exemplo.dev','ALUNO','ATIVO'),('prof',NULL,'ig1',NULL,'Professor Fictício da Silva','prof@exemplo.dev','PROFESSOR','ATIVO'),('p9','u2','ig2','c2','Outra Pessoa','outra2@exemplo.dev','ALUNO','ATIVO')");
 x("INSERT INTO trimestres(id,igreja_id,numero,ano,tema,ativo) VALUES('t1','ig1',4,2026,'Fé e obras',1)");
 x("INSERT INTO aulas(id,trimestre_id,classe_id,numero,titulo,data,hora_inicio,hora_fim,professor_id,link_drive) VALUES('a1','t1','c1',1,'Aula passada 1',?,'09:00','10:00','prof','https://drive.exemplo.dev/a1'),('a2','t1','c1',2,'Aula passada 2',?,'09:00','10:00','prof',NULL),('a3','t1','c1',3,'Próxima aula',?,'09:00','10:00','prof','https://drive.exemplo.dev/a3')",day(-14),day(-7),day(3));
 x("INSERT INTO presencas(id,igreja_id,pessoa_id,aula_id,data,tipo_registro,status_validacao) VALUES('r1','ig1','p1','a1',?,'CHAMADA','VALIDADO'),('r2','ig1','p2','a1',?,'CHAMADA','VALIDADO'),('r3','ig1','p2','a2',?,'CHAMADA','VALIDADO')",day(-14),day(-14),day(-7));
 x("INSERT INTO sessoes(token_hash,usuario_id,expira_em) VALUES(?,?,?)",await b64sha(sessionToken),"u1","2999-01-01T00:00:00Z");
}
async function b64sha(s){const d=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));return btoa(String.fromCharCode(...d)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");}
async function env(){const DB=d1();await seed(DB);return {DB,ADVE_BASE_URL:"https://adve-hml.exemplo.dev",ADVE_SERVICE_ID:"igreja-adve-hml",EBD_SERVICE_ID:"ebd-manager-hml",ADVE_IGREJA_ID:"ig1",ADVE_KEY_A:KEY,EBD_PUBLIC_URL:ORIGIN};}

async function fromAdve(e,method,path,body,o={}){
 const raw=body===undefined?"":JSON.stringify(body);
 const h=await sign({service:o.service??"igreja-adve-hml",keyId:"A",secret:o.key??KEY,method,pathAndQuery:path,body:raw,...(o.nonce?{nonce:o.nonce}:{})});
 const req=new Request(ORIGIN+path,{method,headers:{...h,...(o.cookie?{Cookie:o.cookie}:{}),...(raw?{"Content-Type":"application/json"}:{})},...(raw?{body:raw}:{})});
 const res=await adveInbound(req,e,new URL(req.url));const text=await res.text();
 return {res,text,data:text?JSON.parse(text):null,signed:await verifyResponse(res,text,{secret:KEY,keyId:"A",expectedService:"ebd-manager-hml",nonce:h["X-Nethanel-Nonce"],pathAndQuery:path}),nonce:h["X-Nethanel-Nonce"]};
}
const asUser=(e,method,path,body,o={})=>adveApi(new Request(ORIGIN+path,{method,headers:{Cookie:"__Host-ebd_session="+(o.token??sessionToken),...(method!=="GET"?{Origin:o.origin??ORIGIN,"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})}),e,new URL(ORIGIN+path));

/** ADVE falsa: confirma o código uma única vez e assina a resposta, como a ADVE real. */
function fakeAdve(state){
 return async(input,init)=>{
  const url=new URL(input instanceof Request?input.url:String(input));const body=init.body??"";
  const req=new Request(url,{method:init.method,headers:init.headers,...(body?{body}:{})});
  const v=await verify(req,{secrets:{A:KEY},expectedService:"ebd-manager-hml",claimNonce:async()=>true});
  if(!v.ok)return new Response('{"error":"nao_autorizado"}',{status:401});
  const b=JSON.parse(v.body||"{}");let out,status=200;
  if(url.pathname.endsWith("/links/confirm")){if(b.code===state.code&&!state.used){state.used=true;state.subject=b.subject;out={ok:true,linkId:"l1",scopes:["ebd.class","ebd.attendance"],displayName:"Aluna T."};}else{status=400;out={error:"codigo_invalido"};}}
  else if(url.pathname.endsWith("/links/revoke")){state.revoked=b.subject;out={ok:true};}
  else{status=404;out={error:"nao_encontrado"};}
  const text=JSON.stringify(out);
  const headers=await signResponse({service:"igreja-adve-hml",keyId:"A",secret:KEY,nonce:v.nonce,pathAndQuery:url.pathname+url.search,body:text});
  return new Response(text,{status,headers:{"Content-Type":"application/json",...headers}});
 };
}

test("sem configuração tudo responde 503 e o restante do EBD não é afetado", async()=>{
 const e={DB:d1()};
 assert.equal((await adveInbound(new Request(ORIGIN+"/api/integrations/adve/v1/health"),e,new URL(ORIGIN+"/api/integrations/adve/v1/health"))).status,503);
 assert.equal((await adveApi(new Request(ORIGIN+"/api/adve/status"),e,new URL(ORIGIN+"/api/adve/status"))).status,503);
});

test("saúde: assinatura, resposta assinada, replay, serviço errado, chave errada e cookie recusados", async()=>{
 const e=await env();const path="/api/integrations/adve/v1/health";const nonce=newNonce();
 const ok=await fromAdve(e,"GET",path,undefined,{nonce});
 assert.equal(ok.res.status,200);assert.equal(ok.signed,true);assert.equal(ok.data.service,"ebd-manager-hml");
 assert.equal((await fromAdve(e,"GET",path,undefined,{nonce})).res.status,401,"replay");
 assert.equal((await fromAdve(e,"GET",path,undefined,{service:"kerygma-hml"})).res.status,401);
 assert.equal((await fromAdve(e,"GET",path,undefined,{key:"z".repeat(40)})).res.status,401);
 assert.equal((await fromAdve(e,"GET",path,undefined,{cookie:"__Host-ebd_session=x"})).res.status,401);
 const unsigned=await adveInbound(new Request(ORIGIN+path),e,new URL(ORIGIN+path));
 assert.equal(unsigned.status,401);
});

test("vinculação: código da ADVE, uso único, identificador opaco, aluno só vê a si mesmo, desvínculo", async()=>{
 const e=await env();const state={code:"ABCD2345"};const orig=globalThis.fetch;globalThis.fetch=fakeAdve(state);
 try{
  assert.equal((await asUser(e,"POST","/api/adve/link",{code:"ABCD2345"},{origin:"https://malicioso.dev"})).status,403,"CSRF");
  assert.equal((await asUser(e,"GET","/api/adve/status",null,{token:"X".repeat(43)})).status,401);
  assert.equal((await asUser(e,"POST","/api/adve/link",{code:"curto"})).status,400);
  const r=await asUser(e,"POST","/api/adve/link",{code:"abcd2345"});
  assert.equal(r.status,200);const body=await r.json();assert.deepEqual(body.scopes,["ebd.class","ebd.attendance"]);
  assert.equal(state.subject,await subjectFor("p1"));assert.match(state.subject,/^ebd_[0-9a-f]{40}$/);
  assert.ok(!state.subject.includes("p1")&&!JSON.stringify(state).includes("aluna@"),"nada de ID interno ou e-mail");
  assert.equal((await asUser(e,"POST","/api/adve/link",{code:"ABCD2345"})).status,409,"já vinculado");
  const st=await (await asUser(e,"GET","/api/adve/status")).json();assert.equal(st.linked,true);

  const s=await fromAdve(e,"GET",`/api/integrations/adve/v1/students/${state.subject}?include=class,attendance`);
  assert.equal(s.res.status,200);assert.equal(s.signed,true);
  assert.equal(s.data.class.name,"Jovens");assert.equal(s.data.class.teacher,"Professor Fictício");assert.equal(s.data.class.schedule,"09:00 às 10:00");
  assert.equal(s.data.nextLesson.title,"Próxima aula");assert.equal(s.data.nextLesson.materialUrl,"https://drive.exemplo.dev/a3");
  assert.match(s.data.quarter.name,/4º trimestre de 2026 — Fé e obras/);
  assert.deepEqual(s.data.attendance,[{date:day(-7),present:false},{date:day(-14),present:true}],"só a presença da própria aluna");
  assert.equal(s.data.grades,null,"EBD Manager não tem notas");
  assert.ok(!s.text.includes("Colega")&&!s.text.includes("@"),"sem dados de colegas nem e-mail");
  const noAtt=await fromAdve(e,"GET",`/api/integrations/adve/v1/students/${state.subject}?include=class`);
  assert.equal(noAtt.data.attendance,null,"sem consentimento de presença, não envia");
  const other=await fromAdve(e,"GET",`/api/integrations/adve/v1/students/${await subjectFor("p2")}?include=class,attendance`);
  assert.equal(other.res.status,404,"quem não vinculou não é servido");
  assert.equal((await fromAdve(e,"GET","/api/integrations/adve/v1/students/p1")).res.status,400);

  const u=await asUser(e,"POST","/api/adve/unlink",{});assert.equal(u.status,200);assert.equal(state.revoked,state.subject);
  assert.equal((await fromAdve(e,"GET",`/api/integrations/adve/v1/students/${state.subject}`)).res.status,404);
  assert.equal(e.DB.raw.prepare("SELECT COUNT(*) n FROM presencas").get().n,3,"desvínculo não apaga registro oficial");
  state.used=false;assert.equal((await asUser(e,"POST","/api/adve/link",{code:"ABCD2345"})).status,200,"pode vincular de novo com código novo");
 }finally{globalThis.fetch=orig;}
});

test("desvínculo pedido pela ADVE e pessoa de outra igreja não vincula", async()=>{
 const e=await env();const sub=await subjectFor("p1");
 e.DB.raw.prepare("INSERT INTO adve_vinculos VALUES('p1',?,'[]','2026-12-16T00:00:00Z')").run(sub);
 const r=await fromAdve(e,"POST","/api/integrations/adve/v1/links/revoked",{subject:sub});
 assert.equal(r.res.status,200);assert.equal(r.data.removed,true);assert.equal(r.signed,true);
 assert.equal((await fromAdve(e,"POST","/api/integrations/adve/v1/links/revoked",{subject:"x"})).res.status,400);
 e.DB.raw.prepare("INSERT INTO sessoes(token_hash,usuario_id,expira_em) VALUES(?,?,?)").run(await b64sha("U".repeat(43)),"u2","2999-01-01T00:00:00Z");
 assert.equal((await asUser(e,"GET","/api/adve/status",null,{token:"U".repeat(43)})).status,403);
});

test("resumo da superintendência: só agregados e escala, sem dados individuais", async()=>{
 const e=await env();
 const r=await fromAdve(e,"GET","/api/integrations/adve/v1/summary");
 assert.equal(r.res.status,200);assert.equal(r.signed,true);
 assert.equal(r.data.classes,1);assert.equal(r.data.students,2);
 assert.equal(r.data.attendanceRate,0.75,"3 presenças validadas de 4 esperadas");
 assert.deepEqual(r.data.upcoming,[{date:day(3),className:"Jovens",teacher:"Professor Fictício",title:"Próxima aula"}]);
 assert.ok(!r.text.includes("Aluna")&&!r.text.includes("Colega")&&!r.text.includes("@"));
 assert.equal(r.data.appUrl,ORIGIN);
});

test("indisponibilidade da ADVE: vincular falha de forma limpa, desvincular local continua", async()=>{
 const e=await env();const orig=globalThis.fetch;
 globalThis.fetch=async()=>{throw new TypeError("network");};
 try{
  assert.equal((await asUser(e,"POST","/api/adve/link",{code:"ABCD2345"})).status,503);
  e.DB.raw.prepare("INSERT INTO adve_vinculos VALUES('p1',?,'[]','2026-12-16T00:00:00Z')").run(await subjectFor("p1"));
  const u=await asUser(e,"POST","/api/adve/unlink",{});assert.equal(u.status,200);assert.equal((await u.json()).remote,false);
  globalThis.fetch=async()=>new Response('{"ok":true,"scopes":["ebd.class"]}',{status:200});
  assert.equal((await asUser(e,"POST","/api/adve/link",{code:"ABCD2345"})).status,400,"resposta sem assinatura é recusada");
 }finally{globalThis.fetch=orig;}
});
void sha256Hex;

test("homologação: origem configurável só aceita https; produção continua igual sem a variável", async()=>{
 const {originOf}=await import("../worker/auth-preview.mjs");
 assert.equal(originOf({}),"https://ebd.nethanel.com.br");
 assert.equal(originOf({APP_ORIGIN:"https://ebd-manager-hml.nethanel-preview.workers.dev"}),"https://ebd-manager-hml.nethanel-preview.workers.dev");
 assert.equal(originOf({APP_ORIGIN:"http://inseguro.dev"}),"https://ebd.nethanel.com.br");
 assert.equal(originOf({APP_ORIGIN:"https://x.dev/caminho"}),"https://ebd.nethanel.com.br");
});

test("homologação: esquema de login, migrations e dados sintéticos carregam juntos e são idempotentes", async()=>{
 const db=new DatabaseSync(":memory:");
 const read=f=>readFileSync(new URL("../"+f,import.meta.url),"utf8");
 db.exec(read("d1/hml/0000_auth_bootstrap.sql"));
 for(const f of readdirSync(new URL("../d1/migrations/",import.meta.url)).filter(f=>f.endsWith(".sql")).sort())db.exec(read("d1/migrations/"+f));
 db.exec(read("d1/hml/seed-sintetico.sql"));db.exec(read("d1/hml/seed-sintetico.sql"));
 assert.equal(db.prepare("SELECT COUNT(*) n FROM igrejas").get().n,2);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM pessoas WHERE email NOT LIKE '%@exemplo.invalid'").get().n,0,"só e-mails fictícios");
 assert.equal(db.prepare("SELECT COUNT(*) n FROM aulas WHERE data>=date('now')").get().n,3);
});
