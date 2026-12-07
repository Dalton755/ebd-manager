// Atomic deduplication: the inbox ID is deterministic per recipient and event.
import {getSession} from './auth-preview.mjs';
import {ensureNotificationSchema} from "./notification-migrations.mjs";
const rules=[
 ["LEMBRETE_AULA_24H",-1440,"ALUNO","Próxima aula","Sua próxima aula será amanhã.","/minhas-aulas"],
 ["INICIO_AULA",-30,"ALUNO","Sua aula começa em breve","Confira a programação da sua classe.","/minhas-aulas"],
 ["CHECKIN_ABERTO",-30,"ALUNO","Check-in disponível","Abra o aplicativo para registrar sua presença.","/aluno/checkin"],
 ["LEMBRETE_PROFESSOR",-2880,"PROFESSOR","Lembrete de escala","Confira sua próxima aula.","/aulas"],
 ["SEM_PROFESSOR",-1440,"ADMIN","Aula sem professor","Uma próxima aula precisa de professor.","/aulas"],
 ["CHAMADA_PENDENTE",30,"PROFESSOR","Chamada pendente","Confira o registro de presença da última aula.","/aulas"]
];
export async function dispatchReminders(env,now=new Date()){
 const iso=now.toISOString(),local=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
 const day=delta=>new Date(Date.parse(local+"T12:00:00Z")+delta*86400000).toISOString().slice(0,10);
 for(const [tipo,offset,role,title,body,url] of rules){
  // Sao Paulo currently uses UTC-03. Revisit if Brazilian DST returns.
  const time=tipo==="CHAMADA_PENDENTE"?"a.hora_fim":"a.hora_inicio";
  const adjustment=tipo==="CHECKIN_ABERTO"?"-30":"COALESCE(cfg.antecedencia_minutos,"+Math.abs(offset)+")*"+(offset<0?-1:1);
  const event="strftime('%Y-%m-%dT%H:%M:%fZ',a.data||'T'||substr("+time+",1,5)||':00-03:00',printf('%+d minutes',"+adjustment+"))";
  const scope=role==="ALUNO"?"p.classe_id=a.classe_id":role==="PROFESSOR"?"p.id=a.professor_id":"a.professor_id IS NULL";
  // Um administrador, pastor ou superintendente também pode ser escalado
  // como professor. Não limitar o lembrete apenas ao perfil PROFESSOR.
  const roleFilter=role==="PROFESSOR"?"p.perfil IN ('ADMIN','SUPERINTENDENTE','PASTOR','PROFESSOR')":"p.perfil=?";
  const extra=tipo==="CHAMADA_PENDENTE"?" AND NOT EXISTS(SELECT 1 FROM presencas r WHERE r.aula_id=a.id AND r.igreja_id=t.igreja_id AND r.tipo_registro='CHAMADA')":tipo==="CHECKIN_ABERTO"?" AND EXISTS(SELECT 1 FROM configuracoes_checkin cc WHERE cc.igreja_id=t.igreja_id AND cc.ativo=1)":"";
  // The check-in API opens at the same time as the 30-minute reminder.
  // Avoid sending two separate alerts: use check-in alert when configured.
  const skip=tipo==="INICIO_AULA"?" AND NOT EXISTS(SELECT 1 FROM configuracoes_checkin cc WHERE cc.igreja_id=t.igreja_id AND cc.ativo=1 AND COALESCE((SELECT ativo FROM notificacoes_configuracoes WHERE igreja_id=t.igreja_id AND tipo='CHECKIN_ABERTO'),1)=1 AND COALESCE(cfg.antecedencia_minutos,30)=30)":"";
  const query="SELECT t.igreja_id,a.id AS aula_id,p.id AS pessoa_id,"+event+" AS evento_em,cfg.titulo AS titulo,cfg.mensagem AS mensagem FROM aulas a JOIN trimestres t ON t.id=a.trimestre_id JOIN igrejas i ON i.id=t.igreja_id JOIN classes c ON c.id=a.classe_id AND c.igreja_id=t.igreja_id JOIN pessoas p ON p.igreja_id=t.igreja_id LEFT JOIN notificacoes_configuracoes cfg ON cfg.igreja_id=t.igreja_id AND cfg.tipo='"+tipo+"' WHERE COALESCE(cfg.ativo,1)=1 AND a.data BETWEEN ? AND ? AND a.cancelada=0 AND t.ativo=1 AND i.ativa=1 AND c.ativa=1 AND p.ativo=1 AND p.status='ATIVO' AND "+roleFilter+" AND "+scope+extra+skip+" AND "+event+"<=? AND "+event+">=? AND NOT EXISTS(SELECT 1 FROM notificacoes_automaticas n WHERE n.igreja_id=t.igreja_id AND n.aula_id=a.id AND n.pessoa_id=p.id AND n.tipo=? ) ORDER BY a.id,p.id LIMIT 100";
  const params=[day(-8),day(8),...(role==="PROFESSOR"?[]:[role]),iso,new Date(now.getTime()-15*60000).toISOString(),tipo];
  const {results}=await env.DB.prepare(query).bind(...params).all();
  const statements=[];
  for(const r of results){
   const id=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([r.igreja_id,r.aula_id,r.pessoa_id,tipo]))))).slice(0,16).map(x=>x.toString(16).padStart(2,"0")).join("");
   statements.push(env.DB.prepare("INSERT OR IGNORE INTO notificacoes_automaticas(id,igreja_id,aula_id,pessoa_id,tipo,evento_em) VALUES(?,?,?,?,?,?)").bind(id,r.igreja_id,r.aula_id,r.pessoa_id,tipo,r.evento_em));
   statements.push(env.DB.prepare("INSERT OR IGNORE INTO notificacoes(id,igreja_id,pessoa_id,tipo,titulo,mensagem,aula_id,url,lida,created_at) VALUES(?,?,?,?,?,?,?,?,0,?)").bind(id,r.igreja_id,r.pessoa_id,tipo,r.titulo||title,r.mensagem||body,r.aula_id,url,iso));
  }
  for(let j=0;j<statements.length;j+=40)await env.DB.batch(statements.slice(j,j+40));
 }
}

