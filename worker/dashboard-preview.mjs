import {getSession} from "./auth-preview.mjs";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
export async function dashboard(req,env){
 try{
  if(req.method!=="GET")return json({error:"Método inválido."},405);
  const user=await getSession(req,env);if(!user)return json({error:"Sessão inválida."},401);
  const one=(sql,...args)=>env.DB.prepare(sql).bind(...args).first();
  const all=async(sql,...args)=>(await env.DB.prepare(sql).bind(...args).all()).results;
  const actor=await one("SELECT p.id,p.igreja_id,p.perfil FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.user_id=? AND p.ativo=1 AND p.status='ATIVO' AND i.ativa=1",user.id);
  if(!actor||!["ADMIN","SUPERINTENDENTE","PASTOR","SECRETARIO"].includes(actor.perfil))return json({error:"Acesso não permitido."},403);
  const church=actor.igreja_id;
  const [pessoas,classes,trimestres,aulas,presencas]=await Promise.all([
   all("SELECT id,nome,classe_id,perfil,ativo,status,criado_em FROM pessoas WHERE igreja_id=?",church),
   all("SELECT id,nome,ativa FROM classes WHERE igreja_id=? ORDER BY nome COLLATE NOCASE",church),
   all("SELECT id,numero,ano,tema,ativo FROM trimestres WHERE igreja_id=? ORDER BY ano DESC,numero DESC",church),
   all("SELECT a.id,a.trimestre_id,a.classe_id,a.numero,a.titulo,a.data,a.hora_inicio,a.hora_fim,a.professor_id FROM aulas a JOIN trimestres t ON t.id=a.trimestre_id JOIN classes c ON c.id=a.classe_id AND c.igreja_id=t.igreja_id WHERE t.igreja_id=? AND a.cancelada=0",church),
   all("SELECT r.id,r.pessoa_id,r.aula_id,r.data,r.tipo_registro,r.status_validacao,COALESCE(r.hora_checkin,r.validado_em,r.data) AS criado_em FROM presencas r JOIN aulas a ON a.id=r.aula_id JOIN trimestres t ON t.id=a.trimestre_id JOIN pessoas p ON p.id=r.pessoa_id AND p.igreja_id=r.igreja_id WHERE r.igreja_id=? AND t.igreja_id=r.igreja_id AND a.cancelada=0",church)
  ]);
  const parts=Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date()).map(p=>[p.type,p.value]));
  return json({hoje:parts.year+"-"+parts.month+"-"+parts.day,hora:parts.hour+":"+parts.minute,pessoas:pessoas.map(p=>({...p,ativo:Number(p.ativo)===1})),classes:classes.map(c=>({...c,ativa:Number(c.ativa)===1})),trimestres:trimestres.map(t=>({...t,ativo:Number(t.ativo)===1})),aulas,presencas});
 }catch(e){console.error("dashboard_preview",e?.message);return json({error:"Não foi possível carregar os indicadores do D1."},503);}
}
