import { useEffect,useState } from "react";
import { UserCog, CheckCircle2, XCircle, Clock3, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/modules/auth/hooks/useAuth";
type Solic={id:string;nome:string;email:string;status:"PENDENTE"|"APROVADO"|"RECUSADO";solicitado_em:string;decidido_em:string|null};
type Classe={id:string;nome:string};
async function request<T>(path:string,options?:RequestInit):Promise<T>{
 const r=await fetch(path,{credentials:"same-origin",cache:"no-store",...options});
 const data=await r.json();if(!r.ok)throw new Error(data.error||"Não foi possível concluir a operação.");return data as T;
}
export function UserApprovalPage(){
 const {pessoa}=useAuth();
 const [rows,setRows]=useState<Solic[]>([]);
 const [classes,setClasses]=useState<Classe[]>([]);
 const [selected,setSelected]=useState<Record<string,string>>({});
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState<string|null>(null);
 const [error,setError]=useState("");
 async function refresh(){
  try{const data=await request<Solic[]>("/api/access/admin");setRows(data);setError("");}
  catch(e){setError(e instanceof Error?e.message:"Erro ao consultar autorizações.");}
  finally{setLoading(false);}
 }
 useEffect(()=>{
  if(pessoa?.perfil!=="ADMIN")return;
  void refresh();
  void request<Classe[]>("/api/classes").then(setClasses).catch(()=>{});
  const timer=window.setInterval(()=>void refresh(),10000);
  return()=>window.clearInterval(timer);
 },[pessoa?.id,pessoa?.perfil]);
 async function decide(row:Solic,decision:"APROVADO"|"RECUSADO"){
  if(busy)return;
  if(!window.confirm(decision==="APROVADO"?"Autorizar o acesso de "+row.nome+" como aluno?":"Recusar o acesso de "+row.nome+"?"))return;
  setBusy(row.id);
  try{
   await request("/api/access/admin/"+encodeURIComponent(row.id),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({decisao:decision,classe_id:selected[row.id]||null})});
   toast.success(decision==="APROVADO"?"Acesso autorizado.":"Solicitação recusada.");
   await refresh();
  }catch(e){toast.error(e instanceof Error?e.message:"Erro ao registrar decisão.");}
  finally{setBusy(null);}
 }
 if(pessoa?.perfil!=="ADMIN")return <div className="rounded-xl bg-white p-6 text-slate-700">Somente o administrador da igreja pode autorizar acessos.</div>;
 const pending=rows.filter(r=>r.status==="PENDENTE");
 const history=rows.filter(r=>r.status!=="PENDENTE");
 return <div className="mx-auto max-w-5xl space-y-5">
  <header className="flex items-start justify-between gap-2"><div><h1 className="flex items-center gap-3 text-2xl font-black text-slate-900"><UserCog className="text-blue-600"/> Autorização</h1><p className="mt-1 text-sm text-slate-500">Solicitações de acesso à sua igreja.</p></div><button onClick={()=>void refresh()} className="rounded-xl border bg-white p-3 text-blue-700" aria-label="Atualizar solicitações"><RefreshCw size={18}/></button></header>
  <div className="rounded-2xl border border-blue-100 bg-blue-50 p-4 text-blue-900"><p className="font-bold">{pending.length} {pending.length===1?"solicitação pendente":"solicitações pendentes"}</p><p className="mt-1 text-sm">Aprove apenas pessoas que fazem parte da sua Escola Bíblica. Selecione uma classe se desejar.</p></div>
  {error&&<div role="alert" className="rounded-xl bg-red-50 p-4 text-red-700">{error}</div>}
  {loading?<p className="text-slate-500">Carregando solicitações...</p>:!error&&pending.length===0?<div className="rounded-2xl border bg-white p-6 text-center text-slate-500"><Clock3 className="mx-auto mb-2"/> Nenhuma solicitação pendente.</div>:null}
  {pending.map(r=><article key={r.id} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
   <div><h2 className="break-words text-lg font-bold text-slate-900">{r.nome}</h2><p className="break-all text-sm text-slate-500">{r.email}</p><p className="mt-1 text-xs text-slate-500">{new Date(r.solicitado_em).toLocaleString("pt-BR")}</p></div>
   <label className="block text-sm font-semibold text-slate-700">Classe (opcional)<select value={selected[r.id]||""} onChange={e=>setSelected(s=>({...s,[r.id]:e.target.value}))} className="mt-2 w-full rounded-xl border border-slate-300 p-3"><option value="">Definir depois</option>{classes.map(c=><option key={c.id} value={c.id}>{c.nome}</option>)}</select></label>
   <div className="flex gap-2"><button disabled={!!busy} onClick={()=>void decide(r,"APROVADO")} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-green-600 p-3 font-bold text-white disabled:opacity-50"><CheckCircle2 size={18}/> Aprovar</button><button disabled={!!busy} onClick={()=>void decide(r,"RECUSADO")} className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-red-200 p-3 font-bold text-red-600 disabled:opacity-50"><XCircle size={18}/> Recusar</button></div>
  </article>)}
  {history.length>0&&<section className="space-y-2"><h2 className="text-lg font-bold text-slate-800">Histórico</h2>{history.map(r=><div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-white p-4"><div className="min-w-0"><p className="break-words font-semibold">{r.nome}</p><p className="break-all text-sm text-slate-500">{r.email}</p></div><span className={r.status==="APROVADO"?"text-sm font-bold text-green-700":"text-sm font-bold text-red-600"}>{r.status==="APROVADO"?"Aprovado":"Recusado"}</span></div>)}</section>}
 </div>;
}
