// Integração EBD Manager ↔ Igreja ADVE (Missão 08.2 da Igreja ADVE). OPCIONAL: sem configuração completa, todas as
// rotas respondem 503 "não configurado" e o restante do EBD Manager segue igual. Protocolo nethanel-sig v1.
// O EBD Manager continua a fonte oficial: a ADVE só LÊ, e só de quem vinculou a conta com código e consentimento.
// Não há notas/avaliações no EBD Manager: `grades` vai sempre null (documentado no contrato).
import {getSession} from "./auth-preview.mjs";
import {sign,verify,signResponse,verifyResponse,sha256Hex} from "./nethanel-sig.mjs";

const PROFILES=["ALUNO","PROFESSOR","ADMIN","SUPERINTENDENTE","PASTOR","SECRETARIO"];
const SUBJECT_RE=/^ebd_[0-9a-f]{40}$/;
const json=(v,status=200)=>Response.json(v,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
const secrets=env=>({A:env.ADVE_KEY_A&&env.ADVE_KEY_A.length>=32?env.ADVE_KEY_A:undefined,B:env.ADVE_KEY_B&&env.ADVE_KEY_B.length>=32?env.ADVE_KEY_B:undefined});
export function adveConfigured(env){const s=secrets(env);return !!(env.DB&&env.ADVE_BASE_URL&&/^https:\/\/[^/:]+(\/|$)/.test(env.ADVE_BASE_URL)&&env.ADVE_SERVICE_ID&&env.EBD_SERVICE_ID&&env.ADVE_IGREJA_ID&&(s.A||s.B));}
const activeKey=env=>env.ADVE_ACTIVE_KEY_ID==="B"&&secrets(env).B?"B":"A";
const appUrl=env=>env.EBD_PUBLIC_URL&&/^https:\/\//.test(env.EBD_PUBLIC_URL)?env.EBD_PUBLIC_URL:"https://ebd.nethanel.com.br";
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());

async function tables(env){await env.DB.batch([
 env.DB.prepare("CREATE TABLE IF NOT EXISTS adve_vinculos (pessoa_id TEXT PRIMARY KEY NOT NULL, subject TEXT NOT NULL UNIQUE, escopos TEXT NOT NULL, vinculado_em TEXT NOT NULL)"),
 env.DB.prepare("CREATE TABLE IF NOT EXISTS adve_nonces (servico TEXT NOT NULL, nonce TEXT NOT NULL, expira INTEGER NOT NULL, PRIMARY KEY (servico, nonce))"),
]);}
/** Identificador opaco e estável enviado à ADVE (nunca o ID interno, o nome ou o e-mail). */
export const subjectFor=async pessoaId=>"ebd_"+(await sha256Hex("ebd-adve:"+pessoaId)).slice(0,40);

/** Chamada assinada à ADVE, com tempo-limite e resposta obrigatoriamente assinada. */
export async function callAdve(env,method,path,body){
 const keyId=activeKey(env),secret=secrets(env)[keyId];
 const raw=body===undefined?"":JSON.stringify(body);
 const headers=await sign({service:env.EBD_SERVICE_ID,keyId,secret,method,pathAndQuery:path,body:raw});
 let res;
 try{res=await fetch(new URL(path,env.ADVE_BASE_URL),{method,redirect:"manual",headers:{...headers,Accept:"application/json",...(raw?{"Content-Type":"application/json"}:{})},...(raw?{body:raw}:{}),signal:AbortSignal.timeout(6000)});}
 catch(e){return {ok:false,status:0,data:{error:e?.name==="TimeoutError"?"tempo_esgotado":"adve_indisponivel"}};}
 const text=(await res.text()).slice(0,262144);
 if(!(await verifyResponse(res,text,{secret,keyId,expectedService:env.ADVE_SERVICE_ID,nonce:headers["X-Nethanel-Nonce"],pathAndQuery:path})))return {ok:false,status:res.status,data:{error:"resposta_sem_assinatura_valida"}};
 let data=null;try{data=text?JSON.parse(text):null;}catch{data=null;}
 return {ok:res.ok,status:res.status,data};
}

