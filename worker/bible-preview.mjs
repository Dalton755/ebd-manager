import {getSession} from "./auth-preview.mjs";
const books="GN EX LV NM DT JS JZ RT 1SM 2SM 1RS 2RS 1CR 2CR ED NE ET JO SL PV EC CT IS JR LM EZ DN OS JL AM OB JN MQ NA HC SF AG ZC ML MT MC LC JOA AT RM 1CO 2CO GL EF FP CL 1TS 2TS 1TM 2TM TT FM HB TG 1PE 2PE 1JO 2JO 3JO JD AP".split(" ");
const slugs="genesis exodus leviticus numbers deuteronomy joshua judges ruth 1-samuel 2-samuel 1-kings 2-kings 1-chronicles 2-chronicles ezra nehemiah esther job psalms proverbs ecclesiastes song-of-solomon isaiah jeremiah lamentations ezekiel daniel hosea joel amos obadiah jonah micah nahum habakkuk zephaniah haggai zechariah malachi matthew mark luke john acts romans 1-corinthians 2-corinthians galatians ephesians philippians colossians 1-thessalonians 2-thessalonians 1-timothy 2-timothy titus philemon hebrews james 1-peter 2-peter 1-john 2-john 3-john jude revelation".split(" ");
const versions=["ARC","ACF","ARA","NVI","AEC","NAA","ALM1911"];
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});

const usfm="GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV".split(" ");
const apiRoot="https://rest.api.bible/v1/";
let catalogCache=null;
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
const normalize=s=>String(s??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]/gi,"").toUpperCase();
const targetNames={ARC:["Almeida Revista e Corrigida"],ARA:["Almeida Revista e Atualizada","Almeida Revised and Updated"],NAA:["Nova Almeida Atualizada","New Almeida Updated"],ACF:["Almeida Corrigida Fiel"],AEC:["Almeida Edição Contemporânea"],NVI:["Nova Versão Internacional"]};
function matches(row,v){
 const codes=[row.abbreviation,row.abbreviationLocal].map(normalize);
 const names=[row.name,row.nameLocal].map(normalize);
 return row.language?.id==="por"&&(codes.includes(v)||(targetNames[v]||[]).some(n=>names.includes(normalize(n))));
}
async function catalog(env){
 if(catalogCache&&catalogCache.until>Date.now())return catalogCache.rows;
 // Do not share a pending fetch promise across Cloudflare request contexts.
 const result=await api(env,"bibles?language=por");
 if(!Array.isArray(result?.data))throw failure("catalog_shape",200,"missing_data_array");
 const rows=result.data.filter(r=>r&&r.language?.id==="por"&&typeof r.id==="string"&&/^[a-z0-9]{16}-\d{2}$/i.test(r.id));
 catalogCache={rows,until:Date.now()+30*60*1000};return rows;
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
 const q="?content-type=json&include-notes=false&include-titles=false&include-chapter-numbers=false&include-verse-numbers=true";
 const resource=end===200?"chapters/"+chapter:"passages/"+chapter+"."+start+(end===start?"":"-"+chapter+"."+end);
 const result=await api(env,"bibles/"+edition.id+"/"+resource+q);
 const data=result.data;
 if(data?.bibleId!==edition.id||typeof data.copyright!=="string"||!data.copyright.trim()||!Array.isArray(data.content))throw Error("A edição ou o conteúdo não foi confirmado pela API.Bible.");
 const versos=readVerses(data.content,chapter);
 if(!versos.length)throw Error("A API.Bible não retornou versículos numerados.");
 const token=result.meta?.fumsToken||result.meta?.fumsId;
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
  if(diagnostic){
   if(actor.perfil!=="ADMIN")return json({error:"Acesso administrativo necessário."},403);
   if(!env.BIBLE_API_KEY)return json({configured:false,connected:false});
   stage="catalog";
   const rows=await catalog(env);
   return json({configured:true,connected:true,total_portugues:rows.length,versions:versions.filter(v=>v!=="ALM1911").map(v=>{const found=rows.filter(r=>matches(r,v));return {codigo:v,disponivel:found.length===1,opcoes:found.map(r=>({id:r.id,nome:r.nameLocal||r.name,sigla:r.abbreviationLocal||r.abbreviation}))};})});
  }
  const b=await req.json().catch(()=>null), v=b?.versao, book=b?.livroCodigo, idx=books.indexOf(book), c=b?.capitulo, start=b?.versiculoInicio,end=b?.versiculoFim;
  if(!versions.includes(v)||idx<0||!Number.isInteger(c)||c<1||c>150||!Number.isInteger(start)||!Number.isInteger(end)||start<1||end>200||end<start)return json({error:"Referência inválida."},400);
  let versos,credito,fumsToken,provider;
  if(v==="ALM1911"){
   const upstream=await fetch("https://api.midvash.com/v1/alm1911/"+slugs[idx]+"/"+c+"?locale=pt-br",{signal:AbortSignal.timeout(10000),headers:{Accept:"application/json"}});
   if(!upstream.ok)return json({error:"Não foi possível consultar a Almeida 1911."},502);
   const result=await upstream.json(),data=result.data;
   if(data?.version!=="alm1911"||data.chapter!==c||!Array.isArray(data.verses)||result.meta?.versionNotice||!result.meta?.copyright)return json({error:"A fonte não confirmou a edição solicitada."},502);
   versos=data.verses.map((texto,i)=>({numero:data.verse+i,texto}));credito=result.meta.copyright;
  }else{
   if(env.BIBLE_API_KEY){
    stage="catalog";
    const rows=await catalog(env),found=rows.filter(r=>matches(r,v));
    if(found.length>1)return json({error:"Há mais de uma edição de "+v+" autorizada. É necessário definir a edição exata."},409);
    if(found.length===1){
     stage="passage";
     ({versos,credito,fumsToken}=await licensedPassage(env,found[0],idx,c,start,end));provider="API_BIBLE";
    }
   }
   if(!versos){
   // Files are provisioned only by an operator after obtaining distribution rights.
   // No user-facing upload and no substitution with a different translation.
   const object=await env.MEDIA?.get("bible-authorized/"+v+"/"+book+"/"+c+".json");
   if(!object)return json({error:"A versão "+v+" ainda não está habilitada para leitura interna. Consulte a edição na fonte externa, se disponível, ou escolha Almeida 1911."},404);
   const data=await object.json();
   if(data?.versao!==v||data.livroCodigo!==book||data.capitulo!==c||typeof data.credito!=="string"||!data.credito.trim()||!Array.isArray(data.versos))return json({error:"O arquivo da edição não foi validado."},502);
   versos=data.versos;credito=data.credito;provider="LOCAL";
   }
  }
  const selected=versos.filter(x=>Number.isInteger(x.numero)&&x.numero>=start&&x.numero<=end&&typeof x.texto==="string"&&x.texto.trim()).sort((a,b)=>a.numero-b.numero);
  if(!selected.length)return json({error:"Versículo não encontrado nesta edição."},404);
  return json({versao:v,credito,versos:selected,fumsToken,provider});
 }catch(e){
  const step=e?.stage||stage;
  console.error("bible_preview",step,e?.status??null,e?.kind??null);
  return json({error:e?.status===429?"Limite de consultas da API.Bible atingido.":e?.status===401||e?.status===403?"A API.Bible não autorizou a consulta. Confira a chave e as licenças.":step==="key_format"?"O formato da chave API é inválido.":"Não foi possível consultar o texto bíblico.",stage:step,reason:e?.kind??null,upstream_status:e?.status??null},503);
 }
}
