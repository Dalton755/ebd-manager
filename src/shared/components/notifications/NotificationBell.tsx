import {useCallback,useEffect,useState} from "react";
import {Bell,Check,CheckCheck,X} from "lucide-react";
import {Link,useNavigate,useLocation} from "react-router-dom";
import {toast} from "sonner";
import {useAuth} from "@/modules/auth/hooks/useAuth";
import {PushNotificationService} from "@/modules/notifications/services/PushNotificationService";
import {NotificationService} from "@/modules/notifications/services/NotificationService";
import type {Inbox,Notificacao} from "@/modules/notifications/repositories/NotificationRepository";
const preferenceLabels:Record<string,string>={AULAS:"Novas aulas",LEMBRETES:"Lembretes de aulas",HORARIOS:"Alterações e cancelamentos",CHECKIN:"Avisos de check-in",COMUNICADOS:"Comunicados da administração",PROFESSORES:"Lembretes para professores"};
function Preferences(){
 const [items,setItems]=useState<{tipo:string;ativo:number}[]>([]),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 async function load(){const r=await fetch("/api/push/preferences",{cache:"no-store"});if(!r.ok)throw Error("Não foi possível carregar preferências.");setItems((await r.json()).items);}
 useEffect(()=>{void load().catch(e=>setMessage(e.message));},[]);
 async function save(tipo:string,ativo:number){setBusy(true);setMessage("");try{const r=await fetch("/api/push/preferences",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({tipo,ativo})});if(!r.ok)throw Error("Não foi possível salvar.");setItems(old=>old.map(x=>x.tipo===tipo?{tipo,ativo}:x));setMessage("Preferência salva.");}catch(e){setMessage(e instanceof Error?e.message:"Erro ao salvar.");}finally{setBusy(false);}}
 return <details className="mt-3 rounded-lg border border-slate-200 p-2"><summary className="cursor-pointer font-semibold text-blue-700">Preferências de notificações</summary><p className="my-2 text-slate-500">Controle os avisos Push em todos os seus dispositivos. As mensagens continuam na caixa de notificações.</p><div className="max-h-[25dvh] overflow-y-auto">{items.map(x=><label key={x.tipo} className="flex items-center justify-between gap-2 border-b py-3"><span>{preferenceLabels[x.tipo]}</span><input type="checkbox" checked={!!x.ativo} disabled={busy} onChange={e=>void save(x.tipo,e.target.checked?1:0)}/></label>)}</div>{message&&<p role="status" className="mt-2">{message}</p>}</details>;
}
export function NotificationBell(){
 const {pessoa}=useAuth();
 const navigate=useNavigate(),location=useLocation();
 const [inbox,setInbox]=useState<Inbox>({items:[],nao_lidas:0});
 const [open,setOpen]=useState(false),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const [pushOn,setPushOn]=useState(false),[pushBusy,setPushBusy]=useState(false),[pushMessage,setPushMessage]=useState("");
 useEffect(()=>{if(open&&pessoa?.id)void PushNotificationService.ativo(pessoa.id).then(setPushOn).catch(()=>setPushOn(false));},[open,pessoa?.id]);
 async function pushAction(action:"enable"|"disable"|"test"){
  if(!pessoa?.id)return;setPushBusy(true);setPushMessage("");
  try{if(action==="enable"){await PushNotificationService.registrarDispositivo(pessoa.id);setPushOn(true);setPushMessage("Avisos ativados neste dispositivo.");}else if(action==="disable"){await PushNotificationService.desativar();setPushOn(false);setPushMessage("Avisos desativados.");}else{await PushNotificationService.teste();setPushMessage("Aviso aceito pelo serviço. Confira a notificação no celular.");}}catch(e){if(e instanceof Error&&e.name==="PushDeniedError")void fetch("/api/avaliacoes/notificacoes/preferencias",{method:"PUT",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({push_recusado:true})}).catch(()=>{});setPushMessage(e instanceof Error?e.message:"Não foi possível configurar avisos.");}finally{setPushBusy(false);}
 }
 const refresh=useCallback(async()=>{
  if(!pessoa?.id)return;
  try{setInbox(await NotificationService.buscarInbox());setError("");}
  catch{setError("Não foi possível carregar notificações.");}
 },[pessoa?.id]);
 useEffect(()=>{void refresh();const timer=window.setInterval(()=>{if(!document.hidden)void refresh();},30000);return()=>window.clearInterval(timer);},[refresh,location.pathname]);
 useEffect(()=>setOpen(new URLSearchParams(location.search).get("notificacoes")==="1"),[location.pathname,location.search]);
 async function read(item:Notificacao){
  try{if(!item.lida)await NotificationService.marcarComoLida(item.id);void refresh();setOpen(false);const d=await NotificationService.destino(item);if(d.aviso)toast.info(d.aviso);if(d.url.startsWith("/")&&!d.url.startsWith("//"))navigate(d.url);}
  catch{setError("Não foi possível marcar a notificação.");}
 }
 async function all(){setBusy(true);try{await NotificationService.marcarTodasComoLidas();await refresh();}catch{setError("Não foi possível marcar todas.");}finally{setBusy(false);}}
 return <div className="relative">
  <button type="button" aria-label="Notificações" aria-expanded={open} onClick={()=>{setOpen(!open);if(!open)void refresh();}} className="relative rounded-full p-2 text-slate-600 hover:bg-slate-100">
   <Bell size={21}/>{inbox.nao_lidas>0&&<span className="absolute -right-0.5 -top-0.5 rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{inbox.nao_lidas>99?"99+":inbox.nao_lidas}</span>}
  </button>
  {open&&<>
   <button type="button" aria-label="Fechar notificações" onClick={()=>setOpen(false)} className="fixed inset-0 z-40"/>
   <section aria-label="Caixa de notificações" className="fixed inset-x-2 top-[3.75rem] z-50 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96">
    <div className="flex items-center justify-between border-b border-slate-100 p-3"><div><h3 className="font-bold text-slate-900">Notificações</h3><p className="text-xs text-slate-500">{inbox.nao_lidas} não lidas</p></div><button type="button" aria-label="Fechar" onClick={()=>setOpen(false)} className="p-2"><X size={18}/></button></div>
    <div className="flex justify-between gap-2 border-b border-slate-100 p-2 text-xs"><span className="flex gap-1"><button type="button" onClick={()=>void refresh()} className="rounded-lg px-2 py-2 text-blue-700">Atualizar</button><Link to="/notificacoes" onClick={()=>setOpen(false)} className="rounded-lg px-2 py-2 font-semibold text-blue-700">Ver todas</Link><Link to="/notificacoes/preferencias" onClick={()=>setOpen(false)} className="rounded-lg px-2 py-2 text-blue-700">Preferências</Link></span><button type="button" disabled={busy||!inbox.nao_lidas} onClick={()=>void all()} className="flex items-center gap-1 rounded-lg px-2 py-2 text-blue-700 disabled:opacity-40"><CheckCheck size={15}/>Marcar todas como lidas</button></div>
    <div className="border-b border-slate-100 p-3 text-xs">
     <p className="font-semibold text-slate-800">Avisos no celular</p>
     <p className="mt-1 text-slate-500">Receba um aviso discreto, mesmo com o app fechado.</p>
     <div className="mt-2 flex flex-wrap gap-2">
      <button type="button" disabled={pushBusy} onClick={()=>void pushAction(pushOn?"disable":"enable")} className="rounded-lg border border-blue-200 px-3 py-2 font-semibold text-blue-700 disabled:opacity-50">{pushOn?"Desativar avisos":"Ativar avisos"}</button>
      {pushOn&&<button type="button" disabled={pushBusy} onClick={()=>void pushAction("test")} className="rounded-lg bg-blue-600 px-3 py-2 font-semibold text-white disabled:opacity-50">Enviar teste</button>}
     </div>
     <Preferences key={pessoa?.id}/>
     {pushMessage&&<p role="status" className="mt-2 text-slate-700">{pushMessage}</p>}
    </div>
    <div className="max-h-[40dvh] overflow-y-auto overscroll-contain">
     {error?<p role="alert" className="p-4 text-sm text-red-700">{error}</p>:inbox.items.length===0?<p className="p-8 text-center text-sm text-slate-500">Nenhuma notificação.</p>:inbox.items.map(item=><button key={item.id} type="button" onClick={()=>void read(item)} className={"flex w-full gap-3 border-b border-slate-100 p-4 text-left "+(item.lida?"bg-white":"bg-blue-50")}><span className="shrink-0 text-blue-600">{item.lida?<Check size={18}/>:<Bell size={18}/>}</span><span className="min-w-0"><span className="block text-sm font-semibold text-slate-900">{item.titulo}</span><span className="mt-1 block break-words text-xs text-slate-600">{item.mensagem}</span><span className="mt-1 block text-[10px] text-slate-400">{new Date(item.created_at).toLocaleString("pt-BR")}</span></span></button>)}
    </div>
   </section>
  </>}
 </div>;
}