export async function reminderSettings(req,env){
 const json=(v,status=200)=>Response.json(v,{status,headers:{"Cache-Control":"no-store"}});
 try{
 const u=await getSession(req,env);if(!u)return json({error:"Sessão inválida"},401);
 const p=await env.DB.prepare("SELECT p.igreja_id FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.user_id=? AND p.perfil='ADMIN' AND p.ativo=1 AND p.status='ATIVO' AND i.ativa=1").bind(u.id).first();if(!p)return json({error:"Acesso restrito"},403);
 await ensureNotificationSchema(env);
 if(req.method==="GET"){const {results}=await env.DB.prepare("SELECT * FROM notificacoes_configuracoes WHERE igreja_id=?").bind(p.igreja_id).all();return json({items:rules.map(([tipo,offset,,titulo,mensagem])=>({tipo,ativo:1,antecedencia_minutos:Math.abs(offset),titulo,mensagem,...results.find(x=>x.tipo===tipo),fixo:tipo==="CHECKIN_ABERTO"}))});}
 if(req.method!=="POST"||req.headers.get("Origin")!==new URL(req.url).origin)return json({error:"Operação inválida"},403);
 const b=await req.json();if(!rules.some(x=>x[0]===b.tipo))return json({error:"Tipo inválido"},400);
 if(b.reset===true){await env.DB.prepare("DELETE FROM notificacoes_configuracoes WHERE igreja_id=? AND tipo=?").bind(p.igreja_id,b.tipo).run();return json({ok:true});}
 if(![0,1].includes(b.ativo)||!Number.isInteger(b.antecedencia_minutos)||b.antecedencia_minutos<0||b.antecedencia_minutos>10080||typeof b.titulo!=="string"||!b.titulo.trim()||b.titulo.length>100||typeof b.mensagem!=="string"||!b.mensagem.trim()||b.mensagem.length>500)return json({error:"Configuração inválida"},400);
 await env.DB.prepare("INSERT INTO notificacoes_configuracoes(igreja_id,tipo,ativo,antecedencia_minutos,titulo,mensagem,atualizado_em) VALUES(?,?,?,?,?,?,?) ON CONFLICT(igreja_id,tipo) DO UPDATE SET ativo=excluded.ativo,antecedencia_minutos=excluded.antecedencia_minutos,titulo=excluded.titulo,mensagem=excluded.mensagem,atualizado_em=excluded.atualizado_em").bind(p.igreja_id,b.tipo,b.ativo,b.tipo==="CHECKIN_ABERTO"?30:b.antecedencia_minutos,b.titulo.trim(),b.mensagem.trim(),new Date().toISOString()).run();return json({ok:true});
 }catch(e){return json({error:"Falha ao acessar configurações"},503);}
}
