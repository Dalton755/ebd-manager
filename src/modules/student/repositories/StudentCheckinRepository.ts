import type { Presenca } from "@/modules/attendance/types/Presenca";
type AulaHoje={id:string;numero:number;titulo:string;data:string;hora_inicio:string|null;hora_fim:string|null;link_drive:string|null;classe_id:string;professor:{id:string;nome:string}|null;trimestre:{numero:number;ano:number;tema:string;ativo:boolean;igreja_id:string}};
export type SituacaoCheckin={aula:AulaHoje|null;classeNome:string|null;checkinDisponivel:boolean;presencaRegistrada:boolean;mensagem:string};
async function call<T>(body?:unknown):Promise<T>{
 const r=await fetch("/api/attendance/student",{method:body===undefined?"GET":"POST",credentials:"same-origin",cache:"no-store",...(body===undefined?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});
 const data=await r.json();if(!r.ok)throw new Error(data.error||"Não foi possível consultar o check-in.");return data as T;
}
export class StudentCheckinRepository {
 static buscarSituacao(){return call<SituacaoCheckin>();}
 static registrar(aulaId:string,latitude:number,longitude:number,precisao?:number){return call<Presenca>({aula_id:aulaId,latitude,longitude,precisao:precisao??null});}
}
