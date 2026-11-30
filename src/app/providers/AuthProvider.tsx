import {PushNotificationService} from "@/modules/notifications/services/PushNotificationService";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import type { Pessoa } from "@/modules/people/types/Pessoa";
import { PlanService } from "@/shared/plans/PlanService";
import type { PlanoCompleto } from "@/shared/plans/PlanTypes";

type AuthContextType = {
 user: User | null; session: Session | null; pessoa: Pessoa | null;
 igrejaId: string | null; igrejaNome: string | null; igrejaLogoUrl: string | null;
 modoDemo: boolean; demoExpiraEm: string | null; plano: PlanoCompleto | null;
 isSuperAdmin: boolean; senhaTemporaria: boolean; assinaturaExpirada: boolean;
 loading: boolean; logout: () => Promise<void>;
};
const AuthContext = createContext({} as AuthContextType);
type Profile = {
 user: { id:string; email:string; nome:string; foto_url:string|null; created_at:string };
 pessoa: Pessoa | null;
 igreja: { id:string; nome:string; logo_url:string|null; modo_demo:boolean; demo_expira_em:string|null } | null;
};

export function AuthProvider({children}:{children:ReactNode}) {
 const [profile,setProfile] = useState<Profile|null>(null);
 const [plano,setPlano] = useState<PlanoCompleto|null>(null);
 const [loading,setLoading] = useState(true);
 const [failed,setFailed] = useState(false);
 useEffect(()=>{
   const controller = new AbortController();
   async function load(){
     try {
       const response=await fetch("/api/auth/profile",{credentials:"same-origin",cache:"no-store",signal:controller.signal});
       if(response.status===401){setProfile(null);return;}
       if(!response.ok) throw new Error("Não foi possível validar a sessão.");
       const data:Profile=await response.json();
       if(controller.signal.aborted)return;
       setProfile(data);
       if(data.pessoa?.igreja_id){
         const nextPlan=await PlanService.buscarPlanoDaIgreja(data.pessoa.igreja_id);
         if(!controller.signal.aborted)setPlano(nextPlan);
       }
     }catch(e){
       if(!controller.signal.aborted){console.error(e);setFailed(true);}
     }finally{if(!controller.signal.aborted)setLoading(false);}
   }
   void load();
   return ()=>controller.abort();
 },[]);
 async function logout(){
   await PushNotificationService.desativar().catch(()=>{});
   const response=await fetch("/api/auth/logout",{method:"POST",credentials:"same-origin"});
   if(!response.ok) throw new Error("Não foi possível encerrar a sessão.");
   setProfile(null);setPlano(null);
   localStorage.removeItem("login_at");
   sessionStorage.removeItem("ebd_auth_visual_v2");
   window.location.replace("/login");
 }
 const u=profile?.user;
 const user:User|null=u?{id:u.id,email:u.email,aud:"authenticated",created_at:u.created_at,app_metadata:{provider:"google"},user_metadata:{full_name:u.nome,name:u.nome,avatar_url:u.foto_url}}:null;
 const pessoa=profile?.pessoa??null;
 if(failed) return <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center"><p>Não foi possível validar a sessão do EBD Manager.</p><button className="rounded-xl bg-blue-600 px-5 py-3 text-white" onClick={()=>window.location.reload()}>Tentar novamente</button></div>;
 return <AuthContext.Provider value={{
   user, session:null, pessoa, igrejaId:pessoa?.igreja_id??null,
   igrejaNome:profile?.igreja?.nome??null, igrejaLogoUrl:profile?.igreja?.logo_url??null,
   modoDemo:profile?.igreja?.modo_demo===true,demoExpiraEm:profile?.igreja?.demo_expira_em??null,
   plano,isSuperAdmin:false,senhaTemporaria:pessoa?.senha_temporaria===true,
   assinaturaExpirada:false,loading,logout
 }}>{children}</AuthContext.Provider>;
}
export function useAuth(){return useContext(AuthContext);}
