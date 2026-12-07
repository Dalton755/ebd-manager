import {getSession} from "./auth-preview.mjs";
import {ensureNotificationSchema} from "./notification-migrations.mjs";
const json=(x,status=200)=>Response.json(x,{status,headers:{"Cache-Control":"no-store"}});
export async function dispatchCampaigns(env){
 const now=new Date().toISOString();
 const {results}=await env.DB.prepare("SELECT c.* FROM notificacoes_campanhas c JOIN igrejas i ON i.id=c.igreja_id WHERE i.ativa=1 AND c.status='AGENDADA' AND c.agendado_em<=? ORDER BY c.agendado_em LIMIT 10").bind(now).all();
 for(const c of results){
  // One atomic batch: snapshot recipients already selected, skip inactive or transferred people.
  await env.DB.batch([
   env.DB.prepare("INSERT OR IGNORE INTO notificacoes(id,igreja_id,pessoa_id,tipo,titulo,mensagem,url,lida,created_at) SELECT d.notificacao_id,c.igreja_id,p.id,'CAMPANHA',c.titulo,c.mensagem,'/inicio?notificacoes=1',0,? FROM notificacoes_campanha_destinatarios d JOIN notificacoes_campanhas c ON c.id=d.campanha_id JOIN pessoas p ON p.id=d.pessoa_id AND p.igreja_id=c.igreja_id WHERE c.id=? AND c.status='AGENDADA' AND p.ativo=1 AND p.status='ATIVO'").bind(now,c.id),
   env.DB.prepare("UPDATE notificacoes_campanhas SET status='ENVIADA',enviado_em=? WHERE id=? AND status='AGENDADA'").bind(now,c.id)
  ]);
 }
}
export async function campaignApi(req,env){
 try{
 const user=await getSession(req,env);if(!user)return json({error:"Sessão inválida."},401);
 const admin=await env.DB.prepare("SELECT p.id,p.igreja_id FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.user_id=? AND p.perfil='ADMIN' AND p.ativo=1 AND p.status='ATIVO' AND i.ativa=1").bind(user.id).first();
 if(!admin)return json({error:"Acesso administrativo necessário."},403);
 await ensureNotificationSchema(env);
 const church=admin.igreja_id,u=new URL(req.url);
 if(req.method==="GET"){
 const {results}=await env.DB.prepare("SELECT c.*,(SELECT count(*) FROM notificacoes_campanha_destinatarios d JOIN notificacoes n ON n.id=d.notificacao_id WHERE d.campanha_id=c.id AND n.igreja_id=c.igreja_id) AS processadas,(SELECT count(*) FROM notificacoes_campanha_destinatarios d JOIN notificacoes n ON n.id=d.notificacao_id WHERE d.campanha_id=c.id AND n.igreja_id=c.igreja_id AND n.lida=1) AS lidas,(SELECT count(*) FROM notificacoes_push_envios e WHERE e.igreja_id=c.igreja_id AND e.campanha_id=c.id AND e.status='ACEITO') AS aceitos,(SELECT count(*) FROM notificacoes_push_envios e WHERE e.igreja_id=c.igreja_id AND e.campanha_id=c.id AND e.status='FALHA') AS falhas,(SELECT count(*) FROM notificacoes_push_envios e WHERE e.igreja_id=c.igreja_id AND e.campanha_id=c.id AND e.status='IGNORADO_PREFERENCIA') AS ignorados FROM notificacoes_campanhas c WHERE c.igreja_id=? ORDER BY c.criado_em DESC LIMIT 100").bind(church).all();
 const devices=await env.DB.prepare("SELECT count(*) AS total FROM push_dispositivos d JOIN pessoas p ON p.id=d.pessoa_id AND p.igreja_id=d.igreja_id WHERE d.igreja_id=? AND p.ativo=1 AND p.status='ATIVO'").bind(church).first();
 return json({items:results,devices:devices.total});
 }
 if(req.method!=="POST"||req.headers.get("Origin")!==u.origin)return json({error:"Operação inválida."},403);
 const b=await req.json().catch(()=>null);
 if(b?.action==="cancel"){if(typeof b.id!=="string")return json({error:"Campanha inválida."},400);const row=await env.DB.prepare("UPDATE notificacoes_campanhas SET status='CANCELADA' WHERE id=? AND igreja_id=? AND status='AGENDADA' RETURNING id").bind(b.id,church).first();return row?json({ok:true}):json({error:"Campanha não está mais agendada."},409);}
 const title=typeof b?.titulo==="string"?b.titulo.trim():"",body=typeof b?.mensagem==="string"?b.mensagem.trim():"";
 if(!title||title.length>100||!body||body.length>1000)return json({error:"Informe título (até 100) e mensagem (até 1000 caracteres)."},400);
 if(!/^[0-9a-f-]{36}$/i.test(b?.id||""))return json({error:"Identificador de envio inválido."},400);
 const kind=b.publico_tipo,filter=b.publico_filtro;
 let where="",args=[];
 if(kind==="TODOS")where="1=1";
 else if(kind==="PERFIL"&&["ALUNO","PROFESSOR","ADMIN"].includes(filter)){where="perfil=?";args=[filter];}
 else if(["CLASSE","PESSOA"].includes(kind)&&typeof filter==="string"&&filter.length<=100){where=kind==="CLASSE"?"classe_id=?":"id=?";args=[filter];}
 else return json({error:"Público inválido."},400);
 const now=new Date(),scheduled=b.agendado_em?new Date(b.agendado_em):now;
 if(!Number.isFinite(scheduled.getTime())||scheduled.getTime()>now.getTime()+366*86400000)return json({error:"Agendamento inválido."},400);
 const existing=await env.DB.prepare("SELECT id FROM notificacoes_campanhas WHERE id=? AND igreja_id=?").bind(b.id,church).first();
 if(existing)return json({ok:true,id:existing.id,repetido:true});
 const scope="igreja_id=? AND ativo=1 AND status='ATIVO' AND "+where;
 const count=await env.DB.prepare("SELECT count(*) AS total FROM pessoas WHERE "+scope).bind(church,...args).first();
 if(!count.total)return json({error:"Nenhum destinatário ativo."},400);
 await env.DB.batch([
 env.DB.prepare("INSERT INTO notificacoes_campanhas(id,igreja_id,criado_por,titulo,mensagem,publico_tipo,publico_filtro,agendado_em,status,total_destinatarios,criado_em) VALUES(?,?,?,?,?,?,?,?,'AGENDADA',0,?)").bind(b.id,church,admin.id,title,body,kind,filter??null,scheduled.toISOString(),now.toISOString()),
 env.DB.prepare("INSERT INTO notificacoes_campanha_destinatarios(campanha_id,pessoa_id,notificacao_id) SELECT ?,id,lower(hex(randomblob(16))) FROM pessoas WHERE "+scope).bind(b.id,church,...args),
 env.DB.prepare("UPDATE notificacoes_campanhas SET total_destinatarios=(SELECT count(*) FROM notificacoes_campanha_destinatarios WHERE campanha_id=?) WHERE id=? AND igreja_id=?").bind(b.id,b.id,church)
 ]);
 return json({ok:true,id:b.id},201);
 }catch(e){console.error("campaign_api",e?.name);return json({error:"Não foi possível concluir o envio."},503);}
}
