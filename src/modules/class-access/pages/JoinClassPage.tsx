import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BookOpen, Building2, Search, Clock3, LogOut, CheckCircle2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/modules/auth/hooks/useAuth";

type Church={id:string;nome:string;sigla:string|null};
type RequestStatus={id:string;status:"PENDENTE"|"APROVADO"|"RECUSADO";igreja_nome:string;sigla:string|null};
async function read<T>(path:string,options?:RequestInit):Promise<T>{
 const r=await fetch(path,{credentials:"same-origin",cache:"no-store",...options});
 const data=await r.json();
 if(!r.ok)throw new Error(data.error||"Não foi possível concluir a operação.");
 return data as T;
}
export function JoinClassPage(){
 const {user,pessoa,loading:authLoading,logout}=useAuth();
 const navigate=useNavigate();
 const [query,setQuery]=useState("");
 const [churches,setChurches]=useState<Church[]>([]);
 const [selected,setSelected]=useState<Church|null>(null);
 const [status,setStatus]=useState<RequestStatus|null>(null);
 const [ready,setReady]=useState(false);
 const [searching,setSearching]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [searchError,setSearchError]=useState("");
 const [retry,setRetry]=useState(false);
 useEffect(()=>{
  if(authLoading)return;
  if(!user){navigate("/login",{replace:true});return;}
  if(pessoa){navigate("/",{replace:true});return;}
  let active=true;
  async function check(){
   try{
    const data=await read<{solicitacao:RequestStatus|null}>("/api/access/status");
    if(!active)return;
    setStatus(data.solicitacao);setReady(true);setError("");
    if(data.solicitacao?.status==="APROVADO")window.location.replace("/");
   }catch(e){if(active)setError(e instanceof Error?e.message:"Erro ao consultar autorização.");}
  }
  void check();
  const timer=window.setInterval(()=>void check(),10000);
  return()=>{active=false;window.clearInterval(timer);};
 },[user?.id,pessoa?.id,authLoading,navigate]);
 useEffect(()=>{
  setChurches([]);setSearchError("");
  if(query.trim().length<2||selected||!ready||status?.status==="PENDENTE"){setSearching(false);return;}
  const controller=new AbortController();setSearching(true);
  const timer=window.setTimeout(async()=>{
   try{
    const rows=await read<Church[]>("/api/access/churches?q="+encodeURIComponent(query),{signal:controller.signal});
    if(!controller.signal.aborted)setChurches(rows);
   }catch(e){if(!controller.signal.aborted)setSearchError(e instanceof Error?e.message:"Erro na busca.");}
   finally{if(!controller.signal.aborted)setSearching(false);}
  },300);
  return()=>{window.clearTimeout(timer);controller.abort();};
 },[query,selected,ready,status?.status]);
 async function submit(){
  if(!selected||busy)return;
  setBusy(true);
  try{
   const data=await read<{solicitacao:RequestStatus}>("/api/access/request",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({igreja_id:selected.id})});
   setStatus(data.solicitacao);setSelected(null);setQuery("");setRetry(false);
   toast.success("Solicitação enviada ao administrador.");
  }catch(e){toast.error(e instanceof Error?e.message:"Erro ao solicitar acesso.");}
  finally{setBusy(false);}
 }
 if(authLoading||!user||pessoa)return <div className="flex min-h-dvh items-center justify-center text-slate-500">Preparando seu acesso...</div>;
 return <div className="min-h-dvh bg-gradient-to-b from-slate-950 via-blue-950 to-slate-950 px-4 py-8">
  <div className="mx-auto flex min-h-[calc(100dvh-4rem)] max-w-xl items-center">
   <section className="w-full overflow-hidden rounded-3xl bg-white shadow-2xl">
    <header className="bg-gradient-to-br from-blue-700 to-indigo-700 p-6 text-white">
     <BookOpen className="mb-3 h-8 w-8"/>
     <p className="text-xs font-bold uppercase tracking-widest text-blue-200">EBD Manager</p>
     <h1 className="mt-2 text-2xl font-black">{status?.status==="PENDENTE"?"Aguardando autorização":"Selecione sua igreja"}</h1>
     <p className="mt-2 text-sm text-blue-100">Olá, {user.user_metadata?.full_name||user.email}. Encontre sua igreja e solicite acesso à Escola Bíblica.</p>
    </header>
    <div className="space-y-4 p-6">
     {error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error} <button className="font-bold underline" onClick={()=>window.location.reload()}>Tentar novamente</button></p>}
     {!ready?<p className="text-sm text-slate-500">Consultando sua autorização...</p>:status?.status==="PENDENTE"?
      <div className="rounded-2xl bg-amber-50 p-5 text-amber-900"><Clock3 className="mb-3 h-8 w-8"/><h2 className="font-bold">Solicitação enviada</h2><p className="mt-2 text-sm">{status.igreja_nome}</p><p className="mt-2 text-sm">Aguarde a aprovação do administrador. Esta tela é atualizada automaticamente.</p><button className="mt-4 text-sm font-bold underline" onClick={()=>window.location.reload()}>Verificar agora</button></div>
     :status?.status==="APROVADO"?<p className="flex gap-2 text-green-700"><CheckCircle2/> Acesso aprovado. Abrindo o aplicativo...</p>
     :<>
      {status?.status==="RECUSADO"&&<div className="rounded-xl bg-red-50 p-4 text-sm text-red-700"><XCircle className="mb-2"/>Solicitação recusada por {status.igreja_nome}. {!retry&&<button className="mt-2 block font-bold underline" onClick={()=>setRetry(true)}>Pesquisar outra igreja ou solicitar novamente</button>}</div>}
      {(status?.status!=="RECUSADO"||retry)&&<>
       <label htmlFor="church-search" className="block text-sm font-bold text-slate-700">Nome ou sigla da igreja</label>
       <div className="flex items-center gap-2 rounded-xl border border-slate-300 px-3"><Search className="h-5 w-5 text-slate-400"/><input id="church-search" value={query} onChange={e=>{setQuery(e.target.value);setSelected(null);}} placeholder="Ex.: ADVE ou Assembleia" className="w-full bg-transparent py-3 outline-none" autoComplete="off"/></div>
       {selected?<div className="rounded-xl border border-blue-300 bg-blue-50 p-4"><p className="font-bold text-blue-900">{selected.nome}</p><p className="text-sm text-blue-700">{selected.sigla}</p><button className="mt-2 text-sm font-semibold underline" onClick={()=>{setSelected(null);setQuery("");}}>Trocar igreja</button></div>:<div className="max-h-72 space-y-2 overflow-y-auto">
        {searching?<p className="text-sm text-slate-500">Buscando igrejas...</p>:searchError?<p className="text-sm text-red-600">{searchError}</p>:query.trim().length>=2&&churches.length===0?<p className="text-sm text-slate-500">Nenhuma igreja encontrada. Tente outro nome ou sigla.</p>:null}
        {churches.map(c=><button key={c.id} type="button" onClick={()=>setSelected(c)} className="flex w-full items-center gap-3 rounded-xl border border-slate-200 p-3 text-left hover:border-blue-500"><Building2 className="h-5 w-5 shrink-0 text-blue-600"/><span><strong className="block text-slate-800">{c.nome}</strong>{c.sigla&&<small className="text-slate-500">{c.sigla}</small>}</span></button>)}
        {churches.length===50&&<p className="text-xs text-slate-500">Refine a busca para localizar outras igrejas.</p>}
       </div>}
       <button disabled={!selected||busy} onClick={()=>void submit()} className="w-full rounded-xl bg-blue-600 py-3 font-bold text-white disabled:opacity-40">{busy?"Enviando...":"Solicitar acesso"}</button>
      </>}
     </>}
     <button onClick={()=>void logout()} className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 py-3 text-sm font-semibold text-slate-600"><LogOut className="h-4 w-4"/> Trocar conta / sair</button>
    </div>
   </section>
  </div>
 </div>;
}
