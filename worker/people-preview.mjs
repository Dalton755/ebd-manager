import {getSession} from "./auth-preview.mjs";
const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const err=(error,status)=>reply({error},status);
const fields="id,igreja_id,classe_id,nome,email,telefone,perfil,status,ativo,senha_temporaria,criado_em";
const view=r=>({...r,telefone:r.telefone??"",ativo:r.ativo===1,senha_temporaria:r.senha_temporaria===1});
const valid=s=>typeof s==="string"&&/^[0-9a-f-]{36}$/i.test(s);
const roles=["ADMIN","PASTOR","SUPERINTENDENTE","SECRETARIO","PROFESSOR","ALUNO"];
const readRoles=["ADMIN","PASTOR","SUPERINTENDENTE","SECRETARIO"];
export async function people(req,env){
 try{
  const url=new URL(req.url),method=req.method,parts=url.pathname.split("/").filter(Boolean);
  if(method!=="GET"&&req.headers.get("Origin")!==url.origin)return err("Origem inválida.",403);
  const user=await getSession(req,env);
  if(!user)return err("Sessão inválida.",401);
  const actor=await env.DB.prepare("SELECT p.id,p.igreja_id,p.perfil FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.user_id=? AND p.status='ATIVO' AND p.ativo=1 AND i.ativa=1").bind(user.id).first();
  if(!actor)return err("Acesso não permitido.",403);
  const church=actor.igreja_id, admin=actor.perfil==="ADMIN", classManager=admin||actor.perfil==="SUPERINTENDENTE";
  if(method==="GET"&&parts.length===2){
   if(!readRoles.includes(actor.perfil))return err("Acesso não permitido.",403);
   const rows=await env.DB.prepare("SELECT "+fields+" FROM pessoas WHERE igreja_id=? AND ativo=1 ORDER BY nome COLLATE NOCASE").bind(church).all();
   return reply(rows.results.map(view));
  }
  if(method==="GET"&&parts[2]==="students"&&parts.length===3){
   if(!classManager)return err("Acesso não permitido.",403);
   const classId=url.searchParams.get("classe_id");
   if(classId!==null&&!valid(classId))return err("Classe inválida.",400);
   const rows=await env.DB.prepare("SELECT "+fields+" FROM pessoas WHERE igreja_id=? AND perfil='ALUNO' AND status='ATIVO' AND ativo=1 AND classe_id IS ? ORDER BY nome COLLATE NOCASE").bind(church,classId).all();
   return reply(rows.results.map(view));
  }
  const id=parts[2];
  if(!valid(id))return err("Pessoa inválida. Novos acessos devem ser autorizados pelo administrador.",400);
  if(method==="PATCH"&&parts[3]==="class"&&parts.length===4){
   if(!classManager)return err("Acesso não permitido.",403);
   const body=await req.json().catch(()=>null);
   if(!body||!("classe_id" in body))return err("Dados inválidos.",400);
   const cid=body.classe_id;
   if(cid!==null&&!valid(cid))return err("Classe inválida.",400);
   const row=await env.DB.prepare("UPDATE pessoas SET classe_id=? WHERE id=? AND igreja_id=? AND perfil='ALUNO' AND status='ATIVO' AND ativo=1 AND (? IS NULL OR (classe_id IS NULL AND EXISTS(SELECT 1 FROM classes c WHERE c.id=? AND c.igreja_id=pessoas.igreja_id AND c.ativa=1))) RETURNING "+fields).bind(cid,id,church,cid,cid).first();
   return row?reply(view(row)):err("Aluno ou classe indisponível.",409);
  }
  if(!admin||parts.length!==3)return err("Somente o administrador pode editar pessoas.",403);
  const target=await env.DB.prepare("SELECT "+fields+" FROM pessoas WHERE id=? AND igreja_id=? AND ativo=1").bind(id,church).first();
  if(!target)return err("Pessoa não encontrada.",404);
  if(method==="DELETE"){
   if(id===actor.id||target.perfil==="ADMIN")return err("Não é possível inativar esta conta administrativa.",403);
   const row=await env.DB.prepare("UPDATE pessoas SET ativo=0,status='INATIVO' WHERE id=? AND igreja_id=? AND perfil<>'ADMIN' AND ativo=1 RETURNING "+fields).bind(id,church).first();
   return row?reply(view(row)):err("Pessoa indisponível.",409);
  }
  if(method==="PATCH"){
   const b=await req.json().catch(()=>null);
   if(!b||typeof b!=="object")return err("Dados inválidos.",400);
   const role=b.perfil??target.perfil, nome=typeof b.nome==="string"?b.nome.trim():target.nome, tel=typeof b.telefone==="string"?b.telefone.trim():target.telefone??"";
   if(!roles.includes(role)||nome.length<3||nome.length>150||tel.length>30)return err("Confira os dados da pessoa.",400);
   if((id===actor.id||target.perfil==="ADMIN"||role==="ADMIN")&&role!==target.perfil)return err("A alteração de perfil administrativo não está disponível nesta etapa.",403);
   if(typeof b.email==="string"&&b.email.trim().toLowerCase()!==target.email.toLowerCase())return err("O e-mail da conta Google não pode ser alterado aqui.",400);
   const cid=role==="ALUNO"?("classe_id" in b?b.classe_id:target.classe_id):null;
   if(cid!==null&&!valid(cid))return err("Classe inválida.",400);
   const row=await env.DB.prepare("UPDATE pessoas SET nome=?,telefone=?,perfil=?,classe_id=? WHERE id=? AND igreja_id=? AND ativo=1 AND perfil=? AND (? IS NULL OR EXISTS(SELECT 1 FROM classes c WHERE c.id=? AND c.igreja_id=pessoas.igreja_id AND c.ativa=1)) RETURNING "+fields).bind(nome,tel,role,cid,id,church,target.perfil,cid,cid).first();
   return row?reply(view(row)):err("Cadastro alterado por outro usuário ou classe inválida.",409);
  }
  return err("Operação indisponível.",405);
 }catch(e){console.error("people_preview",e?.message);return err("Não foi possível concluir a operação.",503);}
}
