import {getSession} from "./auth-preview.mjs";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const err=(error,status)=>json({error},status);
const max=50*1024*1024;
const valid=s=>typeof s==="string"&&/^[0-9a-f-]{36}$/i.test(s);
export async function presentations(req,env){
 try{
  const url=new URL(req.url),method=req.method,parts=url.pathname.split("/").filter(Boolean);
  if(method!=="GET"&&req.headers.get("Origin")!==url.origin)return err("Origem inválida.",403);
  const user=await getSession(req,env);
  if(!user)return err("Sessão inválida.",401);
  const actor=await env.DB.prepare("SELECT p.id,p.igreja_id,p.perfil,p.classe_id FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.user_id=? AND p.status='ATIVO' AND p.ativo=1 AND i.ativa=1").bind(user.id).first();
  if(!actor||!["ADMIN","SUPERINTENDENTE","PASTOR","SECRETARIO","PROFESSOR","ALUNO"].includes(actor.perfil))return err("Acesso não permitido.",403);
  const church=actor.igreja_id;
  const scope=actor.perfil==="ALUNO"?" AND t.ativo=1 AND a.classe_id=?":"";
  const scopeArgs=actor.perfil==="ALUNO"?[actor.classe_id]:[];
  if(method==="GET"&&parts[2]==="file"&&parts.length===3){
   const key=url.searchParams.get("key");
   if(!key||key.length>400||!env.MEDIA)return err("Arquivo indisponível.",404);
   const row=await env.DB.prepare("SELECT p.arquivo_path FROM apresentacoes_aula p JOIN aulas a ON a.id=p.aula_id JOIN trimestres t ON t.id=a.trimestre_id JOIN classes c ON c.id=a.classe_id AND c.igreja_id=t.igreja_id WHERE t.igreja_id=? AND p.arquivo_path=?"+scope).bind(church,key,...scopeArgs).first();
   if(!row)return err("Arquivo não encontrado.",404);
   const object=await env.MEDIA.get(row.arquivo_path);
   if(!object)return err("PDF não encontrado no R2.",404);
   return new Response(object.body,{headers:{"Content-Type":"application/pdf","Content-Disposition":"inline","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Content-Length":String(object.size)}});
  }
  const id=parts[2];
  if(!valid(id)||parts.length!==3)return err("Aula inválida.",400);
  const lesson=await env.DB.prepare("SELECT a.id,a.professor_id FROM aulas a JOIN trimestres t ON t.id=a.trimestre_id JOIN classes c ON c.id=a.classe_id AND c.igreja_id=t.igreja_id WHERE t.igreja_id=? AND a.id=?"+scope).bind(church,id,...scopeArgs).first();
  if(!lesson)return err("Aula não encontrada.",404);
  const existing=await env.DB.prepare("SELECT * FROM apresentacoes_aula WHERE aula_id=?").bind(id).first();
  if(method==="GET")return json(existing||null);
  if(method!=="POST")return err("Operação indisponível.",405);
  if(!["ADMIN","SUPERINTENDENTE"].includes(actor.perfil)&&!(actor.perfil==="PROFESSOR"&&lesson.professor_id===actor.id))return err("Sem permissão para importar PDF.",403);
  if(!env.MEDIA)return err("Armazenamento R2 não conectado.",503);
  if(Number(req.headers.get("Content-Length")||0)>max+65536)return err("O PDF deve ter até 50 MB.",413);
  const form=await req.formData().catch(()=>null),file=form?.get("arquivo");
  if(!(file instanceof File)||file.size<5||file.size>max||!/\.pdf$/i.test(file.name))return err("Selecione um PDF de até 50 MB.",400);
  const head=new Uint8Array(await file.slice(0,1024).arrayBuffer());
  const signature=[37,80,68,70,45];
  if(!head.some((_,i)=>signature.every((b,j)=>head[i+j]===b)))return err("Arquivo PDF inválido.",415);
  const name=file.name.replace(/[\u0000-\u001f\u007f]/g,"").slice(0,200);
  const key="lesson-pdfs/"+church+"/"+id+"/"+crypto.randomUUID()+".pdf";
  const now=new Date().toISOString();
  await env.MEDIA.put(key,file.stream(),{httpMetadata:{contentType:"application/pdf"}});
  const stmt=existing?env.DB.prepare("UPDATE apresentacoes_aula SET arquivo_path=?,arquivo_nome=?,arquivo_tipo='application/pdf',total_paginas=NULL,enviado_por=?,versao_publicada_id=NULL,publicada_em=NULL,publicada_por=NULL,updated_at=? WHERE id=? AND arquivo_path=? RETURNING *").bind(key,name,actor.id,now,existing.id,existing.arquivo_path):env.DB.prepare("INSERT INTO apresentacoes_aula(id,aula_id,arquivo_path,arquivo_nome,arquivo_tipo,enviado_por,created_at,updated_at) VALUES(?,?,?,?,'application/pdf',?,?,?) ON CONFLICT(aula_id) DO NOTHING RETURNING *").bind(crypto.randomUUID(),id,key,name,actor.id,now,now);
  const row=await stmt.first();
  if(!row){await env.MEDIA.delete(key).catch(()=>{});return err("A apresentação foi alterada. Atualize a página e tente novamente.",409);}
  if(existing?.arquivo_path?.startsWith("lesson-pdfs/"+church+"/"+id+"/"))await env.MEDIA.delete(existing.arquivo_path).catch(()=>{});
  return json(row,existing?200:201);
 }catch(e){console.error("presentations_preview",e?.message);return err("Não foi possível processar a apresentação. Confira o D1 e o R2.",503);}
}
