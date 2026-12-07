import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "@/modules/auth/hooks/useAuth";
import { StudentCheckinService } from "@/modules/student/services/StudentCheckinService";

type AulaEmAndamento={id:string;numero:number;titulo:string;data:string;hora_inicio:string;hora_fim:string};
export function useClassroomStatus(){
 const {pessoa}=useAuth();
 const {pathname,search}=useLocation();
 const [aulaAtual,setAulaAtual]=useState<AulaEmAndamento|null>(null);
 useEffect(()=>{
  let ativo=true;
  async function verificar(){
   if(pessoa?.perfil!=="ALUNO"||!pessoa.id||!pessoa.igreja_id||!pessoa.classe_id){if(ativo)setAulaAtual(null);return;}
   try{
    const situacao=await StudentCheckinService.buscarSituacaoAulaHoje(pessoa.id,pessoa.igreja_id,pessoa.classe_id);
    if(!ativo)return;
    const aula=situacao.aula;
    const now=new Intl.DateTimeFormat("en-GB",{timeZone:"America/Sao_Paulo",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date());
    if(situacao.presencaRegistrada&&aula?.hora_inicio&&aula.hora_fim&&now>=aula.hora_inicio.slice(0,5)&&now<=aula.hora_fim.slice(0,5)){
     setAulaAtual({...aula,hora_inicio:aula.hora_inicio,hora_fim:aula.hora_fim});
    }else setAulaAtual(null);
   }catch{if(ativo)setAulaAtual(null);}
  }
  void verificar();
  const timer=window.setInterval(verificar,30000);
  return ()=>{ativo=false;window.clearInterval(timer);};
 },[pessoa?.id,pessoa?.perfil,pessoa?.igreja_id,pessoa?.classe_id,pathname,search]);
 return {emAula:!!aulaAtual,aulaAtual};
}
