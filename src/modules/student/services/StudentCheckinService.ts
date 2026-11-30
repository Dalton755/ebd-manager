import { StudentCheckinRepository } from "../repositories/StudentCheckinRepository";
export class StudentCheckinService {
 static async buscarAulaDeHoje(_igrejaId:string,_classeId:string){return (await StudentCheckinRepository.buscarSituacao()).aula;}
 static async buscarSituacaoAulaHoje(_pessoaId:string,_igrejaId:string,_classeId:string){return StudentCheckinRepository.buscarSituacao();}
 static async realizarCheckin(_pessoaId:string,_igrejaId:string,_classeId:string,latitude:number,longitude:number,precisao?:number,aulaId?:string){
  const target=aulaId??(await StudentCheckinRepository.buscarSituacao()).aula?.id;
  if(!target)throw new Error("Não existe uma aula agendada para hoje.");
  return StudentCheckinRepository.registrar(target,latitude,longitude,precisao);
 }
}
