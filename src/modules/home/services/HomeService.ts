import type { Aula } from "@/modules/lessons/types/Aula";
import type { Trimestre } from "@/modules/lessons/types/Trimestre";
import type { ApresentacaoAula } from "@/modules/lessons/types/ApresentacaoAula";
export type ProximaAulaHome = {
    id: string;
    numero: number;
    titulo: string;
    data: string;
    horario: string;
    link_drive: string | null;
    imagem_path: string | null;
    imagem_nome: string | null;
    imagem_posicao_x: number;
    imagem_posicao_y: number;
    imagem_zoom: number;
    professor: string | null;
    apresentacao_publicada: boolean;
    tem_apresentacao: boolean;
};

export type AulaEscalaHome = {
    id: string;
    numero: number;
    titulo: string;
    data: string;
    horario: string;
    link_drive: string | null;
    imagem_path: string | null;
    imagem_nome: string | null;
    imagem_posicao_x: number;
    imagem_posicao_y: number;
    imagem_zoom: number;
};

export type FrequenciaHome = {
    totalAulas: number;
    presencas: number;
    faltas: number;
    sequencia: number;
    participouUltima: boolean;
};


export type PortalOverview = {
 trimestre: Trimestre|null; classe: {id:string;nome:string}|null;
 aulas: Aula[]; apresentacoes: Record<string,ApresentacaoAula|null>;
 motivo: "sem_classe"|"sem_trimestre"|"sem_aulas"|null;
 proximaAula: ProximaAulaHome|null; frequencia: FrequenciaHome; escala: AulaEscalaHome[];
};
export class HomeService {
 static async buscarPortal():Promise<PortalOverview>{
  const r=await fetch("/api/student/overview",{credentials:"same-origin",cache:"no-store"});
  const data=await r.json();if(!r.ok)throw new Error(data.error||"Não foi possível carregar sua área.");
  return data as PortalOverview;
 }
 static async buscarProximaAula(_classeId?:string){return (await this.buscarPortal()).proximaAula;}
 static async buscarFrequenciaAluno(_pessoaId:string,_classeId?:string|null){return (await this.buscarPortal()).frequencia;}
 static async buscarEscalaProfessor(_pessoaId:string){return (await this.buscarPortal()).escala;}
}
