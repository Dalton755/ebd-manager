import type { Presenca } from "../types/Presenca";
import type { Pessoa } from "@/modules/people/types/Pessoa";
type CheckinConfig={id:string;nome:string;latitude:number;longitude:number;raio_metros:number;ativo:number};
async function api<T>(resource:string,method="GET",body?:unknown):Promise<T>{
 const r=await fetch("/api/attendance/"+resource,{method,credentials:"same-origin",cache:"no-store",...(body===undefined?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});
 const data=await r.json();
 if(!r.ok)throw new Error(data.error||"Não foi possível consultar as presenças.");
 return data as T;
}
export class AttendanceRepository {
 static async listarAlunosDaAula(aulaId:string){return api<Pessoa[]>("roster?"+new URLSearchParams({aula_id:aulaId}));}
 static async listarPorData(data:string){return this.listarPorPeriodo(data,data);}
 static async listarPorPeriodo(dataInicial:string,dataFinal:string){return api<Presenca[]>("list?"+new URLSearchParams({inicio:dataInicial,fim:dataFinal}));}
 static async listarPorAula(aulaId:string){return this.listarPorAulas([aulaId]);}
 static async listarPorAulas(aulaIds:string[]){
  const ids=[...new Set(aulaIds)];const rows:Presenca[]=[];
  for(let i=0;i<ids.length;i+=80)rows.push(...await api<Presenca[]>("list?"+new URLSearchParams({aulas:ids.slice(i,i+80).join(",")})));
  return rows.sort((a,b)=>b.data.localeCompare(a.data)||(b.hora_checkin??"").localeCompare(a.hora_checkin??""));
 }
 static async listarSemAula(){return api<Presenca[]>("list?legacy=1");}
 static async listarTodas(){return api<Presenca[]>("list");}
 static async registrarPresencaNaAula(pessoaId:string,aulaId:string,data:string,_registradoPor:string){return api<Presenca>("manual","POST",{pessoa_id:pessoaId,aula_id:aulaId,data});}
 static async registrarPresenca(pessoaId:string,data:string,tipoRegistro:"CHECKIN"|"CHAMADA",_registradoPor?:string){
  if(tipoRegistro==="CHECKIN")throw new Error("Use o check-in da aula. A migração do check-in por localização será habilitada na próxima etapa.");
  return api<Presenca>("manual","POST",{pessoa_id:pessoaId,data});
 }
 static async removerPresenca(pessoaId:string,data:string){await api("manual","DELETE",{pessoa_id:pessoaId,data});}
 static async removerPresencaDaAula(pessoaId:string,aulaId:string){await api("manual","DELETE",{pessoa_id:pessoaId,aula_id:aulaId});}
 static async validarPresenca(presencaId:string,_validadoPor:string){return api<Presenca>("validate","POST",{id:presencaId,status:"VALIDADO"});}
 static async rejeitarPresenca(presencaId:string,_validadoPor:string,observacao?:string){return api<Presenca>("validate","POST",{id:presencaId,status:"REJEITADO",observacao});}
 static async buscarConfiguracaoCheckin(_igrejaId:string){return api<CheckinConfig|null>("config");}
 static async listarMinhasPresencas(_pessoaId:string){return api<Presenca[]>("list?mine=1");}
}
