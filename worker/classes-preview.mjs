import { getSession } from "./auth-preview.mjs";
const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const err=(error,status)=>reply({error},status);
const rolesRead=["ADMIN","SUPERINTENDENTE","PASTOR","SECRETARIO","PROFESSOR"];
const rolesWrite=["ADMIN","SUPERINTENDENTE"];
const view=(row,role)=>{const {codigo_acesso,...rest}=row;return {...rest,ativa:row.ativa===1,...(role!=="PASTOR"?{codigo_acesso}:{})};};
const fields="id,igreja_id,nome,descricao,idade_minima,idade_maxima,cor,codigo_acesso,ativa,created_at,updated_at";
export async function classes(req,env) {
 try{
  const url=new URL(req.url), method=req.method;
  if(method!=="GET" && req.headers.get("Origin")!==url.origin) return err("Origem inválida.",403);
  const session=await getSession(req,env);
  if(!session)return err("Sessão inválida.",401);
  const p=await env.DB.prepare("SELECT p.igreja_id,p.perfil FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.user_id=? AND p.ativo=1 AND p.status='ATIVO' AND i.ativa=1").bind(session.id).first();
  if(!p||!rolesRead.includes(p.perfil))return err("Acesso não permitido.",403);
  const parts=url.pathname.split("/").filter(Boolean);
  const id=parts[2];
  if(id && !/^[0-9a-f-]{36}$/i.test(id))return err("Classe inválida.",400);
  if(method==="GET" && !id && parts.length===2){
    const rows=await env.DB.prepare("SELECT "+fields+" FROM classes WHERE igreja_id=? AND ativa=1 ORDER BY nome COLLATE NOCASE").bind(p.igreja_id).all();
    return reply(rows.results.map(row=>view(row,p.perfil)));
  }
  if(method==="GET" && id && parts.length===4 && parts[3]==="student-count"){
    const row=await env.DB.prepare("SELECT COUNT(p.id) AS total FROM classes c LEFT JOIN pessoas p ON p.igreja_id=c.igreja_id AND p.classe_id=c.id AND p.perfil='ALUNO' AND p.ativo=1 WHERE c.id=? AND c.igreja_id=? AND c.ativa=1 GROUP BY c.id").bind(id,p.igreja_id).first();
    return row?reply({count:row.total}):err("Classe não encontrada.",404);
  }
  if(!rolesWrite.includes(p.perfil))return err("Você não possui permissão para gerenciar classes.",403);
  if(method==="DELETE" && id && parts.length===3){
    const row=await env.DB.prepare("UPDATE classes SET ativa=0,updated_at=? WHERE id=? AND igreja_id=? AND ativa=1 RETURNING "+fields).bind(new Date().toISOString(),id,p.igreja_id).first();
    return row?reply(view(row,p.perfil)):err("Classe não encontrada.",404);
  }
  if((method==="POST"&&!id&&parts.length===2)||(method==="PATCH"&&id&&parts.length===3)){
    let body;
    try{body=await req.json();}catch{return err("Dados inválidos.",400);}
    if(!body||typeof body.nome!=="string")return err("Informe o nome da classe.",400);
    const nome=body.nome.trim(), descricao=typeof body.descricao==="string"?body.descricao.trim():"";
    const min=body.idade_minima??0,max=body.idade_maxima??0;
    if(!nome||nome.length>150||descricao.length>5000||!Number.isInteger(min)||!Number.isInteger(max)||min<0||max<0||min>130||max>130||(max!==0&&min>max))return err("Confira o nome e as idades da classe.",400);
    const now=new Date().toISOString();
    if(method==="PATCH"){
      const row=await env.DB.prepare("UPDATE classes SET nome=?,descricao=?,idade_minima=?,idade_maxima=?,updated_at=? WHERE id=? AND igreja_id=? AND ativa=1 RETURNING "+fields).bind(nome,descricao,min,max,now,id,p.igreja_id).first();
      return row?reply(view(row,p.perfil)):err("Classe não encontrada.",404);
    }
    for(let i=0;i<8;i++){
      const code=String(10000000+crypto.getRandomValues(new Uint32Array(1))[0]%90000000);
      const row=await env.DB.prepare("INSERT INTO classes (id,igreja_id,nome,descricao,idade_minima,idade_maxima,codigo_acesso,ativa,created_at,updated_at) VALUES (?,?,?,?,?,?,?,1,?,?) ON CONFLICT(codigo_acesso) DO NOTHING RETURNING "+fields).bind(crypto.randomUUID(),p.igreja_id,nome,descricao,min,max,code,now,now).first();
      if(row)return reply(view(row,p.perfil),201);
    }
    return err("Não foi possível gerar um número único.",503);
  }
  return err("Operação não disponível.",404);
 }catch(e){console.error("classes_preview",e?.message);return err("Não foi possível concluir a operação.",500);}
}
