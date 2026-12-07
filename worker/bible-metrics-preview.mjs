const zone="America/Sao_Paulo";
const localDay=now=>new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
function dayString(y,m,d){return new Date(Date.UTC(y,m-1,d)).toISOString().slice(0,10);}
function cycleBoundary(y,m){const last=new Date(Date.UTC(y,m,0)).getUTCDate();return dayString(y,m,Math.min(29,last));}
export function cycle(now=new Date()){
 const today=localDay(now),[y,m]=today.split("-").map(Number);
 const thisStart=cycleBoundary(y,m);
 const prev=m===1?cycleBoundary(y-1,12):cycleBoundary(y,m-1);
 const next=m===12?cycleBoundary(y+1,1):cycleBoundary(y,m+1);
 return today>=thisStart?{inicio:thisStart,fim:next}:{inicio:prev,fim:thisStart};
}
export function createMetrics(){return {started:Date.now(),calls:{catalogo:0,passagem:0},reading:null,source:"erro"};}
export async function recordMetrics(env,m){
 const day=localDay(new Date(m.started)),ops=[];
 if(m.reading){
  const r=m.reading;
  ops.push(env.DB.prepare("INSERT INTO biblia_uso_diario(dia,igreja_id,versao,referencia,origem,consultas,tempo_total_ms) VALUES(?,?,?,?,?,1,?) ON CONFLICT(dia,igreja_id,versao,referencia,origem) DO UPDATE SET consultas=consultas+1,tempo_total_ms=tempo_total_ms+excluded.tempo_total_ms").bind(day,r.igreja,r.versao,r.referencia,m.source,Math.max(0,Date.now()-m.started)));
 }
 for(const [kind,count] of Object.entries(m.calls))if(count>0)ops.push(env.DB.prepare("INSERT INTO biblia_api_diario(dia,tipo,chamadas) VALUES(?,?,?) ON CONFLICT(dia,tipo) DO UPDATE SET chamadas=chamadas+excluded.chamadas").bind(day,kind,count));
 if(ops.length)await env.DB.batch(ops);
}
export async function metricsReport(env,actor,user){
 const {inicio,fim}=cycle(),args=[actor.igreja_id,inicio,fim];
 const config=await env.DB.prepare("SELECT inicio FROM biblia_metricas_config WHERE id=1").first();
 if(!config)throw new Error("metrics_not_initialized");
 const scope=" WHERE igreja_id=? AND dia>=? AND dia<? ";
 const query=(select,tail="")=>env.DB.prepare("SELECT "+select+" FROM biblia_uso_diario"+scope+tail).bind(...args);
 const [bySource,byVersion,top,trend]=await Promise.all([
  query("origem,SUM(consultas) AS consultas,SUM(tempo_total_ms) AS tempo_total_ms"," GROUP BY origem").all(),
  query("versao,SUM(consultas) AS consultas"," AND origem!='erro' GROUP BY versao ORDER BY consultas DESC").all(),
  query("referencia,SUM(consultas) AS consultas"," AND origem!='erro' GROUP BY referencia ORDER BY consultas DESC,referencia LIMIT 10").all(),
  query("dia,SUM(consultas) AS consultas,SUM(CASE WHEN origem IN ('d1','d1_interval','cache') THEN consultas ELSE 0 END) AS cache"," AND origem!='erro' GROUP BY dia ORDER BY dia").all(),
 ]);
 const counts={d1:0,d1_interval:0,cache:0,api:0,erro:0};
 const times={d1:0,d1_interval:0,cache:0,api:0,erro:0};let elapsed=0;
 for(const row of bySource.results||[]){if(!Object.hasOwn(counts,row.origem))continue;counts[row.origem]=Number(row.consultas)||0;times[row.origem]=Number(row.tempo_total_ms)||0;if(row.origem!=="erro")elapsed+=times[row.origem];}
 const avg=(total,count)=>count>0?Math.round(total/count):null;
 const desempenho={d1:{consultas:counts.d1+counts.d1_interval,tempo_medio_ms:avg(times.d1+times.d1_interval,counts.d1+counts.d1_interval)},api:{consultas:counts.api,tempo_medio_ms:avg(times.api,counts.api)},cache_regional:{consultas:counts.cache,tempo_medio_ms:avg(times.cache,counts.cache)}};
 const reused=counts.d1+counts.d1_interval+counts.cache,success=reused+counts.api;
 let quota=null;
 // Account-wide quota is visible only to the configured platform owner, not every church administrator.
 const owner=String(env.BIBLE_METRICS_ADMIN_EMAIL??"").trim().toLowerCase();
 if(owner&&String(user.email??"").toLowerCase()===owner){
  const totals=await env.DB.prepare("SELECT tipo,SUM(chamadas) AS chamadas FROM biblia_api_diario WHERE dia>=? AND dia<? GROUP BY tipo").bind(inicio,fim).all();
  const calls={catalogo:0,passagem:0};for(const row of totals.results||[])calls[row.tipo]=Number(row.chamadas)||0;
  const tracked=calls.catalogo+calls.passagem;
  const partial=localDay(new Date(config.inicio))>=inicio;
  quota={limite:5000,chamadas_registradas:tracked,saldo_estimado:Math.max(0,5000-tracked),percentual:Math.round(tracked/5000*10000)/100,alerta:tracked>=4000,cobertura_parcial:partial,...calls};
 }
 return {periodo:{inicio,fim,monitoramento_desde:config.inicio,monitoramento_dia:localDay(new Date(config.inicio))},escopo:"igreja",consultas:success+counts.erro,sucesso:success,erros:counts.erro,d1:counts.d1+counts.d1_interval,intervalos:counts.d1_interval,cache_regional:counts.cache,api:counts.api,economia_percentual:success?Math.round(reused/success*1000)/10:0,tempo_medio_ms:success?Math.round(elapsed/success):null,desempenho,traducoes:byVersion.results||[],referencias:top.results||[],serie:trend.results||[],franquia:quota};
}