const hhmm=t=>typeof t==="string"&&t.length>=5?t.slice(0,5):null;
async function activeQuarter(env,church){return env.DB.prepare("SELECT id,numero,ano,tema FROM trimestres WHERE igreja_id=? AND ativo=1 ORDER BY ano DESC,numero DESC LIMIT 1").bind(church).first();}

/** Dados da própria pessoa vinculada (nunca de outra): classe, trimestre, próxima aula e, se consentido, presença. */
export async function studentView(env,pessoaId,include){
 const church=env.ADVE_IGREJA_ID;
 const p=await env.DB.prepare("SELECT p.id,p.classe_id FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.id=? AND p.igreja_id=? AND p.status='ATIVO' AND p.ativo=1 AND i.ativa=1").bind(pessoaId,church).first();
 if(!p)return null;
 const classe=p.classe_id?await env.DB.prepare("SELECT id,nome FROM classes WHERE id=? AND igreja_id=? AND ativa=1").bind(p.classe_id,church).first():null;
 const q=await activeQuarter(env,church);
 let next=null,dates={first:null,last:null},attendance=null;
 if(q&&classe){
  const tema=await env.DB.prepare("SELECT tema FROM trimestres_classes WHERE trimestre_id=? AND classe_id=?").bind(q.id,classe.id).first();
  if(tema?.tema)q.tema=tema.tema;
  dates=await env.DB.prepare("SELECT MIN(data) AS first,MAX(data) AS last FROM aulas WHERE trimestre_id=? AND classe_id=? AND cancelada=0").bind(q.id,classe.id).first()??dates;
  next=await env.DB.prepare("SELECT a.titulo,a.data,a.hora_inicio,a.hora_fim,a.link_drive,pr.nome AS professor FROM aulas a LEFT JOIN pessoas pr ON pr.id=a.professor_id AND pr.igreja_id=? WHERE a.trimestre_id=? AND a.classe_id=? AND a.cancelada=0 AND a.data>=? ORDER BY a.data,a.hora_inicio LIMIT 1").bind(church,q.id,classe.id,today()).first();
  if(include.has("attendance")){
   const rows=(await env.DB.prepare("SELECT a.data,EXISTS(SELECT 1 FROM presencas r WHERE r.aula_id=a.id AND r.pessoa_id=? AND r.igreja_id=? AND r.status_validacao='VALIDADO') AS presente FROM aulas a WHERE a.trimestre_id=? AND a.classe_id=? AND a.cancelada=0 AND a.data<? ORDER BY a.data DESC LIMIT 60").bind(p.id,church,q.id,classe.id,today()).all()).results;
   attendance=rows.map(r=>({date:r.data,present:Number(r.presente)===1}));
  }
 }
 const teacher=next?.professor??null;
 const schedule=next&&hhmm(next.hora_inicio)?hhmm(next.hora_inicio)+(hhmm(next.hora_fim)?" às "+hhmm(next.hora_fim):""):null;
 return {
  linked:true,
  class:classe?{name:classe.nome,teacher:teacher?String(teacher).split(/\s+/).slice(0,2).join(" "):null,schedule}:null,
  quarter:q?{name:`${q.numero}º trimestre de ${q.ano}${q.tema?" — "+q.tema:""}`,startsOn:dates.first??null,endsOn:dates.last??null}:null,
  nextLesson:next?{date:next.data,title:next.titulo,theme:q?.tema||null,materialUrl:typeof next.link_drive==="string"&&/^https:\/\//.test(next.link_drive)?next.link_drive:null}:null,
  attendance,
  grades:null,
  appUrl:appUrl(env),
 };
}

/** Agregados para a superintendência da ADVE: só números e escala, sem dado individual de aluno. */
export async function summaryView(env){
 const church=env.ADVE_IGREJA_ID;
 const one=(sql,...a)=>env.DB.prepare(sql).bind(...a).first();
 const classes=(await one("SELECT COUNT(*) AS n FROM classes WHERE igreja_id=? AND ativa=1",church))?.n??0;
 const students=(await one("SELECT COUNT(*) AS n FROM pessoas p JOIN classes c ON c.id=p.classe_id AND c.igreja_id=p.igreja_id AND c.ativa=1 WHERE p.igreja_id=? AND p.perfil='ALUNO' AND p.status='ATIVO' AND p.ativo=1",church))?.n??0;
 const q=await activeQuarter(env,church);
 let rate=null,upcoming=[];
 if(q){
  const t=today();
  const exp=await one("SELECT COUNT(*) AS n FROM aulas a JOIN pessoas p ON p.classe_id=a.classe_id AND p.igreja_id=? AND p.perfil='ALUNO' AND p.status='ATIVO' AND p.ativo=1 WHERE a.trimestre_id=? AND a.cancelada=0 AND a.data<?",church,q.id,t);
  const got=await one("SELECT COUNT(DISTINCT r.aula_id||':'||r.pessoa_id) AS n FROM presencas r JOIN aulas a ON a.id=r.aula_id JOIN pessoas p ON p.id=r.pessoa_id AND p.perfil='ALUNO' WHERE r.igreja_id=? AND a.trimestre_id=? AND a.cancelada=0 AND a.data<? AND r.status_validacao='VALIDADO'",church,q.id,t);
  if(exp?.n>0)rate=Math.min(1,Math.round(((got?.n??0)/exp.n)*1000)/1000);
  upcoming=(await env.DB.prepare("SELECT a.data,a.titulo,c.nome AS classe,pr.nome AS professor FROM aulas a JOIN classes c ON c.id=a.classe_id AND c.igreja_id=? AND c.ativa=1 LEFT JOIN pessoas pr ON pr.id=a.professor_id AND pr.igreja_id=c.igreja_id WHERE a.trimestre_id=? AND a.cancelada=0 AND a.data>=? ORDER BY a.data,a.hora_inicio LIMIT 10").bind(church,q.id,t).all()).results
   .map(r=>({date:r.data,className:r.classe,teacher:r.professor?String(r.professor).split(/\s+/).slice(0,2).join(" "):null,title:r.titulo??null}));
 }
 return {classes:Number(classes),students:Number(students),attendanceRate:rate,upcoming,appUrl:appUrl(env)};
}

/** Rotas chamadas PELA ADVE (máquina a máquina). Exigem assinatura válida, serviço esperado e nonce inédito. */
export async function adveInbound(req,env,u){
 if(!adveConfigured(env))return json({error:"nao_configurado"},503);
 if(req.headers.get("Cookie"))return json({error:"nao_autorizado"},401);
 await tables(env);
 const v=await verify(req,{secrets:secrets(env),expectedService:env.ADVE_SERVICE_ID,claimNonce:async(service,nonce)=>{const now=Date.now();await env.DB.prepare("DELETE FROM adve_nonces WHERE expira<?").bind(now).run();const r=await env.DB.prepare("INSERT OR IGNORE INTO adve_nonces VALUES(?,?,?)").bind(service,nonce,now+900000).run();return r.meta.changes===1;}});
 if(!v.ok){console.warn("adve_inbound_refused",v.reason);return json({error:"nao_autorizado"},401);}
 const reply=async(data,status=200)=>{const body=JSON.stringify(data);return new Response(body,{status,headers:{"Content-Type":"application/json","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff",...(await signResponse({service:env.EBD_SERVICE_ID,keyId:v.keyId,secret:secrets(env)[v.keyId],nonce:v.nonce,pathAndQuery:u.pathname+u.search,body}))}});};
 const base="/api/integrations/adve/v1";
 try{
  if(u.pathname===base+"/health"&&req.method==="GET")return reply({ok:true,service:env.EBD_SERVICE_ID});
  if(u.pathname===base+"/summary"&&req.method==="GET")return reply(await summaryView(env));
  const m=u.pathname.match(/^\/api\/integrations\/adve\/v1\/students\/([^/]+)$/);
  if(m&&req.method==="GET"){
   const subject=decodeURIComponent(m[1]);
   if(!SUBJECT_RE.test(subject))return reply({error:"dados_invalidos"},400);
   const link=await env.DB.prepare("SELECT pessoa_id FROM adve_vinculos WHERE subject=?").bind(subject).first();
   if(!link)return reply({error:"nao_vinculado"},404);
   const include=new Set((u.searchParams.get("include")||"class").split(",").filter(x=>["class","attendance","grades"].includes(x)));
   const view=await studentView(env,link.pessoa_id,include);
   return view?reply(view):reply({error:"nao_vinculado"},404);
  }
  if(u.pathname===base+"/links/revoked"&&req.method==="POST"){
   let b;try{b=JSON.parse(v.body);}catch{return reply({ok:false,error:"dados_invalidos"},400);}
   if(typeof b?.subject!=="string"||!SUBJECT_RE.test(b.subject))return reply({ok:false,error:"dados_invalidos"},400);
   const r=await env.DB.prepare("DELETE FROM adve_vinculos WHERE subject=?").bind(b.subject).run();
   return reply({ok:true,removed:r.meta.changes>0});
  }
  return reply({ok:false,error:"nao_encontrado"},404);
 }catch(e){console.error("adve_inbound",e?.message);return reply({ok:false,error:"falha_interna"},503);}
}

/** Rotas da própria pessoa no EBD Manager (sessão EBD): ver status, vincular com código da ADVE, desvincular. */
export async function adveApi(req,env,u){
 if(!adveConfigured(env))return json({configured:false,error:"Integração com a Igreja ADVE não configurada neste ambiente."},503);
 if(req.method!=="GET"&&req.headers.get("Origin")!==u.origin)return json({error:"Origem inválida."},403);
 const user=await getSession(req,env);if(!user)return json({error:"Sessão inválida."},401);
 await tables(env);
 const actor=await env.DB.prepare("SELECT p.id,p.perfil FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.user_id=? AND p.igreja_id=? AND p.status='ATIVO' AND p.ativo=1 AND i.ativa=1").bind(user.id,env.ADVE_IGREJA_ID).first();
 if(!actor||!PROFILES.includes(actor.perfil))return json({error:"A vinculação com a Igreja ADVE é só para membros ativos desta igreja no EBD Manager."},403);
 const link=await env.DB.prepare("SELECT subject,escopos,vinculado_em FROM adve_vinculos WHERE pessoa_id=?").bind(actor.id).first();
 if(u.pathname==="/api/adve/status"&&req.method==="GET")return json({configured:true,linked:!!link,scopes:link?JSON.parse(link.escopos):[],linkedAt:link?.vinculado_em??null});
 if(req.method!=="POST")return json({error:"Método inválido."},405);
 let b={};try{b=await req.json();}catch{b={};}
 if(u.pathname==="/api/adve/link"){
  const code=typeof b.code==="string"?b.code.trim().toUpperCase():"";
  if(!/^[A-Z2-9]{8}$/.test(code))return json({error:"Código inválido. Ele tem 8 letras e números."},400);
  if(link)return json({error:"Sua conta já está vinculada à Igreja ADVE."},409);
  const subject=await subjectFor(actor.id);
  const r=await callAdve(env,"POST","/api/internal/integrations/v1/ebd/links/confirm",{code,subject});
  if(!r.ok)return json({error:r.data?.error==="codigo_invalido"?"Código inválido, usado ou expirado. Gere outro na Igreja ADVE.":r.data?.error==="conta_externa_ja_vinculada"?"Esta conta já está vinculada a outra pessoa na Igreja ADVE.":"Não foi possível vincular agora."},r.status===0?503:400);
  const scopes=Array.isArray(r.data?.scopes)?r.data.scopes.filter(s=>typeof s==="string").slice(0,10):[];
  await env.DB.prepare("INSERT INTO adve_vinculos VALUES(?,?,?,?)").bind(actor.id,subject,JSON.stringify(scopes),new Date().toISOString()).run();
  return json({ok:true,scopes,displayName:typeof r.data?.displayName==="string"?r.data.displayName:null});
 }
 if(u.pathname==="/api/adve/unlink"){
  if(!link)return json({error:"Sua conta não está vinculada."},409);
  const r=await callAdve(env,"POST","/api/internal/integrations/v1/ebd/links/revoke",{subject:link.subject});
  // O desvínculo local vale mesmo se a ADVE estiver fora; nenhum registro oficial da EBD é apagado.
  await env.DB.prepare("DELETE FROM adve_vinculos WHERE pessoa_id=?").bind(actor.id).run();
  return json({ok:true,remote:r.ok});
 }
 return json({error:"Não encontrado."},404);
}
