import {getSession} from "./auth-preview.mjs";
const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const err=(s,status)=>reply({error:s},status);
const id=v=>typeof v==="string"&&/^[0-9a-f-]{36}$/i.test(v);
function day(v){return typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;}
const view=r=>{const {nome,email,telefone,lesson_id,lesson_numero,lesson_titulo,lesson_data,lesson_classe_id,lesson_trimestre_id,...p}=r;return {...p,pessoas:{id:p.pessoa_id,nome,email,telefone},aula:lesson_id?{id:lesson_id,numero:lesson_numero,titulo:lesson_titulo,data:lesson_data,classe_id:lesson_classe_id,trimestre_id:lesson_trimestre_id}:undefined};};
const base="SELECT r.*,p.nome,p.email,p.telefone,a.id AS lesson_id,a.numero AS lesson_numero,a.titulo AS lesson_titulo,a.data AS lesson_data,a.classe_id AS lesson_classe_id,a.trimestre_id AS lesson_trimestre_id FROM presencas r JOIN pessoas p ON p.id=r.pessoa_id AND p.igreja_id=r.igreja_id LEFT JOIN aulas a ON a.id=r.aula_id LEFT JOIN trimestres t ON t.id=a.trimestre_id ";
export async function attendance(req,env){
 try{
  const url=new URL(req.url),method=req.method,resource=url.pathname.split("/")[3],q=url.searchParams;
  if(method!=="GET"&&req.headers.get("Origin")!==url.origin)return err("Origem inválida.",403);
  const user=await getSession(req,env);if(!user)return err("Sessão inválida.",401);
  const one=(sql,...args)=>env.DB.prepare(sql).bind(...args).first();
  const all=async(sql,...args)=>(await env.DB.prepare(sql).bind(...args).all()).results;
  const actor=await one("SELECT p.id,p.igreja_id,p.perfil,p.classe_id FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.user_id=? AND p.ativo=1 AND p.status='ATIVO' AND i.ativa=1",user.id);
  if(!actor)return err("Acesso não permitido.",403);
  const church=actor.igreja_id,teacher=actor.perfil==="PROFESSOR";
  const read=["ADMIN","SUPERINTENDENTE","SECRETARIO","PASTOR","PROFESSOR"].includes(actor.perfil);
  const write=["ADMIN","SUPERINTENDENTE","SECRETARIO","PROFESSOR"].includes(actor.perfil);
  const validate=["ADMIN","SUPERINTENDENTE"].includes(actor.perfil);
  const teacherScope=teacher?" AND a.professor_id=?":"";
  const lesson=(lid)=>one("SELECT a.id,a.classe_id,a.data,a.cancelada FROM aulas a JOIN trimestres t ON t.id=a.trimestre_id JOIN classes c ON c.id=a.classe_id AND c.igreja_id=t.igreja_id WHERE a.id=? AND t.igreja_id=?"+teacherScope,lid,church,...(teacher?[actor.id]:[]));
  const b=method==="GET"?null:await req.json().catch(()=>null);
  if(method!=="GET"&&(!b||typeof b!=="object"||Array.isArray(b)))return err("Dados inválidos.",400);
  if(resource==="config"&&method==="GET"){
   if(!read)return err("Acesso não permitido.",403);
   return reply(await one("SELECT id,nome,latitude,longitude,raio_metros,ativo FROM configuracoes_checkin WHERE igreja_id=? AND ativo=1",church));
  }
  if(resource==="roster"&&method==="GET"){
   if(!write)return err("Acesso não permitido.",403);
   const lid=q.get("aula_id");if(!id(lid))return err("Aula inválida.",400);
   const a=await lesson(lid);if(!a)return err("Aula não disponível para este perfil.",404);
   const rows=await all("SELECT id,igreja_id,classe_id,nome,email,telefone,perfil,status,ativo FROM pessoas WHERE igreja_id=? AND classe_id=? AND perfil='ALUNO' AND ativo=1 AND status='ATIVO' ORDER BY nome COLLATE NOCASE",church,a.classe_id);
   return reply(rows.map(p=>({...p,ativo:true,telefone:p.telefone??""})));
  }
  if(resource==="list"&&method==="GET"){
   const mine=q.get("mine")==="1";
   if(!mine&&!read)return err("Acesso não permitido.",403);
   let where="WHERE r.igreja_id=? AND (r.aula_id IS NULL OR t.igreja_id=r.igreja_id)",args=[church];
   if(mine){where+=" AND r.pessoa_id=?";args.push(actor.id);}
   else if(teacher){where+=" AND a.professor_id=?";args.push(actor.id);}
   const lids=q.get("aulas");
   if(lids){const ids=[...new Set(lids.split(","))];if(ids.length>80||ids.some(x=>!id(x)))return err("Filtro de aulas inválido.",400);where+=" AND r.aula_id IN ("+ids.map(()=>"?").join(",")+")";args.push(...ids);}
   if(q.get("legacy")==="1")where+=" AND r.aula_id IS NULL";
   for(const [k,op] of [["inicio",">="],["fim","<="]]){const v=q.get(k);if(v){if(!day(v))return err("Data inválida.",400);where+=" AND r.data"+op+"?";args.push(v);}}
   return reply((await all(base+where+" ORDER BY r.data DESC,r.hora_checkin DESC,r.id",...args)).map(view));
  }
  if(resource==="manual"&&(method==="POST"||method==="DELETE")){
   if(!write)return err("Acesso não permitido.",403);
   const pid=b.pessoa_id,lid=b.aula_id??null;
   if(!id(pid)||(lid!==null&&!id(lid)))return err("Pessoa ou aula inválida.",400);
   if(!lid&&teacher)return err("Professor deve selecionar uma aula.",403);
   const a=lid?await lesson(lid):null;
   if(lid&&!a)return err("Aula não disponível para este perfil.",404);
   if(a&&Number(a.cancelada)===1)return err("Aula cancelada.",409);
   const data=a?.data??b.data;if(!day(data))return err("Data inválida.",400);
   if(method==="DELETE"){
    const row=await one("DELETE FROM presencas WHERE igreja_id=? AND pessoa_id=? AND aula_id IS ?"+(lid?"":" AND data=?")+" AND tipo_registro='CHAMADA' RETURNING id",church,pid,lid,...(lid?[]:[data]));
    if(!row){const old=await one("SELECT id,tipo_registro FROM presencas WHERE igreja_id=? AND pessoa_id=? AND aula_id IS ?"+(lid?"":" AND data=?"),church,pid,lid,...(lid?[]:[data]));if(old)return err("Check-in deve ser tratado no histórico de validação.",409);}
    return reply({ok:true});
   }
   const target=await one("SELECT id FROM pessoas WHERE id=? AND igreja_id=? AND ativo=1 AND status='ATIVO'"+(a?" AND classe_id=? AND perfil='ALUNO'":""),pid,church,...(a?[a.classe_id]:[]));
   if(!target)return err("Aluno não pertence à turma ou está inativo.",404);
   const now=new Date().toISOString();
   const row=await one("INSERT INTO presencas(id,igreja_id,pessoa_id,aula_id,data,tipo_registro,registrado_por,status_validacao,validado_por,validado_em) VALUES(?,?,?,?,?,'CHAMADA',?,'VALIDADO',?,?) ON CONFLICT DO NOTHING RETURNING *",crypto.randomUUID(),church,pid,lid,data,actor.id,actor.id,now);
   if(row)return reply(row,201);
   const existing=await one("SELECT * FROM presencas WHERE igreja_id=? AND pessoa_id=? AND aula_id IS ?"+(lid?"":" AND data=?"),church,pid,lid,...(lid?[]:[data]));
   if(existing?.status_validacao==="REJEITADO")return err("Presença rejeitada. Valide pelo histórico.",409);
   return existing?reply(existing):err("Não foi possível registrar presença.",409);
  }
  if(resource==="validate"&&method==="POST"){
   if(!validate)return err("Acesso não permitido.",403);
   if(!id(b.id)||!["VALIDADO","REJEITADO"].includes(b.status))return err("Dados inválidos.",400);
   const obs=b.status==="REJEITADO"?String(b.observacao??"").trim().slice(0,1000)||null:null;
   const row=await one("UPDATE presencas SET status_validacao=?,validado_por=?,validado_em=?,observacao_validacao=? WHERE id=? AND igreja_id=? RETURNING *",b.status,actor.id,new Date().toISOString(),obs,b.id,church);
   return row?reply(row):err("Presença não encontrada.",404);
  }
  return err("Operação indisponível.",404);
 }catch(e){console.error("attendance_preview",e?.message);return err("Não foi possível concluir a operação de presença. Confira a estrutura D1.",503);}
}
