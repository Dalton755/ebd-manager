import {getSession} from "./auth-preview.mjs";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
const emptyFrequency=()=>({totalAulas:0,presencas:0,faltas:0,sequencia:0,participouUltima:false});
const lessonView=r=>{const {professor_nome,classe_nome,...a}=r;return {...a,cancelada:Number(a.cancelada)===1,professor:a.professor_id&&professor_nome?{id:a.professor_id,nome:professor_nome}:null,classe:{id:a.classe_id,nome:classe_nome}};};
function homeView(a,pdf){return {id:a.id,numero:a.numero,titulo:a.titulo,data:a.data,horario:a.hora_inicio&&a.hora_fim?a.hora_inicio.slice(0,5)+" às "+a.hora_fim.slice(0,5):"Horário não definido",link_drive:a.link_drive,imagem_path:a.imagem_path??null,imagem_nome:a.imagem_nome??null,imagem_posicao_x:a.imagem_posicao_x??50,imagem_posicao_y:a.imagem_posicao_y??50,imagem_zoom:Number(a.imagem_zoom??1),professor:a.professor?.nome??null,apresentacao_publicada:!!pdf?.arquivo_path,tem_apresentacao:!!pdf?.arquivo_path};}
export function buildOverview(trimestre,classe,aulas,pdfs,presencas,hoje,perfil){
 const ordered=[...aulas].sort((a,b)=>a.data.localeCompare(b.data)||String(a.hora_inicio??"").localeCompare(String(b.hora_inicio??""))||a.numero-b.numero);
 const next=ordered.find(a=>a.data>=hoje);
 const ids=new Set(presencas.filter(r=>r.status_validacao==="VALIDADO").map(r=>r.aula_id));
 const completed=ordered.filter(a=>a.data<hoje||(a.data===hoje&&ids.has(a.id)));
 const total=completed.length, attended=completed.filter(a=>ids.has(a.id)).length;
 let streak=0;for(let i=total-1;i>=0&&ids.has(completed[i].id);i--)streak++;
 const reason=perfil==="ALUNO"&&!classe?"sem_classe":!trimestre?"sem_trimestre":!aulas.length?"sem_aulas":null;
 return {trimestre,classe,aulas:ordered,apresentacoes:pdfs,motivo:reason,proximaAula:next?homeView(next,pdfs[next.id]):null,frequencia:{totalAulas:total,presencas:attended,faltas:total-attended,sequencia:streak,participouUltima:total>0&&ids.has(completed[total-1].id)},escala:perfil==="PROFESSOR"?ordered.filter(a=>a.data>=hoje).map(a=>homeView(a,pdfs[a.id])):[]};
}
export async function studentPortal(req,env){
 try{
  if(req.method!=="GET")return json({error:"Método inválido."},405);
  const user=await getSession(req,env);if(!user)return json({error:"Sessão inválida."},401);
  const one=(sql,...args)=>env.DB.prepare(sql).bind(...args).first();
  const all=async(sql,...args)=>(await env.DB.prepare(sql).bind(...args).all()).results;
  const actor=await one("SELECT p.id,p.igreja_id,p.classe_id,p.perfil FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.user_id=? AND p.status='ATIVO' AND p.ativo=1 AND i.ativa=1",user.id);
  if(!actor||!["ALUNO","PROFESSOR","ADMIN","SUPERINTENDENTE","PASTOR","SECRETARIO"].includes(actor.perfil))return json({error:"Acesso não permitido."},403);
  const church=actor.igreja_id,student=actor.perfil==="ALUNO",teacher=actor.perfil==="PROFESSOR";
  const classe=actor.classe_id?await one("SELECT id,nome FROM classes WHERE id=? AND igreja_id=? AND ativa=1",actor.classe_id,church):null;
  const q=await one("SELECT id,numero,ano,tema,ativo,created_at,updated_at FROM trimestres WHERE igreja_id=? AND ativo=1 ORDER BY ano DESC,numero DESC LIMIT 1",church);
  const trimestre=q?{...q,ativo:true}:null;
  const hoje=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  if(!trimestre||(student&&!classe))return json(buildOverview(trimestre,classe,[],{},[],hoje,actor.perfil));
  const scope=student?" AND a.classe_id=?":teacher?" AND a.professor_id=?":"";
  const args=[church,trimestre.id,...(student?[classe.id]:teacher?[actor.id]:[])];
  const joins=" FROM aulas a JOIN trimestres t ON t.id=a.trimestre_id JOIN classes c ON c.id=a.classe_id AND c.igreja_id=t.igreja_id ";
  const where=" WHERE t.igreja_id=? AND t.id=? AND t.ativo=1 AND a.cancelada=0 AND c.ativa=1"+scope;
  const [rows,materials,records]=await Promise.all([
   all("SELECT a.*,p.nome AS professor_nome,c.nome AS classe_nome"+joins+" LEFT JOIN pessoas p ON p.id=a.professor_id AND p.igreja_id=t.igreja_id"+where,...args),
   all("SELECT pdf.*"+joins+" JOIN apresentacoes_aula pdf ON pdf.aula_id=a.id"+where,...args),
   all("SELECT r.aula_id,r.status_validacao"+joins+" JOIN presencas r ON r.aula_id=a.id AND r.igreja_id=t.igreja_id"+where+" AND r.pessoa_id=?",...args,actor.id)
  ]);
  const result=buildOverview(trimestre,classe,rows.map(lessonView),Object.fromEntries(materials.map(r=>[r.aula_id,r])),records,hoje,actor.perfil);
  if(student&&classe){const tema=await one("SELECT tema FROM trimestres_classes WHERE trimestre_id=? AND classe_id=?",trimestre.id,classe.id);if(tema?.tema)result.trimestre={...trimestre,tema:tema.tema};}
  return json(result);
 }catch(e){console.error("student_portal_preview",e?.message);return json({error:"Não foi possível carregar sua área. Confira a estrutura D1."},503);}
}
