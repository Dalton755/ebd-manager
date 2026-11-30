import { useEffect, useState } from "react";
import { Activity, BookOpen, Database, Gauge, RefreshCw, AlertTriangle, Globe, Clock } from "lucide-react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/modules/auth/hooks/useAuth";

type Report = {
 periodo: { inicio: string; fim: string; monitoramento_desde: string; monitoramento_dia?: string };
 consultas: number; sucesso: number; erros: number; d1: number; intervalos: number;
 cache_regional: number; api: number; economia_percentual: number; tempo_medio_ms: number | null;
 desempenho?: Record<"d1" | "api" | "cache_regional", { consultas: number; tempo_medio_ms: number | null }>;
 traducoes: { versao: string; consultas: number }[];
 referencias: { referencia: string; consultas: number }[];
 serie: { dia: string; consultas: number; cache: number }[];
 franquia: null | { limite: number; chamadas_registradas: number; saldo_estimado: number; percentual: number; alerta: boolean; cobertura_parcial: boolean; catalogo: number; passagem: number };
};
const number = (n: number) => n.toLocaleString("pt-BR");
const date = (s: string) => s.slice(0,10).split("-").reverse().join("/");
const localDate = (s: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(s));
const percent = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%";
const names = ["Gênesis","Êxodo","Levítico","Números","Deuteronômio","Josué","Juízes","Rute","1 Samuel","2 Samuel","1 Reis","2 Reis","1 Crônicas","2 Crônicas","Esdras","Neemias","Ester","Jó","Salmos","Provérbios","Eclesiastes","Cantares","Isaías","Jeremias","Lamentações","Ezequiel","Daniel","Oseias","Joel","Amós","Obadias","Jonas","Miqueias","Naum","Habacuque","Sofonias","Ageu","Zacarias","Malaquias","Mateus","Marcos","Lucas","João","Atos","Romanos","1 Coríntios","2 Coríntios","Gálatas","Efésios","Filipenses","Colossenses","1 Tessalonicenses","2 Tessalonicenses","1 Timóteo","2 Timóteo","Tito","Filemom","Hebreus","Tiago","1 Pedro","2 Pedro","1 João","2 João","3 João","Judas","Apocalipse"];
const codes="GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV".split(" ");
function reference(s: string){const [book,...rest]=s.split(" ");return (names[codes.indexOf(book)]||book)+" "+rest.join(" ");}

