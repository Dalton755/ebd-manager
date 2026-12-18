import {getSession} from "./auth-preview.mjs";
import {createMetrics,recordMetrics,metricsReport} from "./bible-metrics-preview.mjs";
const books="GN EX LV NM DT JS JZ RT 1SM 2SM 1RS 2RS 1CR 2CR ED NE ET JO SL PV EC CT IS JR LM EZ DN OS JL AM OB JN MQ NA HC SF AG ZC ML MT MC LC JOA AT RM 1CO 2CO GL EF FP CL 1TS 2TS 1TM 2TM TT FM HB TG 1PE 2PE 1JO 2JO 3JO JD AP".split(" ");
const enabled={ARC:"3129f41d6c0103b0-01",ARA:"afc24de218ef6e38-01",NAA:"1368c5774fbd64c0-01"};
const versions=Object.keys(enabled);
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});

const usfm="GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV".split(" ");
const apiRoot="https://rest.api.bible/v1/";
function failure(stage,status=null,kind=null){const e=new Error(stage);e.stage=stage;e.status=status;e.kind=kind;return e;}
async function api(env,path,m){
 const key=String(env.BIBLE_API_KEY??"").trim();
 if(!key||/\s/.test(key)||!/^[\x21-\x7e]+$/.test(key))throw failure("key_format",null,"invalid_key_format");
 let url=new URL(path,apiRoot);
 for(let attempt=0;attempt<3;attempt++){
  let r;
  try{if(m)m.calls[path.startsWith("bibles?")?"catalogo":"passagem"]++;r=await fetch(url.toString(),{method:"GET",headers:{"api-key":key,Accept:"application/json","Content-Type":"text/plain"},signal:AbortSignal.timeout(18000),redirect:"manual"});}
  catch(e){throw failure("upstream_fetch",null,e?.name==="TimeoutError"||e?.name==="AbortError"?"timeout":"network_error");}
  if([301,302,303,307,308].includes(r.status)){
   const loc=r.headers.get("Location");if(!loc)throw failure("upstream_redirect",r.status,"missing_location");
   const next=new URL(loc,url);
   if(next.origin!==new URL(apiRoot).origin||!next.pathname.startsWith("/v1/"))throw failure("upstream_redirect",r.status,"unexpected_destination");
   url=next;continue;
  }
  if(!r.ok)throw failure("upstream_http",r.status);
  try{return await r.json();}catch{throw failure("upstream_json",r.status,"invalid_json");}
 }
 throw failure("upstream_redirect",null,"too_many_redirects");
}
const PASSAGE_TTL=14*86400,CATALOG_TTL=86400;
async function cacheKey(env,origin,path){
 const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(String(env.BIBLE_API_KEY??"").trim()));
 const namespace=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join("");
 return {db:namespace+"/"+path,edge:new Request(origin+"/api/bible/cache-internal/v4/"+namespace+"/"+path,{method:"GET"})};
}
function fresh(payload,validate){
 return Number.isFinite(payload?.expires)&&payload.expires>Date.now()&&validate(payload.value);
}
async function saveD1(env,key,payload){
 try{
  await env.DB.batch([
   env.DB.prepare("INSERT INTO biblia_cache(chave,conteudo,expira_em) VALUES(?,?,?) ON CONFLICT(chave) DO UPDATE SET conteudo=excluded.conteudo,expira_em=excluded.expira_em WHERE excluded.expira_em>=biblia_cache.expira_em").bind(key,JSON.stringify(payload.value),payload.expires),
   env.DB.prepare("DELETE FROM biblia_cache WHERE chave IN (SELECT chave FROM biblia_cache WHERE expira_em<=? ORDER BY expira_em LIMIT 100)").bind(Date.now())
  ]);
  return true;
 }catch{return false;}
}
// Reuse a valid source passage only if it covers every requested verse.
async function findCovered(env,prefix,start,end){
 const offset=prefix.length+1;
 const result=await env.DB.prepare(`WITH candidatos AS (
  SELECT conteudo,expira_em,substr(chave,?) AS intervalo
  FROM biblia_cache WHERE chave>=? AND chave<? AND expira_em>?
 )
 SELECT conteudo,expira_em FROM candidatos
 WHERE CAST(substr(intervalo,1,instr(intervalo,'-')-1) AS INTEGER)<=?
 AND CAST(substr(intervalo,instr(intervalo,'-')+1) AS INTEGER)>=?
 ORDER BY expira_em DESC LIMIT 20`).bind(offset,prefix,prefix+"\uffff",Date.now(),start,end).all();
 for(const row of result.results||[]){
  try{
   const payload={value:JSON.parse(row.conteudo),expires:row.expira_em};
   if(!fresh(payload,validPassage))continue;
   const numbers=new Set(payload.value.versos.map(x=>x.numero));
   let complete=true;
   for(let n=start;n<=end;n++)if(!numbers.has(n)){complete=false;break;}
   if(complete)return {value:payload.value,source:"d1_interval"};
  }catch{ /* Ignore corrupt records and continue. */ }
 }
 return null;
}
// Consultas simultâneas da mesma passagem no mesmo isolate compartilham uma única chamada à API.Bible.
const inflight=new Map();
async function cached(env,origin,path,ttl,loader,validate,range){
 const running=inflight.get(path);
 if(running)return running.then(r=>({value:r.value,source:r.source==="api"?"inflight":r.source}));
 const task=cachedOnce(env,origin,path,ttl,loader,validate,range).finally(()=>inflight.delete(path));
 inflight.set(path,task);
 return task;
}
async function cachedOnce(env,origin,path,ttl,loader,validate,range){
 const key=await cacheKey(env,origin,path);
 try{
  const row=await env.DB.prepare("SELECT conteudo,expira_em FROM biblia_cache WHERE chave=? AND expira_em>?").bind(key.db,Date.now()).first();
  if(row){
   const payload={value:JSON.parse(row.conteudo),expires:row.expira_em};
   if(fresh(payload,validate))return {value:payload.value,source:"d1"};
  }
  if(range&&range.end!==200){
   const prefix=key.db.slice(0,key.db.lastIndexOf(".")+1);
   const covered=await findCovered(env,prefix,range.start,range.end);
   if(covered)return covered;
  }
 }catch{ /* Migration not applied or temporary D1 error: use edge cache. */ }
 let store;
 try{
  store=await caches.open("ebd-bible-authorized-v4");
  const hit=await store.match(key.edge);
  if(hit){
   const payload=await hit.json();
   if(fresh(payload,validate)){
    await saveD1(env,key.db,payload);
    return {value:payload.value,source:"cache"};
   }
   await store.delete(key.edge);
  }
 }catch{ /* Edge cache may not be available in every environment. */ }
 const value=await loader();
 if(!validate(value))throw failure("cache_validation",null,"invalid_payload");
 const payload={value,expires:Date.now()+ttl*1000};
 await saveD1(env,key.db,payload);
 if(store){
  try{
   await store.put(key.edge,Response.json(payload,{headers:{"Cache-Control":"public, max-age="+ttl}}));
  }catch{ /* Storage failure must not block valid Bible reading. */ }
 }
 return {value,source:"api"};
}
const validCatalog=rows=>Array.isArray(rows)&&rows.every(r=>r&&typeof r.id==="string"&&r.language?.id==="por");
async function catalog(env,origin,m){
 return cached(env,origin,"catalog",CATALOG_TTL,async()=>{
  const result=await api(env,"bibles?language=por",m);
  if(!Array.isArray(result?.data))throw failure("catalog_shape",200,"missing_data_array");
  return result.data.filter(r=>r&&r.language?.id==="por"&&typeof r.id==="string"&&/^[a-z0-9]{16}-\d{2}$/i.test(r.id));
 },validCatalog);
}
const validPassage=value=>!!value&&typeof value.credito==="string"&&!!value.credito.trim()&&typeof value.fumsToken==="string"&&!!value.fumsToken&&Array.isArray(value.versos)&&value.versos.length>0&&value.versos.every(x=>Number.isInteger(x.numero)&&x.numero>0&&typeof x.texto==="string"&&!!x.texto.trim());
async function passageCached(env,origin,edition,idx,c,start,end,m){
 const path="passages/"+edition.id+"/"+usfm[idx]+"."+c+"."+start+"-"+end;
 return cached(env,origin,path,PASSAGE_TTL,()=>licensedPassage(env,edition,idx,c,start,end,m),validPassage,{start,end});
}
function readVerses(content,chapter){
 const groups=new Map();
 function walk(nodes,inherit){
  if(!Array.isArray(nodes))return;
  for(const node of nodes){
   if(!node||typeof node!=="object"||node.name==="verse"||node.name==="chapter"||node.name==="note")continue;
   const id=node.attrs?.verseId??inherit;
   if(node.type==="text"&&typeof node.text==="string"&&typeof id==="string"&&id.startsWith(chapter+".")){
    const n=Number(id.slice(chapter.length+1));
    if(Number.isInteger(n)&&n>0)groups.set(n,(groups.get(n)||"")+node.text);
   }
   walk(node.items,id);
  }
 }
 walk(content,null);
 return [...groups].map(([numero,texto])=>({numero,texto:texto.trim()})).filter(x=>x.texto);
}
async function licensedPassage(env,edition,idx,c,start,end,m){
 const chapter=usfm[idx]+"."+c;
 const q="?content-type=json&include-notes=false&include-titles=false&include-chapter-numbers=false&include-verse-numbers=true&fums-version=3";
 const resource=start===1&&end===200?"chapters/"+chapter:start===end?"verses/"+chapter+"."+start:"passages/"+chapter+"."+start+"-"+chapter+"."+end;
 const result=await api(env,"bibles/"+edition.id+"/"+resource+q,m);
 const data=result.data;
 if(data?.bibleId!==edition.id||typeof data.copyright!=="string"||!data.copyright.trim()||!Array.isArray(data.content))throw Error("A edição ou o conteúdo não foi confirmado pela API.Bible.");
 const versos=readVerses(data.content,chapter);
 if(!versos.length)throw Error("A API.Bible não retornou versículos numerados.");
 const token=result.meta?.fumsToken;
 if(typeof token!=="string"||!token)throw Error("A API.Bible não retornou o identificador de acompanhamento de leitura.");
 return {versos,credito:data.copyright,fumsToken:token};
}

