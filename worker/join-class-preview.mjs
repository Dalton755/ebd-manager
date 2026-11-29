import { getSession } from "./auth-preview.mjs";
const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const err=(error,status)=>reply({error},status);
export async function joinClass(req,env){
 try{
  if(req.method!=="POST")return err("Método inválido.",405);
  if(req.headers.get("Origin")!==new URL(req.url).origin)return err("Origem inválida.",403);
  const user=await getSession(req,env);
  if(!user)return err("Entre com Google para continuar.",401);
  let body;try{body=await req.json();}catch{return err("Dados inválidos.",400);}
  const codigo=body?.codigo;
  if(typeof codigo!=="string"||!/^\d{8}$/.test(codigo))return err("Número da classe inválido.",400);
  // Limit attempts per authenticated identity, in fixed ten-minute windows.
  const window=Math.floor(Date.now()/600000);
  const attempt=await env.DB.prepare("INSERT INTO tentativas_classe (usuario_id,janela,total) VALUES (?,?,1) ON CONFLICT(usuario_id) DO UPDATE SET janela=excluded.janela,total=CASE WHEN tentativas_classe.janela=excluded.janela THEN tentativas_classe.total+1 ELSE 1 END WHERE tentativas_classe.janela<>excluded.janela OR tentativas_classe.total<10 RETURNING total").bind(user.id,window).first();
  if(!attempt)return err("Muitas tentativas. Tente novamente em alguns minutos.",429);
  const c=await env.DB.prepare("SELECT c.id,c.nome,c.igreja_id,i.nome AS igreja_nome FROM classes c JOIN igrejas i ON i.id=c.igreja_id WHERE c.codigo_acesso=? AND c.ativa=1 AND i.ativa=1 AND COALESCE(i.modo_demo,0)=0").bind(codigo).first();
  if(!c)return err("Número da classe não encontrado.",404);
  const existing=await env.DB.prepare("SELECT id,user_id,igreja_id,classe_id,nome,email,perfil,status,ativo FROM pessoas WHERE user_id=? OR email=? COLLATE NOCASE LIMIT 1").bind(user.id,user.email).first();
  if(existing && !(existing.user_id===user.id && existing.perfil==="ALUNO" && existing.status==="ATIVO" && existing.ativo===1 && existing.classe_id===c.id && existing.igreja_id===c.igreja_id))return err("Sua conta já possui um cadastro. Procure a secretaria para alterar o vínculo.",409);
  if(!existing){
   await env.DB.prepare("INSERT INTO pessoas (id,user_id,igreja_id,classe_id,nome,email,perfil,status,ativo,senha_temporaria) SELECT ?,?,c.igreja_id,c.id,?,?,'ALUNO','ATIVO',1,0 FROM classes c JOIN igrejas i ON i.id=c.igreja_id WHERE c.id=? AND c.codigo_acesso=? AND c.ativa=1 AND i.ativa=1 AND COALESCE(i.modo_demo,0)=0 ON CONFLICT DO NOTHING").bind(crypto.randomUUID(),user.id,user.nome,user.email,c.id,codigo).run();
  }
  const pessoa=await env.DB.prepare("SELECT id,nome,email,perfil,classe_id,igreja_id FROM pessoas WHERE user_id=? AND igreja_id=? AND classe_id=? AND perfil='ALUNO' AND status='ATIVO' AND ativo=1").bind(user.id,c.igreja_id,c.id).first();
  if(!pessoa)return err("Não foi possível vincular a conta. Procure a secretaria.",409);
  return reply({pessoa,classe:{id:c.id,nome:c.nome},igreja:{id:c.igreja_id,nome:c.igreja_nome}});
 }catch(e){console.error("join_class_preview",e?.message);return err("Não foi possível entrar na classe.",503);}
}
