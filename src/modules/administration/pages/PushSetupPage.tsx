import {useState} from "react";
import {useAuth} from "@/modules/auth/hooks/useAuth";
import {KeyRound,Copy} from "lucide-react";
export function PushSetupPage(){
 const {pessoa}=useAuth();
 const [key,setKey]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 if(pessoa?.perfil!=="ADMIN")return <p className="rounded-xl bg-white p-5 text-slate-700">Acesso restrito à administração.</p>;
 async function generate(){
  setBusy(true);setMessage("");
  try{
   const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
   setKey(JSON.stringify(await crypto.subtle.exportKey("jwk",pair.privateKey)));
   setMessage("Chave gerada neste navegador.");
  }catch{setMessage("Não foi possível gerar a chave neste navegador.");}finally{setBusy(false);}
 }
 async function copy(){
  try{await navigator.clipboard.writeText(key);setMessage("Copiado. Cole diretamente no Secret da Cloudflare.");}
  catch{setMessage("Selecione o conteúdo e copie manualmente.");}
 }
 return <section className="mx-auto max-w-xl space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
  <div className="flex items-center gap-3 text-blue-700"><KeyRound size={24}/><h1 className="text-xl font-bold text-slate-900">Configurar avisos Push</h1></div>
  <p className="text-sm leading-relaxed text-slate-600">Gere a chave privada somente se ainda não configurou este ambiente. Ela é criada localmente, sem ser enviada ao servidor nem gravada no navegador.</p>
  <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Cole o JSON no Secret <strong>PUSH_VAPID_JWK</strong> do Worker de homologação. Não compartilhe a chave. Se já existe uma chave configurada, mantenha a original.</p>
  <button type="button" disabled={busy||!!key} onClick={()=>void generate()} className="w-full rounded-xl bg-blue-600 px-4 py-3 font-bold text-white disabled:opacity-50">Gerar chave local</button>
  {key&&<><textarea readOnly value={key} autoComplete="off" spellCheck={false} aria-label="Chave privada" className="h-44 w-full rounded-xl border border-slate-200 p-3 font-mono text-xs"/><button type="button" onClick={()=>void copy()} className="flex w-full items-center justify-center gap-2 rounded-xl border border-blue-200 p-3 font-bold text-blue-700"><Copy size={18}/>Copiar chave privada</button></>}
  {message&&<p role="status" className="text-sm text-slate-700">{message}</p>}
 </section>;
}