// Avaliações (Missão 04 em diante): durante uma tentativa em andamento de avaliação com o leitor
// bloqueado (permite_biblia=0), o aluno não consulta passagens pelo aplicativo.
async function bibleLockedByAssessment(env,actor){
 try{
  const row=await env.DB.prepare("SELECT 1 AS bloqueado FROM avaliacao_tentativas t JOIN avaliacoes a ON a.id=t.avaliacao_id AND a.igreja_id=t.igreja_id WHERE t.igreja_id=? AND t.pessoa_id=? AND t.status='EM_ANDAMENTO' AND a.permite_biblia=0 AND (t.prazo_em IS NULL OR t.prazo_em>?) LIMIT 1").bind(actor.igreja_id,actor.id,new Date().toISOString()).first();
  return row?.bloqueado===1;
 }catch{return false;} // módulo de avaliações ainda não inicializado neste banco
}

export async function bible(req,env,ctx){
 let stage="request";
 const m=createMetrics();
 try{
  const pathname=new URL(req.url).pathname;
  const report=pathname==="/api/bible/metrics";
  const diagnostic=pathname==="/api/bible/status";
  if(req.method!==((diagnostic||report)?"GET":"POST"))return json({error:"Método inválido."},405);
  if(!diagnostic&&!report&&req.headers.get("Origin")!==new URL(req.url).origin)return json({error:"Origem inválida."},403);
  stage="session";
  const user=await getSession(req,env);
  if(!user)return json({error:"Sessão inválida."},401);
  stage="permissions";
  const actor=await env.DB.prepare("SELECT p.id,p.perfil,p.igreja_id FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.user_id=? AND p.ativo=1 AND p.status='ATIVO' AND i.ativa=1").bind(user.id).first();
  if(!actor)return json({error:"Acesso ainda não autorizado."},403);
  const origin=new URL(req.url).origin;
  if(report){
   if(actor.perfil!=="ADMIN")return json({error:"Acesso administrativo necessário."},403);
   try{return json(await metricsReport(env,actor,user));}catch{return json({error:"Monitoramento ainda não inicializado. Verifique a migração do D1."},503);}
  }
  if(diagnostic){
   if(actor.perfil!=="ADMIN")return json({error:"Acesso administrativo necessário."},403);
   if(!env.BIBLE_API_KEY)return json({configured:false,connected:false});
   stage="catalog";
   const {value:rows,source}=await catalog(env,origin,m);
   const result={configured:true,connected:true,total_portugues:rows.length,catalog_source:source,cache_ttl_days:14,d1_cache_ready:await env.DB.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name='biblia_cache'").first().then(r=>r?.ok===1).catch(()=>false),versions:versions.map(v=>{const found=rows.filter(r=>r.id===enabled[v]);return {codigo:v,disponivel:found.length===1,opcoes:found.map(r=>({id:r.id,nome:r.nameLocal||r.name,sigla:r.abbreviationLocal||r.abbreviation}))};})};
   if(new URL(req.url).searchParams.get("test")==="1"){
    stage="cache_test";
    const edition=rows.find(r=>r.id===enabled.ARC);
    if(!edition)return json({...result,cache_test:{error:"ARC não está disponível."}},409);
    const first=await passageCached(env,origin,edition,books.indexOf("EF"),4,7,7,m);
    const second=await passageCached(env,origin,edition,books.indexOf("EF"),4,7,7,m);
    result.cache_test={referencia:"Efésios 4:7",versao:"ARC",primeira:first.source,segunda:second.source,cache_confirmado:["d1","d1_interval","cache"].includes(second.source),d1_confirmado:["d1","d1_interval"].includes(second.source),texto_confirmado:first.value.versos.some(x=>x.numero===7)};
   }
   if(new URL(req.url).searchParams.get("intervalo")==="1"){
    stage="interval_test";
    const edition=rows.find(r=>r.id===enabled.ARC);
    if(!edition)return json({...result,interval_test:{error:"ARC não está disponível."}},409);
    const first=await passageCached(env,origin,edition,books.indexOf("EF"),4,7,9,m);
    const key=await cacheKey(env,origin,"passages/"+edition.id+"/EPH.4.8-8");
    const subset=await findCovered(env,key.db.slice(0,key.db.lastIndexOf(".")+1),8,8);
    result.interval_test={referencia_original:"Efésios 4:7-9",referencia_reutilizada:"Efésios 4:8",primeira:first.source,segunda:subset?.source??null,reuso_confirmado:!!subset,texto_confirmado:!!subset?.value.versos.some(x=>x.numero===8)};
   }
   return json(result);
  }
  if(actor.perfil==="ALUNO"&&await bibleLockedByAssessment(env,actor))return json({error:"O leitor bíblico está indisponível durante esta avaliação.",code:"biblia_bloqueada_avaliacao"},403);
  const b=await req.json().catch(()=>null), v=b?.versao, book=b?.livroCodigo, idx=books.indexOf(book), c=b?.capitulo, start=b?.versiculoInicio,end=b?.versiculoFim;
  if(!versions.includes(v)||idx<0||!Number.isInteger(c)||c<1||c>150||!Number.isInteger(start)||!Number.isInteger(end)||start<1||end>200||end<start)return json({error:"Referência ou tradução inválida."},400);
  m.reading={igreja:actor.igreja_id,versao:v,referencia:usfm[idx]+" "+c+(start===1&&end===200?"":":"+start+(start===end?"":"-"+end))};
  if(!env.BIBLE_API_KEY)return json({error:"API.Bible não configurada."},503);
  stage="catalog";
  const {value:rows}=await catalog(env,origin,m);
  const edition=rows.find(r=>r.id===enabled[v]);
  if(!edition)return json({error:"A tradução "+v+" não está autorizada no plano atual."},403);
  stage="passage";
  const {value,source}=await passageCached(env,origin,edition,idx,c,start,end,m);
  const selected=value.versos.filter(x=>x.numero>=start&&x.numero<=end).sort((a,b)=>a.numero-b.numero);
  if(!selected.length)return json({error:"Versículo não encontrado nesta edição."},404);
  m.source=source;
  return json({versao:v,credito:value.credito,versos:selected,fumsToken:value.fumsToken,provider:"API_BIBLE",source});
 }catch(e){
  const step=e?.stage||stage;
  console.error("bible_preview",step,e?.status??null,e?.kind??null);
  if(e?.status===404&&stage==="passage")return json({error:"Versículo não encontrado nesta edição."},404);
  return json({error:e?.status===429?"Limite de consultas da API.Bible atingido.":e?.status===401||e?.status===403?"A API.Bible não autorizou a consulta. Confira a chave e as licenças.":step==="key_format"?"O formato da chave API é inválido.":"Não foi possível consultar o texto bíblico.",stage:step,reason:e?.kind??null,upstream_status:e?.status??null},503);
 }finally{
  if(m.reading||m.calls.catalogo||m.calls.passagem){
   const task=recordMetrics(env,m).catch(()=>console.warn("bible_metrics_write_failed"));
   if(ctx?.waitUntil)ctx.waitUntil(task);else await task;
  }
 }
}
