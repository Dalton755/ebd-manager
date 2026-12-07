import {notifyLesson} from "./notifications-preview.mjs";
import {getSession} from "./auth-preview.mjs";
const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const err=(error,status)=>reply({error},status);
const valid=s=>typeof s==="string"&&/^(?:[0-9a-f-]{36}|[0-9a-f]{32})$/i.test(s);
const trimView=r=>({...r,ativo:r.ativo===1});
const lessonView=r=>{const {professor_nome,classe_nome,...a}=r;return {...a,cancelada:r.cancelada===1,professor:r.professor_id&&professor_nome?{id:r.professor_id,nome:professor_nome}:null,classe:r.classe_id&&classe_nome?{id:r.classe_id,nome:classe_nome}:null};};
const lessonSelect="SELECT a.*,p.nome AS professor_nome,c.nome AS classe_nome FROM aulas a JOIN trimestres t ON t.id=a.trimestre_id JOIN classes c ON c.id=a.classe_id AND c.igreja_id=t.igreja_id LEFT JOIN pessoas p ON p.id=a.professor_id AND p.igreja_id=t.igreja_id ";
export async function lessons(req,env){
 try{
  const url=new URL(req.url),m=req.method,parts=url.pathname.split("/").filter(Boolean),resource=parts[2],id=parts[3];
  if(m!=="GET"&&req.headers.get("Origin")!==url.origin)return err("Origem inválida.",403);
  const user=await getSession(req,env);
  if(!user)return err("Sessão inválida.",401);
  const actor=await env.DB.prepare("SELECT p.id,p.igreja_id,p.perfil,p.classe_id FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.user_id=? AND p.ativo=1 AND p.status='ATIVO' AND i.ativa=1").bind(user.id).first();
  if(!actor||!["ADMIN","SUPERINTENDENTE","PASTOR","SECRETARIO","PROFESSOR","ALUNO"].includes(actor.perfil))return err("Acesso não permitido.",403);
  const church=actor.igreja_id,manage=["ADMIN","SUPERINTENDENTE"].includes(actor.perfil),student=actor.perfil==="ALUNO";
  if(m!=="GET"&&!manage)return err("Sem permissão para gerenciar aulas.",403);
  const all=async(sql,args)=> (await env.DB.prepare(sql).bind(...args).all()).results;
  const one=async(sql,args)=>env.DB.prepare(sql).bind(...args).first();
  const b=m==="GET"?null:await req.json().catch(()=>null);
  if(m!=="GET"&&(!b||typeof b!=="object"||Array.isArray(b)))return err("Dados inválidos.",400);
  const now=new Date().toISOString();
  if(resource==="trimestres"){
   if(m==="GET"&&!id)return reply((await all("SELECT * FROM trimestres WHERE igreja_id=?"+(student?" AND ativo=1":"")+" ORDER BY ano DESC,numero DESC",[church])).map(trimView));
   if(m==="POST"&&!id){
    if(!Number.isInteger(b.numero)||b.numero<1||b.numero>4||!Number.isInteger(b.ano)||b.ano<2000||b.ano>2200)return err("Confira o número e o ano do trimestre.",400);
    const row=await one("INSERT INTO trimestres(id,igreja_id,numero,ano,tema,ativo,created_at,updated_at) VALUES(?,?,?,?,?,0,?,?) ON CONFLICT(igreja_id,numero,ano) DO NOTHING RETURNING *",[crypto.randomUUID(),church,b.numero,b.ano,String(b.tema??"").trim().slice(0,500),now,now]);
    return row?reply(trimView(row),201):err("Este trimestre já está cadastrado.",409);
   }
   if(m==="PATCH"&&valid(id)){
    const old=await one("SELECT * FROM trimestres WHERE igreja_id=? AND id=?",[church,id]);
    if(!old)return err("Trimestre não encontrado.",404);
    const n=b.numero??old.numero,y=b.ano??old.ano,t=String(b.tema??old.tema).trim(),a=typeof b.ativo==="boolean"?Number(b.ativo):old.ativo;
    if(!Number.isInteger(n)||n<1||n>4||!Number.isInteger(y)||y<2000||y>2200||t.length>500)return err("Dados do trimestre inválidos.",400);
    if(await one("SELECT id FROM trimestres WHERE igreja_id=? AND numero=? AND ano=? AND id<>?",[church,n,y,id]))return err("Este trimestre já está cadastrado.",409);
    const ops=[];
    if(a===1)ops.push(env.DB.prepare("UPDATE trimestres SET ativo=0,updated_at=? WHERE igreja_id=? AND id<>? AND ativo=1").bind(now,church,id));
    ops.push(env.DB.prepare("UPDATE trimestres SET numero=?,ano=?,tema=?,ativo=?,updated_at=? WHERE igreja_id=? AND id=?").bind(n,y,t,a,now,church,id));
    await env.DB.batch(ops);
    return reply(trimView(await one("SELECT * FROM trimestres WHERE igreja_id=? AND id=?",[church,id])));
   }
  }
  if(resource==="temas"){
   if(m==="GET"&&!id){
    const rows=await all("SELECT v.* FROM trimestres_classes v JOIN trimestres t ON t.id=v.trimestre_id JOIN classes c ON c.id=v.classe_id AND c.igreja_id=t.igreja_id WHERE t.igreja_id=?"+(student?" AND t.ativo=1 AND v.classe_id=?":""),student?[church,actor.classe_id]:[church]);
    return reply(rows);
   }
   if(m==="POST"&&!id){
    const t=b.trimestre_id,c=b.classe_id,tema=typeof b.tema==="string"?b.tema.trim():"";
    if(!valid(t)||!valid(c)||!tema||tema.length>500)return err("Informe o tema e a classe.",400);
    const row=await one("INSERT INTO trimestres_classes(id,trimestre_id,classe_id,tema,created_at,updated_at) SELECT ?,t.id,c.id,?,?,? FROM trimestres t JOIN classes c ON c.igreja_id=t.igreja_id WHERE t.id=? AND c.id=? AND t.igreja_id=? AND c.ativa=1 ON CONFLICT(trimestre_id,classe_id) DO UPDATE SET tema=excluded.tema,updated_at=excluded.updated_at RETURNING *",[crypto.randomUUID(),tema,now,now,t,c,church]);
    return row?reply(row):err("Trimestre ou classe indisponível.",404);
   }
  }
  if(resource==="aulas"){
   if(m==="GET"){
    if(id&&!valid(id))return err("Aula inválida.",400);
    let where="WHERE t.igreja_id=?",args=[church];
    if(student){where+=" AND t.ativo=1 AND a.classe_id=?";args.push(actor.classe_id);}
    if(id){where+=" AND a.id=?";args.push(id);}
    for(const k of ["trimestre_id","classe_id"]){const v=url.searchParams.get(k);if(v){if(!valid(v))return err("Filtro inválido.",400);where+=" AND a."+k+"=?";args.push(v);}}
    const rows=(await all(lessonSelect+where+" ORDER BY a.numero,a.data",args)).map(lessonView);
    return reply(id?(rows[0]??null):rows);
   }
   if((m==="POST"&&!id)||(m==="PATCH"&&valid(id))){
    const old=id?await one(lessonSelect+"WHERE t.igreja_id=? AND a.id=?",[church,id]):null;
    if(id&&!old)return err("Aula não encontrada.",404);
    if(b.cancelada===true){
     if(!id)return err("Aula inválida.",400);
     await env.DB.prepare("UPDATE aulas SET cancelada=1,cancelada_em=?,cancelada_por=?,motivo_cancelamento=?,updated_at=? WHERE id=? AND cancelada=0 AND trimestre_id IN(SELECT id FROM trimestres WHERE igreja_id=?)").bind(now,actor.id,String(b.motivo_cancelamento??"").trim().slice(0,1000)||null,now,id,church).run();
     const updated=lessonView(await one(lessonSelect+"WHERE t.igreja_id=? AND a.id=?",[church,id]));
     await notifyLesson(env,church,old,updated).catch(e=>console.error("lesson_notification",e?.message));
     return reply(updated);
    }
    const keys=["trimestre_id","classe_id","numero","titulo","data","hora_inicio","hora_fim","professor_id","link_drive"];
    const d={};for(const k of keys)d[k]=Object.hasOwn(b,k)?b[k]:old?.[k]??null;
    if(!valid(d.trimestre_id)||!valid(d.classe_id)||!Number.isInteger(d.numero)||d.numero<1||d.numero>999||typeof d.titulo!=="string"||!d.titulo.trim()||d.titulo.length>500)return err("Confira os dados da aula.",400);
    if(typeof d.data!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(d.data))return err("Informe uma data válida.",400);
    const date=new Date(d.data+"T00:00:00Z");if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==d.data)return err("Informe uma data válida.",400);
    const time=v=>typeof v==="string"&&/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(v);
    if(!time(d.hora_inicio)||!time(d.hora_fim)||d.hora_fim.slice(0,5)<=d.hora_inicio.slice(0,5))return err("Confira os horários da aula.",400);
    if(!await one("SELECT t.id FROM trimestres t JOIN classes c ON c.igreja_id=t.igreja_id WHERE t.id=? AND c.id=? AND t.igreja_id=? AND c.ativa=1",[d.trimestre_id,d.classe_id,church]))return err("Classe ou trimestre inválido.",400);
    if(d.professor_id!==null&&(!valid(d.professor_id)||!await one("SELECT id FROM pessoas WHERE id=? AND igreja_id=? AND ativo=1 AND status='ATIVO' AND perfil IN ('ADMIN','SUPERINTENDENTE','PASTOR','PROFESSOR')",[d.professor_id,church])))return err("Professor inválido.",400);
    if(d.link_drive!==null){try{if(typeof d.link_drive!=="string"||new URL(d.link_drive).protocol!=="https:"||d.link_drive.length>2000)throw Error();}catch{return err("Informe um link HTTPS válido.",400);}}
    if(b.imagem_path&&b.imagem_path!==old?.imagem_path)return err("O envio de imagens será habilitado com R2.",409);
    d.titulo=d.titulo.trim();
    const lid=id||crypto.randomUUID(), vals=keys.map(k=>d[k]);
    if(id)await env.DB.prepare("UPDATE aulas SET "+keys.map(k=>k+"=?").join(",")+",updated_at=? WHERE id=? AND trimestre_id IN(SELECT id FROM trimestres WHERE igreja_id=?)").bind(...vals,now,id,church).run();
    else await env.DB.prepare("INSERT INTO aulas(id,"+keys.join(",")+",created_at,updated_at) VALUES("+Array(keys.length+3).fill("?").join(",")+")").bind(lid,...vals,now,now).run();
    const updated=lessonView(await one(lessonSelect+"WHERE t.igreja_id=? AND a.id=?",[church,lid]));
    await notifyLesson(env,church,old,updated).catch(e=>console.error("lesson_notification",e?.message));
    return reply(updated,id?200:201);
   }
  }
  return err("Operação indisponível.",404);
 }catch(e){console.error("lessons_preview",e?.message);return err("Não foi possível concluir a operação de aulas. Confira a estrutura D1.",503);}
}
