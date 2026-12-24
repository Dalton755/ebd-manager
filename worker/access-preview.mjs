import {notify} from "./notifications-preview.mjs";
import { getSession } from "./auth-preview.mjs";
const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const err=(error,status)=>reply({error},status);
const normalize=s=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
const fold=field=>{let x="COALESCE("+field+",'')";for(const [from,to] of Object.entries({"á":"a","à":"a","â":"a","ã":"a","ä":"a","é":"e","ê":"e","è":"e","í":"i","ì":"i","ó":"o","ô":"o","õ":"o","ò":"o","ú":"u","ù":"u","ü":"u","ç":"c"})){for(const ch of [from,from.toUpperCase()])x="replace("+x+",'"+ch+"','"+to+"')";}return "lower("+x+")";};
const validId=s=>typeof s==="string"&&/^[0-9a-f-]{36}$/i.test(s);
// D1 de homologação tem cadastros legados com IDs textuais. A consulta parametrizada
// abaixo continua exigindo igreja ativa e classe da própria igreja. Produção mantém a regra UUID.
const validEntityId=(s,env)=>validId(s)||(env?.ENVIRONMENT==="hml"&&typeof s==="string"&&/^[a-z0-9][a-z0-9_-]{0,127}$/i.test(s));
const latest="SELECT a.id,a.status,a.solicitado_em,a.decidido_em,i.id AS igreja_id,i.nome AS igreja_nome,i.sigla FROM autorizacoes_acesso a JOIN igrejas i ON i.id=a.igreja_id WHERE a.usuario_id=? ORDER BY a.solicitado_em DESC,a.id DESC LIMIT 1";
export async function access(req,env){
 try{
  const url=new URL(req.url),path=url.pathname,method=req.method;
  if(method!=="GET"&&req.headers.get("Origin")!==url.origin)return err("Origem inválida.",403);
  const user=await getSession(req,env);
  if(!user)return err("Entre com Google para continuar.",401);
  if(path==="/api/access/status"&&method==="GET")return reply({solicitacao:await env.DB.prepare(latest).bind(user.id).first()});
  if(path==="/api/access/churches"&&method==="GET"){
   const q=normalize((url.searchParams.get("q")||"").slice(0,100));
   if(q.length<2)return reply([]);
   const terms=q.split(/\s+/).filter(Boolean).slice(0,8);
   const expr=fold("nome")+" || ' ' || "+fold("sigla");
   const where=terms.map(()=>"instr("+expr+",?)>0").join(" AND ");
   const rows=await env.DB.prepare("SELECT id,nome,sigla FROM igrejas WHERE ativa=1 AND COALESCE(modo_demo,0)=0 AND "+where+" ORDER BY nome COLLATE NOCASE LIMIT 50").bind(...terms).all();
   return reply(rows.results);
  }
  if(path==="/api/access/request"&&method==="POST"){
   const body=await req.json().catch(()=>null), church=body?.igreja_id;
   if(!validEntityId(church,env))return err("Selecione sua igreja.",400);
   const existing=await env.DB.prepare("SELECT id FROM pessoas WHERE user_id=? OR email=? COLLATE NOCASE").bind(user.id,user.email).first();
   if(existing)return err("Sua conta já possui cadastro. Procure a administração.",409);
   const pending=await env.DB.prepare("SELECT id FROM autorizacoes_acesso WHERE usuario_id=? AND status='PENDENTE'").bind(user.id).first();
   if(pending)return err("Você já tem uma solicitação em análise.",409);
   const recent=await env.DB.prepare("SELECT id FROM autorizacoes_acesso WHERE usuario_id=? AND igreja_id=? AND status='RECUSADO' AND decidido_em>?").bind(user.id,church,new Date(Date.now()-86400000).toISOString()).first();
   if(recent)return err("Sua solicitação foi recusada. Aguarde 24 horas para solicitar novamente a esta igreja.",429);
   const id=crypto.randomUUID();
   const inserted=await env.DB.prepare("INSERT INTO autorizacoes_acesso (id,usuario_id,igreja_id,status,solicitado_em) SELECT ?,?,id,'PENDENTE',? FROM igrejas WHERE id=? AND ativa=1 AND COALESCE(modo_demo,0)=0 AND NOT EXISTS (SELECT 1 FROM pessoas WHERE user_id=? OR email=? COLLATE NOCASE) ON CONFLICT DO NOTHING RETURNING id").bind(id,user.id,new Date().toISOString(),church,user.id,user.email).first();
   if(!inserted)return err("Igreja indisponível ou solicitação já existente.",409);
   await notify(env,church,"role","ADMIN","SOLICITACAO_ACESSO","Nova solicitação de acesso","Uma pessoa solicitou acesso à sua EBD.",null,"/administracao/aprovacoes");
   return reply({solicitacao:await env.DB.prepare(latest).bind(user.id).first()},201);
  }
  if(!path.startsWith("/api/access/admin"))return err("Operação indisponível.",404);
  const admin=await env.DB.prepare("SELECT p.igreja_id FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.user_id=? AND p.perfil='ADMIN' AND p.status='ATIVO' AND p.ativo=1 AND i.ativa=1").bind(user.id).first();
  if(!admin)return err("Somente o administrador da igreja pode autorizar acessos.",403);
  const church=admin.igreja_id;
  if(path==="/api/access/admin"&&method==="GET"){
   const rows=await env.DB.prepare("SELECT a.id,a.status,a.solicitado_em,a.decidido_em,u.nome,u.email FROM autorizacoes_acesso a JOIN usuarios u ON u.id=a.usuario_id WHERE a.igreja_id=? ORDER BY CASE WHEN a.status='PENDENTE' THEN 0 ELSE 1 END,a.solicitado_em DESC LIMIT 100").bind(church).all();
   return reply(rows.results);
  }
  const id=path.split("/")[4];
  if(method!=="POST"||!validId(id)||path!=="/api/access/admin/"+id)return err("Operação inválida.",400);
  const body=await req.json().catch(()=>null), decision=body?.decisao;
  if(!["APROVADO","RECUSADO"].includes(decision))return err("Decisão inválida.",400);
  const now=new Date().toISOString();
  if(decision==="RECUSADO"){
   const updated=await env.DB.prepare("UPDATE autorizacoes_acesso SET status='RECUSADO',decidido_em=?,decidido_por=? WHERE id=? AND igreja_id=? AND status='PENDENTE' RETURNING id").bind(now,user.id,id,church).first();
   return updated?reply({success:true}):err("Solicitação já analisada ou não encontrada.",409);
  }
  const classId=body?.classe_id||null;
  if(classId!==null&&(!validEntityId(classId,env)||!await env.DB.prepare("SELECT id FROM classes WHERE id=? AND igreja_id=? AND ativa=1").bind(classId,church).first()))return err("Classe inválida.",400);
  const personId=crypto.randomUUID();
  const statements=[
   env.DB.prepare("INSERT INTO pessoas (id,user_id,igreja_id,classe_id,nome,email,perfil,status,ativo,senha_temporaria) SELECT ?,u.id,a.igreja_id,?,u.nome,u.email,'ALUNO','ATIVO',1,0 FROM autorizacoes_acesso a JOIN usuarios u ON u.id=a.usuario_id JOIN igrejas i ON i.id=a.igreja_id WHERE a.id=? AND a.igreja_id=? AND a.status='PENDENTE' AND u.ativo=1 AND i.ativa=1 AND (? IS NULL OR EXISTS (SELECT 1 FROM classes c WHERE c.id=? AND c.igreja_id=a.igreja_id AND c.ativa=1)) ON CONFLICT DO NOTHING").bind(personId,classId,id,church,classId,classId),
   env.DB.prepare("UPDATE autorizacoes_acesso SET status='APROVADO',decidido_em=?,decidido_por=? WHERE id=? AND igreja_id=? AND status='PENDENTE' AND EXISTS(SELECT 1 FROM pessoas p WHERE p.id=? AND p.user_id=autorizacoes_acesso.usuario_id AND p.igreja_id=autorizacoes_acesso.igreja_id)").bind(now,user.id,id,church,personId)
  ];
  const results=await env.DB.batch(statements);
  if(results[1].meta.changes!==1)return err("Solicitação já analisada ou cadastro conflitante.",409);
  await notify(env,church,"person",personId,"ACESSO_APROVADO","Acesso autorizado","Sua solicitação foi aprovada. Bem-vindo à EBD!",null,"/inicio");
  return reply({success:true});
 }catch(e){console.error("access_preview",e?.message);return err("Não foi possível concluir a operação. Confira a configuração do D1.",503);}
}
