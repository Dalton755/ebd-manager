// Atomic deduplication: the inbox ID is deterministic per recipient and event.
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
  const event="strftime('%Y-%m-%dT%H:%M:%fZ',a.data||'T'||substr("+time+",1,5)||':00-03:00','"+offset+" minutes')";
  const scope=role==="ALUNO"?"p.classe_id=a.classe_id":role==="PROFESSOR"?"p.id=a.professor_id":"a.professor_id IS NULL";
  const extra=tipo==="CHAMADA_PENDENTE"?" AND NOT EXISTS(SELECT 1 FROM presencas r WHERE r.aula_id=a.id AND r.igreja_id=t.igreja_id AND r.tipo_registro='CHAMADA')":tipo==="CHECKIN_ABERTO"?" AND EXISTS(SELECT 1 FROM configuracoes_checkin cfg WHERE cfg.igreja_id=t.igreja_id AND cfg.ativo=1)":"";
  // The check-in API opens at the same time as the 30-minute reminder.
  // Avoid sending two separate alerts: use check-in alert when configured.
  const skip=tipo==="INICIO_AULA"?" AND NOT EXISTS(SELECT 1 FROM configuracoes_checkin cfg WHERE cfg.igreja_id=t.igreja_id AND cfg.ativo=1)":"";
  const query="SELECT t.igreja_id,a.id AS aula_id,p.id AS pessoa_id,"+event+" AS evento_em FROM aulas a JOIN trimestres t ON t.id=a.trimestre_id JOIN igrejas i ON i.id=t.igreja_id JOIN classes c ON c.id=a.classe_id AND c.igreja_id=t.igreja_id JOIN pessoas p ON p.igreja_id=t.igreja_id WHERE a.data BETWEEN ? AND ? AND a.cancelada=0 AND t.ativo=1 AND i.ativa=1 AND c.ativa=1 AND p.ativo=1 AND p.status='ATIVO' AND p.perfil=? AND "+scope+extra+skip+" AND "+event+"<=? AND "+event+">=? AND NOT EXISTS(SELECT 1 FROM notificacoes_automaticas n WHERE n.igreja_id=t.igreja_id AND n.aula_id=a.id AND n.pessoa_id=p.id AND n.tipo=? AND n.evento_em="+event+") ORDER BY a.id,p.id LIMIT 100";
  const {results}=await env.DB.prepare(query).bind(day(-1),day(3),role,iso,new Date(now.getTime()-15*60000).toISOString(),tipo).all();
  const statements=[];
  for(const r of results){
   const id=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([r.igreja_id,r.aula_id,r.pessoa_id,tipo,r.evento_em]))))).slice(0,16).map(x=>x.toString(16).padStart(2,"0")).join("");
   statements.push(env.DB.prepare("INSERT OR IGNORE INTO notificacoes_automaticas(id,igreja_id,aula_id,pessoa_id,tipo,evento_em) VALUES(?,?,?,?,?,?)").bind(id,r.igreja_id,r.aula_id,r.pessoa_id,tipo,r.evento_em));
   statements.push(env.DB.prepare("INSERT OR IGNORE INTO notificacoes(id,igreja_id,pessoa_id,tipo,titulo,mensagem,aula_id,url,lida,created_at) VALUES(?,?,?,?,?,?,?,?,0,?)").bind(id,r.igreja_id,r.pessoa_id,tipo,title,body,r.aula_id,url,iso));
  }
  for(let j=0;j<statements.length;j+=40)await env.DB.batch(statements.slice(j,j+40));
 }
}
