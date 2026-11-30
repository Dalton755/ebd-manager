import {getSession} from "./auth-preview.mjs";
const books="GN EX LV NM DT JS JZ RT 1SM 2SM 1RS 2RS 1CR 2CR ED NE ET JO SL PV EC CT IS JR LM EZ DN OS JL AM OB JN MQ NA HC SF AG ZC ML MT MC LC JOA AT RM 1CO 2CO GL EF FP CL 1TS 2TS 1TM 2TM TT FM HB TG 1PE 2PE 1JO 2JO 3JO JD AP".split(" ");
const slugs="genesis exodus leviticus numbers deuteronomy joshua judges ruth 1-samuel 2-samuel 1-kings 2-kings 1-chronicles 2-chronicles ezra nehemiah esther job psalms proverbs ecclesiastes song-of-solomon isaiah jeremiah lamentations ezekiel daniel hosea joel amos obadiah jonah micah nahum habakkuk zephaniah haggai zechariah malachi matthew mark luke john acts romans 1-corinthians 2-corinthians galatians ephesians philippians colossians 1-thessalonians 2-thessalonians 1-timothy 2-timothy titus philemon hebrews james 1-peter 2-peter 1-john 2-john 3-john jude revelation".split(" ");
const versions=["ARC","ACF","ARA","NVI","AEC","NAA","ALM1911"];
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
export async function bible(req,env){
 try{
  if(req.method!=="POST")return json({error:"Método inválido."},405);
  if(req.headers.get("Origin")!==new URL(req.url).origin)return json({error:"Origem inválida."},403);
  const user=await getSession(req,env);
  if(!user)return json({error:"Sessão inválida."},401);
  const actor=await env.DB.prepare("SELECT p.id FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.user_id=? AND p.ativo=1 AND p.status='ATIVO' AND i.ativa=1").bind(user.id).first();
  if(!actor)return json({error:"Acesso ainda não autorizado."},403);
  const b=await req.json().catch(()=>null), v=b?.versao, book=b?.livroCodigo, idx=books.indexOf(book), c=b?.capitulo, start=b?.versiculoInicio,end=b?.versiculoFim;
  if(!versions.includes(v)||idx<0||!Number.isInteger(c)||c<1||c>150||!Number.isInteger(start)||!Number.isInteger(end)||start<1||end>200||end<start)return json({error:"Referência inválida."},400);
  let versos,credito;
  if(v==="ALM1911"){
   const upstream=await fetch("https://api.midvash.com/v1/alm1911/"+slugs[idx]+"/"+c+"?locale=pt-br",{signal:AbortSignal.timeout(10000),headers:{Accept:"application/json"}});
   if(!upstream.ok)return json({error:"Não foi possível consultar a Almeida 1911."},502);
   const result=await upstream.json(),data=result.data;
   if(data?.version!=="alm1911"||data.chapter!==c||!Array.isArray(data.verses)||result.meta?.versionNotice||!result.meta?.copyright)return json({error:"A fonte não confirmou a edição solicitada."},502);
   versos=data.verses.map((texto,i)=>({numero:data.verse+i,texto}));credito=result.meta.copyright;
  }else{
   // Files are provisioned only by an operator after obtaining distribution rights.
   // No user-facing upload and no substitution with a different translation.
   const object=await env.MEDIA?.get("bible-authorized/"+v+"/"+book+"/"+c+".json");
   if(!object)return json({error:"A versão "+v+" ainda não está habilitada para leitura interna. Consulte a edição na fonte externa, se disponível, ou escolha Almeida 1911."},404);
   const data=await object.json();
   if(data?.versao!==v||data.livroCodigo!==book||data.capitulo!==c||typeof data.credito!=="string"||!data.credito.trim()||!Array.isArray(data.versos))return json({error:"O arquivo da edição não foi validado."},502);
   versos=data.versos;credito=data.credito;
  }
  const selected=versos.filter(x=>Number.isInteger(x.numero)&&x.numero>=start&&x.numero<=end&&typeof x.texto==="string"&&x.texto.trim()).sort((a,b)=>a.numero-b.numero);
  if(!selected.length)return json({error:"Versículo não encontrado nesta edição."},404);
  return json({versao:v,credito,versos:selected});
 }catch(e){console.error("bible_preview",e?.message);return json({error:"Não foi possível consultar o texto bíblico."},503);}
}