export function BibleMetricsPage(){
 const { pessoa }=useAuth();
 const [report,setReport]=useState<Report|null>(null);
 const [error,setError]=useState("");
 const [loading,setLoading]=useState(true);
 const [refresh,setRefresh]=useState(0);
 useEffect(()=>{
  if(pessoa?.perfil!=="ADMIN")return;
  const controller=new AbortController();
  setLoading(true);setError("");
  fetch("/api/bible/metrics",{credentials:"same-origin",cache:"no-store",signal:controller.signal})
   .then(async r=>{const data=await r.json();if(!r.ok)throw new Error(data.error||"Não foi possível carregar os indicadores.");return data as Report;})
   .then(data=>{if(!controller.signal.aborted)setReport(data);})
   .catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Falha na consulta.");})
   .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return ()=>controller.abort();
 },[pessoa?.perfil,refresh]);
 if(pessoa?.perfil!=="ADMIN")return <Navigate to="/" replace/>;
 const q=report?.franquia;
 const max=Math.max(1,...(report?.serie.map(x=>x.consultas)||[]));
 const card="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm";
 return <section className="mx-auto max-w-6xl space-y-4 pb-4">
  <header className="flex flex-wrap items-center justify-between gap-3">
   <div><p className="text-xs font-bold uppercase tracking-wider text-blue-700">Administração</p><h1 className="text-2xl font-bold text-slate-900">Consumo bíblico</h1><p className="text-sm text-slate-500">Economia de chamadas e desempenho das consultas.</p></div>
   <button type="button" disabled={loading} onClick={()=>setRefresh(x=>x+1)} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50"><RefreshCw size={16} className={loading?"animate-spin":""}/> Atualizar</button>
  </header>
  {error&&<div role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{error}</div>}
  {loading&&!report&&<div className={card}>Carregando indicadores...</div>}
  {report&&<>
   <div className="rounded-xl bg-blue-50 p-3 text-sm text-blue-900">Ciclo estimado: {date(report.periodo.inicio)} até {date(report.periodo.fim)} (data de renovação). Consultas da sua igreja. Monitoramento desde {report.periodo.monitoramento_dia ? date(report.periodo.monitoramento_dia) : localDate(report.periodo.monitoramento_desde)}.</div>
   {q&&<div className={card}>
    <div className="flex items-center gap-2 font-semibold text-slate-700"><Gauge size={19}/> Franquia API.Bible · plataforma</div>
    <div className="mt-3 flex flex-wrap items-end justify-between gap-2"><p className="text-3xl font-bold text-slate-900">{number(q.chamadas_registradas)} <span className="text-sm font-medium text-slate-500">/ {number(q.limite)} chamadas registradas</span></p><p className="font-semibold text-slate-700">{percent(q.percentual)}</p></div>
    <div className="mt-3 h-3 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100,q.percentual)}><div className={"h-full rounded-full "+(q.alerta?"bg-amber-500":"bg-blue-600")} style={{width:Math.min(100,q.percentual)+"%"}}/></div>
    <div className="mt-3 grid grid-cols-2 gap-3 text-sm text-slate-600"><div>Saldo estimado<br/><strong className="text-lg text-slate-900">{number(q.saldo_estimado)}</strong></div><div>Catálogo / passagens<br/><strong className="text-lg text-slate-900">{number(q.catalogo)} / {number(q.passagem)}</strong></div></div>
    {q.alerta&&<p className="mt-3 flex gap-2 rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-800"><AlertTriangle size={18}/> Atingiu pelo menos 80% da franquia registrada.</p>}
    <p className="mt-3 text-xs text-slate-500">{q.cobertura_parcial?"Monitoramento iniciado durante este ciclo. ":""}Estimativa baseada apenas nas chamadas registradas por este ambiente, incluindo testes e tentativas. Confira o saldo oficial no painel da API.Bible.</p>
   </div>}
   {!q&&<p className="text-xs text-slate-500">A franquia global da API é visível somente ao responsável autorizado pela plataforma.</p>}
   <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
    {[
     {label:"Consultas",value:number(report.consultas),icon:BookOpen,note:number(report.erros)+" com erro"},
     {label:"Banco D1",value:number(report.d1),icon:Database,note:number(report.intervalos)+" por intervalo"},
     {label:"API · leituras",value:number(report.api),icon:Globe,note:number(report.cache_regional)+" pelo cache regional"},
     {label:"Economia",value:report.sucesso?number(report.economia_percentual)+"%":"—",icon:Activity,note:"Leituras sem nova consulta de texto"}
    ].map(({label,value,icon:Icon,note})=><div key={label} className={card}><Icon size={20} className="mb-3 text-blue-600"/><p className="text-xs font-semibold text-slate-500">{label}</p><p className="mt-1 break-words text-2xl font-bold text-slate-900">{value}</p><p className="mt-1 text-xs text-slate-500">{note}</p></div>)}
   </div>
   <div className={card}>
    <div className="flex items-center gap-2"><Clock size={20} className="text-blue-600"/><h2 className="font-bold text-slate-900">Desempenho por origem</h2></div>
    <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2"><span className="text-sm text-slate-500">Tempo médio geral</span><strong className="text-2xl text-slate-900">{report.tempo_medio_ms===null?"—":number(report.tempo_medio_ms)+" ms"}</strong></div>
    <div className="mt-4 grid gap-2 sm:grid-cols-3">
     {([{key:"d1",label:"Banco D1",icon:Database},{key:"api",label:"API.Bible",icon:Globe},{key:"cache_regional",label:"Cache regional",icon:Activity}] as const).map(({key,label,icon:Icon})=>{
      const metric=report.desempenho?.[key];
      return <div key={key} className="rounded-xl border border-slate-100 bg-slate-50 p-3"><div className="flex items-center gap-2 text-sm font-semibold text-slate-600"><Icon size={16}/>{label}</div><p className="mt-2 text-xl font-bold text-slate-900">{metric?.tempo_medio_ms==null?"—":number(metric.tempo_medio_ms)+" ms"}</p><p className="mt-1 text-xs text-slate-500">{metric?number(metric.consultas)+" consultas bem-sucedidas":"Sem dados disponíveis"}</p></div>;
     })}
    </div>
    <p className="mt-3 text-xs text-slate-500">Média do tempo total de resposta do servidor, agrupada pela origem do texto. D1 inclui o reaproveitamento de intervalos. Sem consultas, o indicador permanece vazio.</p>
   </div>
   <div className="grid gap-3 md:grid-cols-2">
    <div className={card}><h2 className="font-bold text-slate-900">Traduções mais utilizadas</h2><div className="mt-4 space-y-3">{report.traducoes.length?report.traducoes.map(x=><div key={x.versao}><div className="flex justify-between text-sm"><span className="font-medium">{x.versao}</span><span>{number(x.consultas)}</span></div><div className="mt-1 h-2 rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-600" style={{width:(x.consultas/Math.max(1,report.sucesso)*100)+"%"}}/></div></div>):<p className="text-sm text-slate-500">Nenhuma leitura registrada.</p>}</div></div>
    <div className={card}><h2 className="font-bold text-slate-900">Referências mais consultadas</h2><div className="mt-3 divide-y divide-slate-100">{report.referencias.length?report.referencias.map(x=><div key={x.referencia} className="flex justify-between gap-2 py-2 text-sm"><span>{reference(x.referencia)}</span><strong>{number(x.consultas)}</strong></div>):<p className="text-sm text-slate-500">Nenhuma referência registrada.</p>}</div></div>
   </div>
   <div className={card}><h2 className="font-bold text-slate-900">Evolução diária</h2><p className="text-xs text-slate-500">Verde: reutilizadas · azul: demais leituras</p><div className="mt-4 space-y-3">{report.serie.length?report.serie.map(x=><div key={x.dia} className="grid grid-cols-[5rem_1fr_3rem] items-center gap-2 text-xs"><span>{date(x.dia).slice(0,5)}</span><div className="flex h-3 overflow-hidden rounded-full bg-slate-100"><div className="bg-emerald-500" style={{width:(x.cache/max*100)+"%"}}/><div className="bg-blue-600" style={{width:((x.consultas-x.cache)/max*100)+"%"}}/></div><span className="text-right">{number(x.consultas)}</span></div>):<p className="text-sm text-slate-500">Os dados aparecerão após as primeiras leituras.</p>}</div></div>
   <p className="text-xs text-slate-500">Indicadores agregados, sem nomes ou identificação individual dos alunos. A economia considera leituras de texto bem-sucedidas; chamadas de catálogo e diagnósticos são contabilizadas separadamente na franquia global.</p>
  </>}
 </section>;
}
