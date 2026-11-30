import {getSession} from "./auth-preview.mjs";
const books="GN EX LV NM DT JS JZ RT 1SM 2SM 1RS 2RS 1CR 2CR ED NE ET JO SL PV EC CT IS JR LM EZ DN OS JL AM OB JN MQ NA HC SF AG ZC ML MT MC LC JOA AT RM 1CO 2CO GL EF FP CL 1TS 2TS 1TM 2TM TT FM HB TG 1PE 2PE 1JO 2JO 3JO JD AP".split(" ");
const enabled={ARC:"3129f41d6c0103b0-01",ARA:"afc24de218ef6e38-01",NAA:"1368c5774fbd64c0-01"};
const versions=Object.keys(enabled);
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});

const usfm="GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV".split(" ");
const apiRoot="https://rest.api.bible/v1/";
function failure(stage,status=null,kind=null){const e=new Error(stage);e.stage=stage;e.status=status;e.kind=kind;return e;}
async function api(env,path){
 const key=String(env.BIBLE_API_KEY??"").trim();
 if(!key||/\s/.test(key)||!/^[\x21-\x7e]+$/.test(key))throw failure("key_format",null,"invalid_key_format");
 let url=new URL(path,apiRoot);
 for(let attempt=0;attempt<3;attempt++){
  let r;
  try{r=await fetch(url.toString(),{method:"GET",headers:{"api-key":key,Accept:"application/json","Content-Type":"text/plain"},signal:AbortSignal.timeout(18000),redirect:"manual"});}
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
const PASSAGE_TTL=7*86400,CATALOG_TTL=86400;
async function cacheKey(env,origin,path){
 const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(String(env.BIBLE_API_KEY??"").trim()));
 const namespace=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join("");
 return new Request(origin+"/api/bible/cache-internal/v4/"+namespace+"/"+path,{method:"GET"});
}
async function cached(env,origin,path,ttl,loader,validate){
 let store,key;
 try{
  store=await caches.open("ebd-bible-authorized-v4");
  key=await cacheKey(env,origin,path);
  const hit=await store.match(key);
  if(hit){
   const payload=await hit.json();
   if(Number.isFinite(payload?.expires)&&payload.expires>Date.now()&&validate(payload.value))return {value:payload.value,source:"cache"};
   await store.delete(key);
  }
 }catch{ /* Cache unavailable: preserve normal API behavior. */ }
 const value=await loader();
 if(!validate(value))throw failure("cache_validation",null,"invalid_payload");
 if(store&&key){
  try{
   await store.put(key,Response.json({value,expires:Date.now()+ttl*1000},{headers:{"Cache-Control":"public, max-age="+ttl}}));
  }catch{ /* A cache failure must not block Bible reading. */ }
 }
 return {value,source:"api"};
}
const validCatalog=rows=>Array.isArray(rows)&&rows.every(r=>r&&typeof r.id==="string"&&r.language?.id==="por");
async function catalog(env,origin){
 return cached(env,origin,"catalog",CATALOG_TTL,async()=>{
  const result=await api(env,"bibles?language=por");
  if(!Array.isArray(result?.data))throw failure("catalog_shape",200,"missing_data_array");
  return result.data.filter(r=>r&&r.language?.id==="por"&&typeof r.id==="string"&&/^[a-z0-9]{16}-\d{2}$/i.test(r.id));
 },validCatalog);
}
const validPassage=value=>!!value&&typeof value.credito==="string"&&!!value.credito.trim()&&typeof value.fumsToken==="string"&&!!value.fumsToken&&Array.isArray(value.versos)&&value.versos.length>0&&value.versos.every(x=>Number.isInteger(x.numero)&&x.numero>0&&typeof x.texto==="string"&&!!x.texto.trim());
async function passageCached(env,origin,edition,idx,c,start,end){
 const path="passages/"+edition.id+"/"+usfm[idx]+"."+c+"."+start+"-"+end;
 return cached(env,origin,path,PASSAGE_TTL,()=>licensedPassage(env,edition,idx,c,start,end),validPassage);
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
async function licensedPassage(env,edition,idx,c,start,end){
 const chapter=usfm[idx]+"."+c;
 const q="?content-type=json&include-notes=false&include-titles=false&include-chapter-numbers=false&include-verse-numbers=true&fums-version=3";
 const resource=start===1&&end===200?"chapters/"+chapter:start===end?"verses/"+chapter+"."+start:"passages/"+chapter+"."+start+"-"+chapter+"."+end;
 const result=await api(env,"bibles/"+edition.id+"/"+resource+q);
 const data=result.data;
 if(data?.bibleId!==edition.id||typeof data.copyright!=="string"||!data.copyright.trim()||!Array.isArray(data.content))throw Error("A edição ou o conteúdo não foi confirmado pela API.Bible.");
 const versos=readVerses(data.content,chapter);
 if(!versos.length)throw Error("A API.Bible não retornou versículos numerados.");
 const token=result.meta?.fumsToken;
 if(typeof token!=="string"||!token)throw Error("A API.Bible não retornou o identificador de acompanhamento de leitura.");
 return {versos,credito:data.copyright,fumsToken:token};
}

export async function bible(req,env){
 let stage="request";
 try{
  const diagnostic=new URL(req.url).pathname==="/api/bible/status";
  if(req.method!==(diagnostic?"GET":"POST"))return json({error:"Método inválido."},405);
  if(!diagnostic&&req.headers.get("Origin")!==new URL(req.url).origin)return json({error:"Origem inválida."},403);
  stage="session";
  const user=await getSession(req,env);
  if(!user)return json({error:"Sessão inválida."},401);
  stage="permissions";
  const actor=await env.DB.prepare("SELECT p.id,p.perfil FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.user_id=? AND p.ativo=1 AND p.status='ATIVO' AND i.ativa=1").bind(user.id).first();
  if(!actor)return json({error:"Acesso ainda não autorizado."},403);
  const origin=new URL(req.url).origin;
  if(diagnostic){
   if(actor.perfil!=="ADMIN")return json({error:"Acesso administrativo necessário."},403);
   if(!env.BIBLE_API_KEY)return json({configured:false,connected:false});
   stage="catalog";
   const {value:rows,source}=await catalog(env,origin);
   const result={configured:true,connected:true,total_portugues:rows.length,catalog_source:source,cache_ttl_days:7,versions:versions.map(v=>{const found=rows.filter(r=>r.id===enabled[v]);return {codigo:v,disponivel:found.length===1,opcoes:found.map(r=>({id:r.id,nome:r.nameLocal||r.name,sigla:r.abbreviationLocal||r.abbreviation}))};})};
   if(new URL(req.url).searchParams.get("test")==="1"){
    stage="cache_test";
    const edition=rows.find(r=>r.id===enabled.ARC);
    if(!edition)return json({...result,cache_test:{error:"ARC não está disponível."}},409);
    const first=await passageCached(env,origin,edition,books.indexOf("EF"),4,7,7);
    const second=await passageCached(env,origin,edition,books.indexOf("EF"),4,7,7);
    result.cache_test={referencia:"Efésios 4:7",versao:"ARC",primeira:first.source,segunda:second.source,cache_confirmado:second.source==="cache",texto_confirmado:first.value.versos.some(x=>x.numero===7)};
   }
   return json(result);
  }
  const b=await req.json().catch(()=>null), v=b?.versao, book=b?.livroCodigo, idx=books.indexOf(book), c=b?.capitulo, start=b?.versiculoInicio,end=b?.versiculoFim;
  if(!versions.includes(v)||idx<0||!Number.isInteger(c)||c<1||c>150||!Number.isInteger(start)||!Number.isInteger(end)||start<1||end>200||end<start)return json({error:"Referência ou tradução inválida."},400);
  if(!env.BIBLE_API_KEY)return json({error:"API.Bible não configurada."},503);
  stage="catalog";
  const {value:rows}=await catalog(env,origin);
  const edition=rows.find(r=>r.id===enabled[v]);
  if(!edition)return json({error:"A tradução "+v+" não está autorizada no plano atual."},403);
  stage="passage";
  const {value,source}=await passageCached(env,origin,edition,idx,c,start,end);
  const selected=value.versos.filter(x=>x.numero>=start&&x.numero<=end).sort((a,b)=>a.numero-b.numero);
  if(!selected.length)return json({error:"Versículo não encontrado nesta edição."},404);
  return json({versao:v,credito:value.credito,versos:selected,fumsToken:value.fumsToken,provider:"API_BIBLE",source});
 }catch(e){
  const step=e?.stage||stage;
  console.error("bible_preview",step,e?.status??null,e?.kind??null);
  return json({error:e?.status===429?"Limite de consultas da API.Bible atingido.":e?.status===401||e?.status===403?"A API.Bible não autorizou a consulta. Confira a chave e as licenças.":step==="key_format"?"O formato da chave API é inválido.":"Não foi possível consultar o texto bíblico.",stage:step,reason:e?.kind??null,upstream_status:e?.status??null},503);
 }
}
