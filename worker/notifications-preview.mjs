import {getSession} from "./auth-preview.mjs";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
export async function notify(env,church,kind,target,tipo,titulo,mensagem,aulaId,url){
 if(!target)return;
 try{
  const scope=kind==="class"?"classe_id=? AND perfil='ALUNO'":kind==="role"?"perfil=?":"id=?";
  await env.DB.prepare("INSERT INTO notificacoes(id,igreja_id,pessoa_id,tipo,titulo,mensagem,aula_id,url,lida,created_at) SELECT lower(hex(randomblob(16))),igreja_id,id,?,?,?,?,?,0,? FROM pessoas WHERE igreja_id=? AND ativo=1 AND status='ATIVO' AND "+scope)
  .bind(tipo,titulo,mensagem,aulaId??null,url,new Date().toISOString(),church,target).run();
 }catch(e){console.error("notification_write",e?.message);}
}
export async function notifyLesson(env,church,old,a){
 const msg="Aula "+a.numero+" — "+a.titulo+" • "+a.data.split("-").reverse().join("/")+" • "+(a.hora_inicio??"").slice(0,5)+" às "+(a.hora_fim??"").slice(0,5);
 const link="/minhas-aulas?aula="+encodeURIComponent(a.id);
 const send=(kind,target,type,title,message=msg,url=link)=>notify(env,church,kind,target,type,title,message,a.id,url);
 if(a.cancelada){
  if(!old?.cancelada){await send("class",a.classe_id,"AULA_CANCELADA","Aula cancelada",msg,"/minhas-aulas");await send("person",a.professor_id,"AULA_CANCELADA_PROFESSOR","Aula cancelada",msg,"/minhas-aulas");}
  return;
 }
 if(!old||old.classe_id!==a.classe_id){
  if(old)await send("class",old.classe_id,"AULA_REMOVIDA_CLASSE","Alteração na programação", "Uma aula foi transferida para outra classe.","/minhas-aulas");
  await send("class",a.classe_id,"NOVA_AULA","Nova aula cadastrada");
  if(!a.professor_id)await send("role","PROFESSOR","NOVA_AULA_SEM_PROFESSOR","Nova aula disponível","Uma nova aula foi cadastrada sem professor definido.","/aulas");
 }else if(["data","hora_inicio","hora_fim","titulo","numero"].some(k=>old[k]!==a[k])){
  await send("class",a.classe_id,"AULA_REAGENDADA","Aula atualizada");
  if(old.professor_id===a.professor_id)await send("person",a.professor_id,"AULA_REAGENDADA_PROFESSOR","Aula atualizada");
 }
 if(old?.professor_id!==a.professor_id){
  if(old?.professor_id)await send("person",old.professor_id,"AULA_REMOVIDA_PROFESSOR","Alteração na sua escala",msg,"/minhas-aulas");
  if(a.professor_id)await send("person",a.professor_id,"NOVA_AULA_PROFESSOR","Nova aula atribuída",msg,"/aulas");
 }
}
export async function notifications(req,env){
 try{
  const u=await getSession(req,env);if(!u)return json({error:"Sessão inválida."},401);
  const actor=await env.DB.prepare("SELECT p.id,p.igreja_id FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.user_id=? AND p.ativo=1 AND p.status='ATIVO' AND i.ativa=1").bind(u.id).first();
  if(!actor)return json({error:"Acesso não permitido."},403);
  const url=new URL(req.url),p=url.pathname.split("/").filter(Boolean),scope=[actor.igreja_id,actor.id];
  if(req.method==="GET"&&p.length===2){
   const [rows,count]=await Promise.all([env.DB.prepare("SELECT id,pessoa_id,tipo,titulo,mensagem,aula_id,url,lida,created_at FROM notificacoes WHERE igreja_id=? AND pessoa_id=? ORDER BY created_at DESC,id DESC LIMIT 100").bind(...scope).all(),env.DB.prepare("SELECT COUNT(*) AS total FROM notificacoes WHERE igreja_id=? AND pessoa_id=? AND lida=0").bind(...scope).first()]);
   return json({items:rows.results.map(r=>({...r,lida:Number(r.lida)===1})),nao_lidas:Number(count.total)});
  }
  if(req.method==="POST"&&p.length===3&&p[2]==="read"){
   if(req.headers.get("Origin")!==url.origin)return json({error:"Origem inválida."},403);
   const b=await req.json().catch(()=>null);
   if(b?.all===true){await env.DB.prepare("UPDATE notificacoes SET lida=1 WHERE igreja_id=? AND pessoa_id=? AND lida=0").bind(...scope).run();return json({ok:true});}
   if(typeof b?.id!=="string"||!(/^[a-f0-9]{32}$/i.test(b.id)))return json({error:"Notificação inválida."},400);
   const row=await env.DB.prepare("UPDATE notificacoes SET lida=1 WHERE igreja_id=? AND pessoa_id=? AND id=? RETURNING id").bind(...scope,b.id).first();
   return row?json({ok:true}):json({error:"Notificação não encontrada."},404);
  }
  return json({error:"Operação indisponível."},404);
 }catch(e){console.error("notification_inbox",e?.message);return json({error:"Notificações indisponíveis. Confira a migração D1."},503);}
}
