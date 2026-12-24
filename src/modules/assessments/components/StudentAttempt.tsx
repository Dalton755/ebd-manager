import {useCallback,useEffect,useRef,useState} from "react";
import type {StudentAssessment,QuestionType} from "../types";
import {Link} from "react-router-dom";
import {BibleReferenceChips} from "./BibleReference";
type Answer=string|string[]|null;
type Question={id:string;tipo:QuestionType;enunciado:string;pontuacao:number;obrigatoria:number|boolean;referencia_biblica?:string;lacunas?:number;alternativas:{id:string;texto:string}[]};
type Saved={questao_id:string;resposta:Answer;marcada_revisao:boolean;sequencia_cliente:number};
type Attempt={id:string;numero:number;status:string;prazo_em:string|null;finalizada_em:string|null;cursor:number;total:number;questoes:Question[];respostas:Saved[];configuracao:{permite_voltar:boolean;permite_revisar:boolean;permite_biblia:boolean;exigir_todas:boolean}};
type View={agora:string;pode_iniciar:boolean;tentativas_usadas:number;tentativa:Attempt|null};
const primary="min-h-11 rounded-xl bg-blue-600 px-4 py-2 font-semibold text-white disabled:opacity-40";
const secondary="min-h-11 rounded-xl border border-slate-300 px-4 py-2 font-semibold text-slate-700 disabled:opacity-40";
async function api<T>(id:string,action:string,method="GET",body?:object):Promise<T>{
 const r=await fetch("/api/avaliacoes/"+encodeURIComponent(id)+"/"+action,{method,credentials:"same-origin",cache:"no-store",headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined});
 const data=await r.json();if(!r.ok)throw Error(data.error||"Falha na operação.");return data as T;
}
const msg=(e:unknown)=>e instanceof Error?e.message:"Falha de comunicação.";
export function StudentAttempt({data}:{data:StudentAssessment}){
 const [view,setView]=useState<View|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[saving,setSaving]=useState(false),[seconds,setSeconds]=useState<number|null>(null),[confirm,setConfirm]=useState<"start"|"finish"|null>(null);
 const [answers,setAnswers]=useState<Record<string,Saved>>({});
 const local=useRef<Record<string,Saved>>({}),pending=useRef<Record<string,Saved>>({}),running=useRef<Promise<boolean>|null>(null),locked=useRef(false),expired=useRef(false);
 const anchor=useRef<{remaining:number;at:number}|null>(null);
 const accept=useCallback((v:View)=>{
  const t=v.tentativa,rows=Object.fromEntries((t?.respostas??[]).map(r=>[r.questao_id,r]));
  local.current=rows;pending.current={};setAnswers(rows);setView(v);
  anchor.current=t?.status==="EM_ANDAMENTO"&&t.prazo_em?{remaining:Date.parse(t.prazo_em)-Date.parse(v.agora),at:performance.now()}:null;
  expired.current=false;setSeconds(anchor.current?Math.max(0,Math.ceil(anchor.current.remaining/1000)):null);
 },[]);
 const refresh=useCallback(async()=>{try{accept(await api<View>(data.id,"tentativa"));setError("");}catch(e){setError(msg(e));}},[data.id,accept]);
 useEffect(()=>{void refresh();},[refresh]);
 const t=view?.tentativa,isOpen=t?.status==="EM_ANDAMENTO";
 const tid=t?.id;
 const flush=useCallback(async():Promise<boolean>=>{
  if(running.current)return running.current;if(!tid)return true;
  const task=(async()=>{setSaving(true);try{
   while(Object.keys(pending.current).length){
    const row=Object.values(pending.current)[0];
    await api(data.id,"respostas","PUT",{...row,tentativa_id:tid});
    if(pending.current[row.questao_id]?.sequencia_cliente===row.sequencia_cliente)delete pending.current[row.questao_id];
   }
   setError("");return true;
  }catch(e){setError("Resposta não sincronizada: "+msg(e));return false;}finally{setSaving(false);}})();
  running.current=task;try{return await task;}finally{running.current=null;}
 },[data.id,tid]);
 useEffect(()=>{
  if(!isOpen)return;
  const tick=()=>{const a=anchor.current;if(!a)return;const left=Math.max(0,Math.ceil((a.remaining-(performance.now()-a.at))/1000));setSeconds(left);
   if(left===0&&!expired.current){expired.current=true;void refresh();}};
  const interval=setInterval(tick,500);tick();
  const online=()=>{void flush();};
  const unload=(e:BeforeUnloadEvent)=>{if(Object.keys(pending.current).length){e.preventDefault();e.returnValue="";}};
  window.addEventListener("online",online);window.addEventListener("beforeunload",unload);
  return()=>{clearInterval(interval);window.removeEventListener("online",online);window.removeEventListener("beforeunload",unload);};
 },[isOpen,flush,refresh]);
 function change(q:Question,value:Answer,review?:boolean){
  if(locked.current||expired.current)return;
  const old=local.current[q.id],row={questao_id:q.id,resposta:value,marcada_revisao:review??old?.marcada_revisao??false,sequencia_cliente:(old?.sequencia_cliente??0)+1};
  local.current={...local.current,[q.id]:row};pending.current[q.id]=row;setAnswers(local.current);void flush();
 }
 async function act(action:string,body:object){
  if(locked.current)return;locked.current=true;setBusy(true);setError("");
  try{if(!await flush())return;accept(await api<View>(data.id,action,"POST",body));setConfirm(null);}
  catch(e){setError(msg(e));}finally{locked.current=false;setBusy(false);}
 }
 const q=isOpen&&t?(t.configuracao.permite_voltar?t.questoes[t.cursor]:t.questoes[0]):undefined;
 const a=q?answers[q.id]:undefined,disabled=busy||seconds===0;
 const time=seconds===null?"Sem limite individual":[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,"0")).join(":");
 return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6" aria-label="Realização da avaliação">
  {error&&<div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}<div className="mt-2 flex flex-wrap gap-2">{isOpen&&<button className={secondary} onClick={()=>void flush()}>Tentar salvar novamente</button>}<button className={secondary} disabled={saving} onClick={()=>{if(!Object.keys(pending.current).length||window.confirm("Descartar alterações não sincronizadas?"))void refresh();}}>Recarregar</button></div></div>}
  {!view&&!error&&<p>Carregando tentativa…</p>}
  {view&&!isOpen&&<>
   {t&&<div role="status" className="rounded-xl bg-slate-100 p-4"><h2 className="font-bold">{t.status==="EXPIRADA"?"Tempo encerrado":t.status==="ANULADA"?"Tentativa anulada":"Avaliação enviada"}</h2><p className="text-sm">Tentativa {t.numero}. Aguarde a divulgação do resultado.</p>{t.status!=="ANULADA"&&<Link to={"/avaliacoes/"+data.id+"/resultado"} className="mt-2 inline-flex min-h-11 items-center font-semibold text-blue-700 hover:underline">Acompanhar resultado</Link>}{t.finalizada_em&&<p className="text-sm">Finalizada em {new Date(t.finalizada_em).toLocaleString("pt-BR")}</p>}</div>}
   {view.pode_iniciar?<button className={primary+" w-full"} disabled={busy} onClick={()=>setConfirm("start")}>{t?"Iniciar nova tentativa":"Iniciar avaliação"}</button>:<p className="text-sm text-slate-600">Não há nova tentativa disponível no momento.</p>}
   {confirm==="start"&&<div className="space-y-2 rounded-xl border p-4"><p>O tempo começa ao confirmar e não para se você fechar a página. Deseja iniciar?</p><div className="flex flex-wrap gap-2"><button className={primary} disabled={busy} onClick={()=>void act("iniciar",{confirmacao:true,anterior_id:t?.id??null})}>Confirmar início</button><button className={secondary} onClick={()=>setConfirm(null)}>Cancelar</button></div></div>}
  </>}
  {isOpen&&t&&q&&<>
   <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-100 p-3"><div><p className="text-xs text-slate-600">Tempo restante</p><p className={"text-xl font-bold tabular-nums "+(seconds!==null&&seconds<60?"text-red-700":"text-slate-900")}>{time}</p></div><span role="status" className="text-sm">{saving?"Salvando…":Object.keys(pending.current).length?"Não sincronizado":"Respostas sincronizadas"}</span></div>
   <p className="text-sm font-semibold">Questão {t.cursor+1} de {t.total} · {q.pontuacao} pontos {q.obrigatoria?"· Obrigatória":""}</p><h2 className="whitespace-pre-wrap break-words text-lg font-bold">{q.enunciado}</h2>
   {t.configuracao.permite_biblia&&q.referencia_biblica&&<BibleReferenceChips text={q.referencia_biblica}/>}
   <fieldset disabled={disabled} className="space-y-2"><legend className="sr-only">Resposta</legend>
    {q.tipo==="DISCURSIVA"?<textarea aria-label="Resposta discursiva" className="w-full rounded-xl border p-3" rows={5} maxLength={10000} value={typeof a?.resposta==="string"?a.resposta:""} onChange={e=>change(q,e.target.value)}/>:q.tipo==="LACUNAS"?Array.from({length:q.lacunas??0},(_,i)=><label key={i} className="block text-sm">Lacuna {i+1}<input className="mt-1 w-full rounded-xl border p-3" maxLength={200} value={Array.isArray(a?.resposta)?a.resposta[i]??"":""} onChange={e=>{const next=Array.from({length:q.lacunas??0},(_,j)=>Array.isArray(a?.resposta)?a.resposta[j]??"":"");next[i]=e.target.value;change(q,next);}}/></label>):q.alternativas.map(alt=>{
     const multiple=q.tipo==="MULTIPLA_VARIAS",selected=multiple?Array.isArray(a?.resposta)&&a.resposta.includes(alt.id):a?.resposta===alt.id;
     return <label key={alt.id} className={"flex min-h-12 items-center gap-3 rounded-xl border p-3 "+(selected?"border-blue-600 bg-blue-50":"border-slate-200")}><input type={multiple?"checkbox":"radio"} name={q.id} checked={selected} onChange={()=>{const previous=Array.isArray(a?.resposta)?a.resposta:[];change(q,multiple?(selected?previous.filter(v=>v!==alt.id):[...previous,alt.id]):alt.id);}}/><span className="break-words">{alt.texto}</span></label>;
    })}
    {t.configuracao.permite_revisar&&<label className="flex items-center gap-2 py-2 text-sm"><input type="checkbox" checked={a?.marcada_revisao??false} onChange={e=>change(q,a?.resposta??null,e.target.checked)}/> Marcar para revisão</label>}
   </fieldset>
   {t.configuracao.permite_voltar&&<div className="flex flex-wrap gap-2" aria-label="Navegação das questões">{t.questoes.map((item,i)=><button key={item.id} disabled={disabled} aria-label={"Questão "+(i+1)+(answers[item.id]?.marcada_revisao?", marcada para revisão":"")} aria-current={i===t.cursor?"step":undefined} className={i===t.cursor?primary:secondary} onClick={()=>void act("navegar",{tentativa_id:t.id,indice:i})}>{i+1}{answers[item.id]?.marcada_revisao?" ★":answers[item.id]?.resposta!=null?" ✓":""}</button>)}</div>}
   <div className="flex flex-wrap justify-between gap-2">{t.configuracao.permite_voltar&&<button className={secondary} disabled={disabled||t.cursor===0} onClick={()=>void act("navegar",{tentativa_id:t.id,indice:t.cursor-1})}>Anterior</button>}{t.cursor<t.total-1?<button className={primary} disabled={disabled} onClick={()=>void act("navegar",{tentativa_id:t.id,indice:t.cursor+1})}>Próxima</button>:<button className={primary} disabled={disabled} onClick={()=>setConfirm("finish")}>Finalizar avaliação</button>}</div>
   {confirm==="finish"&&<div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4"><p>Confirma o envio definitivo? As respostas não poderão mais ser alteradas.</p><div className="flex flex-wrap gap-2"><button className={primary} disabled={disabled} onClick={()=>void act("finalizar",{tentativa_id:t.id,confirmacao:true})}>Enviar respostas</button><button className={secondary} onClick={()=>setConfirm(null)}>Continuar avaliação</button></div></div>}
  </>}
 </section>;
}
