import { getSession } from "./auth-preview.mjs";

const json=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const tables=["igrejas","congregacoes","classes","usuarios","pessoas","classe_alunos","trimestres","trimestres_classes","aulas","apresentacoes_aula","configuracoes_checkin","presencas"];
const identity=s=>String(s||"").trim().toLocaleLowerCase("pt-BR");
const churchName=s=>identity(s).normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]/g,"");
const sqlIdent=s=>'"'+s.replace(/"/g,'""')+'"';
const read=async(db,table)=>(await db.prepare("SELECT * FROM "+sqlIdent(table)).all()).results||[];
const columns=async(db,table)=>(await db.prepare("PRAGMA table_info("+sqlIdent(table)+")").all()).results.map(row=>row.name);
const byEmail=(rows,email)=>rows.find(row=>identity(row.email)===identity(email));
const change=(obj,key,map)=>{
 if(obj[key]!=null){
  if(!map.has(obj[key]))throw new Error("Referencia ausente: "+key+" da tabela "+(obj.__table||""));
  obj[key]=map.get(obj[key]);
 }
};
export const copyRecord=(table,row,ids)=>{
 const out={...row,__table:table};
 if(table!=="igrejas"&&Object.hasOwn(out,"igreja_id"))change(out,"igreja_id",ids.igrejas);
 if(table==="pessoas"){change(out,"user_id",ids.usuarios);}
 if(table==="classe_alunos"||table==="presencas"){change(out,"pessoa_id",ids.pessoas);}
 if(table==="aulas"){change(out,"professor_id",ids.pessoas);change(out,"cancelada_por",ids.pessoas);}
 if(table==="apresentacoes_aula"){change(out,"enviado_por",ids.pessoas);change(out,"publicada_por",ids.pessoas);}
 if(table==="presencas"){change(out,"registrado_por",ids.pessoas);change(out,"validado_por",ids.pessoas);}
 delete out.__table;
 return out;
};
async function load(env){
 if(!env.DB||!env.SOURCE_DB||!env.MEDIA||!env.SOURCE_MEDIA)throw new Error("bindings_ausentes");
 const source={},target={},schemas={};
 for(const table of tables){
  source[table]=await read(env.SOURCE_DB,table);
  target[table]=await read(env.DB,table);
  schemas[table]=await columns(env.DB,table);
  const from=await columns(env.SOURCE_DB,table);
  if(from.some(c=>!schemas[table].includes(c)))throw new Error("colunas_incompativeis_"+table);
 }
 return {source,target,schemas};
}
export function reconcile(bundle,ownerEmail){
 const {source,target}=bundle;
 if(source.igrejas.length!==1||target.igrejas.length!==1)throw new Error("restauracao_exige_uma_igreja_em_cada_banco");
 const fromChurch=source.igrejas[0],toChurch=target.igrejas[0];
 if(fromChurch.id!==toChurch.id&&churchName(fromChurch.nome)!==churchName(toChurch.nome))
  throw new Error("igrejas_com_nomes_diferentes_revisao_necessaria");
 const sourceOwner=byEmail(source.usuarios,ownerEmail),targetOwner=byEmail(target.usuarios,ownerEmail);
 if(!sourceOwner||!targetOwner)throw new Error("conta_owner_ausente_na_origem_ou_destino");
 const ids={igrejas:new Map([[fromChurch.id,toChurch.id]]),usuarios:new Map(),pessoas:new Map()};
 for(const u of source.usuarios){
  const match=byEmail(target.usuarios,u.email);
  if(match&&u.google_id&&match.google_id&&u.google_id!==match.google_id)
    throw new Error("identidade_google_divergente_"+u.email);
  const targetSameId=target.usuarios.find(v=>v.id===u.id);
  if(targetSameId&&identity(targetSameId.email)!==identity(u.email))throw new Error("conflito_id_usuario");
  ids.usuarios.set(u.id,match?.id||u.id);
 }
 for(const p of source.pessoas){
  const match=byEmail(target.pessoas,p.email)||
    (p.user_id?target.pessoas.find(v=>v.user_id===ids.usuarios.get(p.user_id)):null);
  const targetSameId=target.pessoas.find(v=>v.id===p.id);
  if(targetSameId&&identity(targetSameId.email)!==identity(p.email))throw new Error("conflito_id_pessoa");
  if(match&&p.user_id&&match.user_id&&match.user_id!==ids.usuarios.get(p.user_id))
    throw new Error("vinculo_de_login_divergente_"+p.email);
  ids.pessoas.set(p.id,match?.id||p.id);
 }
 for(const p of source.pessoas){
  if(p.user_id&&!ids.usuarios.has(p.user_id))throw new Error("pessoa_sem_usuario_na_origem");
 }
 // Existing target records outside the production owner/church would require manual review.
 for(const table of tables.slice(1)){
  if(table==="usuarios"||table==="pessoas")continue;
  const sourceIds=new Set(source[table].map(row=>row.id));
  for(const targetRow of target[table]){
   if(!sourceIds.has(targetRow.id))throw new Error("destino_ja_tem_dados_diferentes_"+table);
  }
 }
 const ownerPerson=byEmail(source.pessoas,ownerEmail)||
   source.pessoas.find(row=>row.user_id===sourceOwner.id);
 if(!ownerPerson)throw new Error("cadastro_owner_ausente_na_origem");
 const summary=tables.map(table=>({table,source:source[table].length,target:target[table].length}));
 return {ids,sourceChurch:fromChurch,targetChurch:toChurch,summary};
}
function statement(db,table,row,existing=false,allowed=null){
 const keys=Object.keys(row).filter(k=>(allowed??Object.keys(row)).includes(k)&&k!=="id");
 if(existing) {
  if(keys.length===0)return null;
  return db.prepare("UPDATE "+sqlIdent(table)+" SET "+keys.map(k=>sqlIdent(k)+"=?").join(",")+" WHERE id=?")
   .bind(...keys.map(k=>row[k]??null),row.id);
 }
 const cols=Object.keys(row).filter(k=>(allowed??Object.keys(row)).includes(k));
 return db.prepare("INSERT INTO "+sqlIdent(table)+" ("+cols.map(sqlIdent).join(",")+") VALUES ("+cols.map(()=>"?").join(",")+") ON CONFLICT(id) DO NOTHING")
 .bind(...cols.map(k=>row[k]??null));
}
async function importRows(env,bundle,plan){
 const {source,target,schemas}=bundle,{ids}=plan;
 const queue=[];
 // The production church already exists. Do not replace its name, logo, settings or status.
 // Only map preview foreign keys to the existing production church ID.
 for(const table of tables.slice(1)){
  for(const row of source[table]){
   const r=copyRecord(table,row,ids);
   if(table==="usuarios"||table==="pessoas"){
    const match=byEmail(target[table],row.email)||
      (table==="pessoas"&&row.user_id?target.pessoas.find(p=>p.user_id===ids.usuarios.get(row.user_id)):null);
    r.id=(table==="usuarios"?ids.usuarios:ids.pessoas).get(row.id);
    if(match){
     if(table==="pessoas"){
      // Merge the preview person's school membership while retaining production identity.
      queue.push(statement(env.DB,table,r,true,schemas[table].filter(k=>!["id","email","criado_em"].includes(k))));
     }
     continue; // Never replace production login details or its existing sessions.
    }
   }
   queue.push(statement(env.DB,table,r,false,schemas[table]));
  }
 }
 const commands=queue.filter(Boolean);
 // D1 batch is transactional. Before any write, verify that duplicate IDs
 // refer to the same logical entities, not unrelated production rows.
 for(const table of tables.slice(1)){
   const sourceRows=source[table],targetRows=target[table];
   if(table==="usuarios"||table==="pessoas")continue;
   const existing=new Map(targetRows.map(row=>[row.id,row]));
   for(const row of sourceRows){
     const stored=existing.get(row.id);
     if(!stored)continue;
     const incoming=copyRecord(table,row,ids);
     for(const field of ["igreja_id","trimestre_id","classe_id","aula_id","pessoa_id"]){
       if(field in incoming && field in stored &&
         String(incoming[field]??"")!==String(stored[field]??""))
         throw new Error("conflito_de_referencia_"+table+"_"+field);
     }
   }
 }
 if(commands.length)await env.DB.batch(commands);
 const post={};
 for(const table of tables)post[table]=(await env.DB.prepare("SELECT COUNT(*) AS n FROM "+sqlIdent(table)).first())?.n??0;
 const missing=plan.summary.filter(x=>post[x.table]<x.source);
 if(missing.length)throw new Error("verificacao_de_registros_falhou_"+missing.map(x=>x.table).join("_"));
 return {statements:commands.length,counts:post};
}
async function mediaList(bucket){
 let objects=[],cursor;
 do{
  const page=await bucket.list({limit:1000,...(cursor?{cursor}:{})});
  objects.push(...page.objects);
  cursor=page.truncated?page.cursor:undefined;
 }while(cursor&&objects.length<=3000);
 if(objects.length>3000)throw new Error("arquivos_acima_limite_revisao_necessaria");
 return objects;
}
async function importMedia(env){
 const objects=await mediaList(env.SOURCE_MEDIA);
 let copied=0,already=0,verified=0;
 for(const item of objects){
  const existing=await env.MEDIA.head(item.key);
  if(existing){
   if(existing.size!==item.size)throw new Error("arquivo_divergente_no_destino_"+item.key);
   already++;
   continue;
  }
  const from=await env.SOURCE_MEDIA.get(item.key);
  if(!from)throw new Error("arquivo_origem_indisponivel");
  const saved=await env.MEDIA.put(item.key,from.body,{
   httpMetadata:from.httpMetadata,customMetadata:from.customMetadata,
   onlyIf:new Headers({"If-None-Match":"*"})
  });
  if(!saved){
   const concurrent=await env.MEDIA.head(item.key);
   if(concurrent?.size===item.size){already++;continue;}
   throw new Error("arquivo_criado_em_outra_requisicao_"+item.key);
  }
  const after=await env.MEDIA.head(item.key);
  if(!after||after.size!==item.size)throw new Error("falha_verificacao_arquivo_"+item.key);
  copied++;
  verified++;
 }
 return {source:objects.length,copied,already,verified};
}
const html=()=>new Response('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Restauração EBD Manager</title><style>body{font:16px system-ui;color:#18212f;background:#f1f5f9;max-width:620px;margin:24px auto;padding:16px}main{background:white;border-radius:18px;padding:24px;box-shadow:0 6px 20px #0001}button{background:#1d4ed8;color:#fff;border:0;border-radius:12px;padding:14px 20px;font-weight:700;font-size:16px}button:disabled{opacity:.55}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f8fafc;border-radius:12px;padding:12px;font:13px monospace}</style><main><h1>Restaurar dados do Preview</h1><p>Origem: banco e arquivos de homologação. Destino: produção. Mantém a sessão, a identidade do proprietário e os dados financeiros atuais.</p><p>Importa cadastros, aulas, presenças e arquivos. Não importa cobranças, notificações ou sessões antigas.</p><pre id="status">Verificando dados...</pre><button id="restore" disabled>Restaurar agora</button><script>const s=document.getElementById("status"),b=document.getElementById("restore");let ok=false;async function call(method,body){let r=await fetch("/api/recovery/import",{method,credentials:"same-origin",headers:{"Content-Type":"application/json","X-Recovery-Action":"restore-preview-data"},body:body?JSON.stringify(body):undefined});let d=await r.json();if(!r.ok)throw Error(d.error||"Não foi possível restaurar.");return d;}call("GET").then(d=>{s.textContent=JSON.stringify(d,null,2);ok=d.ready;b.disabled=!ok}).catch(e=>s.textContent=e.message);b.onclick=async()=>{if(!ok||!confirm("Restaurar os dados da homologação na produção, preservando as contas existentes?"))return;b.disabled=true;s.textContent="Importando registros...";try{const d=await call("POST",{step:"data",confirmation:"RESTAURAR_PREVIEW"});s.textContent="Registros importados: "+JSON.stringify(d)+"\\nCopiando arquivos...";const m=await call("POST",{step:"media",confirmation:"RESTAURAR_PREVIEW"});s.textContent="Restauração concluída.\\nRegistros: "+JSON.stringify(d)+"\\nArquivos: "+JSON.stringify(m); }catch(e){s.textContent+="\\nErro: "+e.message+"\\nReabra a página para conferir. Nenhum dado existente foi apagado."}}</script></main></html>',{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'","Referrer-Policy":"no-referrer"}});
export async function recoveryImport(request,env){
 try{
  const user=await getSession(request,env);
  const owner=identity(env.PLATFORM_OWNER_EMAIL);
  if(!user||!owner||identity(user.email)!==owner)return json({error:"acesso_restrito_ao_proprietario"},403);
  if(request.method==="GET"&&new URL(request.url).pathname.endsWith("/restore"))return html();
  if(!["GET","POST"].includes(request.method))return json({error:"metodo_invalido"},405);
  const bundle=await load(env),plan=reconcile(bundle,user.email);
  if(request.method==="GET"){
   const sourceMedia=await mediaList(env.SOURCE_MEDIA),targetMedia=await mediaList(env.MEDIA);
   return json({ready:true,mode:"preflight",church:{source:plan.sourceChurch.nome,target:plan.targetChurch.nome,ids_match:plan.sourceChurch.id===plan.targetChurch.id,production_settings_preserved:true},counts:plan.summary,media:{source:sourceMedia.length,target:targetMedia.length},owner_identity_preserved:true});
  }
  const origin=new URL(request.url).origin;
  if(origin!=="https://ebd.nethanel.com.br"||request.headers.get("Origin")!==origin||request.headers.get("X-Recovery-Action")!=="restore-preview-data")return json({error:"origem_invalida"},403);
  const body=await request.json().catch(()=>null);
  if(body?.confirmation!=="RESTAURAR_PREVIEW")return json({error:"confirmacao_necessaria"},400);
  if(body?.step==="data")return json({success:true,step:"data",result:await importRows(env,bundle,plan)});
  if(body?.step==="media"){
   const incomplete=plan.summary.some(x=>bundle.target[x.table].length<x.source);
   if(incomplete)return json({error:"importe_os_registros_antes_dos_arquivos"},409);
   return json({success:true,step:"media",result:await importMedia(env)});
  }
  return json({error:"etapa_invalida"},400);
 }catch(error){
  const message=error instanceof Error?error.message:"erro_indefinido";
  console.error("recovery_import",message.split("_")[0]);
  return json({error:message.startsWith("SQLITE_")?"falha_de_integridade_no_banco":message},409);
 }
}
