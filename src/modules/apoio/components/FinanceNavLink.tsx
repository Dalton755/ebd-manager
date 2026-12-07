import {useEffect,useState} from 'react';
import {NavLink} from 'react-router-dom';
import {Wallet} from 'lucide-react';
import {financeApi,type Config} from '../api';
export function FinanceNavLink({onNavigate}:{onNavigate?:()=>void}){
 const [owner,setOwner]=useState(false);
 useEffect(()=>{let alive=true;financeApi<Config>('/config').then(c=>{if(alive)setOwner(c.owner);}).catch(()=>{});return()=>{alive=false;};},[]);
 if(!owner)return null;
 return <NavLink to="/administracao/contribuicoes" onClick={onNavigate} className="flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold text-slate-700"><Wallet size={18}/><span>Financeiro da plataforma</span></NavLink>;
}
