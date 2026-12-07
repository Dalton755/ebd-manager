import {useEffect,useState} from "react";
import {useAuth} from "@/app/providers/AuthProvider";
import {LoadingSpinner} from "@/shared/components/ui/LoadingSpinner";
import {DashboardService,type DashboardResumo} from "../services/DashboardService";
import {DashboardIgrejaPage} from "./DashboardIgrejaPage";
export function DashboardPage(){
 const {igrejaId}=useAuth();
 const [resumo,setResumo]=useState<DashboardResumo|null>(null);
 const [erro,setErro]=useState("");
 const [loading,setLoading]=useState(true);
 const [revision,setRevision]=useState(0);
 useEffect(()=>{
  let active=true;
  setLoading(true);setErro("");
  if(!igrejaId){setErro("Igreja do usuário não identificada.");setLoading(false);return;}
  DashboardService.carregarResumo(igrejaId).then(data=>{if(active)setResumo(data);}).catch(e=>{if(active)setErro(e instanceof Error?e.message:"Não foi possível carregar o dashboard.");}).finally(()=>{if(active)setLoading(false);});
  return ()=>{active=false;};
 },[igrejaId,revision]);
 if(loading)return <LoadingSpinner text="Carregando Dashboard..."/>;
 if(erro||!resumo)return <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-red-800"><p>{erro||"Indicadores indisponíveis."}</p><button type="button" className="mt-3 rounded-xl bg-white px-4 py-2 font-semibold" onClick={()=>setRevision(x=>x+1)}>Tentar novamente</button></div>;
 return <div className="space-y-3"><div className="flex justify-end"><button type="button" className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold" onClick={()=>setRevision(x=>x+1)}>Atualizar indicadores</button></div><DashboardIgrejaPage key={revision} igrejaId={igrejaId} resumoInicial={resumo}/></div>;
}
