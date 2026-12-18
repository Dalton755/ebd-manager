export type AssessmentStatus = "RASCUNHO" | "AGENDADA" | "LIBERADA" | "ENCERRADA" | "ARQUIVADA";
export type ReleaseMode = "MANUAL" | "AGENDADA";
export type ResultMode = "IMEDIATA" | "APOS_ENCERRAMENTO" | "MANUAL";

export type MenuKey = "nova" | "importar" | "banco" | "disponiveis" | "andamento" | "correcoes" | "resultados" | "ranking" | "historico";

export type MenuItem = { chave: MenuKey; titulo: string; missao: number };

export type Capabilities = {
  acesso: boolean;
  gerenciar: boolean;
  escopo_igreja: boolean;
  criar: boolean;
  importar: boolean;
  banco_questoes: boolean;
  liberar: boolean;
  corrigir: boolean;
  resultados: boolean;
  ranking: boolean;
  exportar: boolean;
  responder: boolean;
  historico_pessoal: boolean;
};

export type Option = { id: string; nome: string };
export type Trimester = { id: string; numero: number; ano: number; tema: string; ativo: boolean };

export type AssessmentScope = {
  perfil: string;
  capacidades: Capabilities;
  menu: MenuItem[];
  classes: Option[];
  congregacoes: Option[];
  trimestres: Trimester[];
};

export type AssessmentSettings = {
  titulo: string;
  descricao: string;
  instrucoes: string;
  congregacao_id: string | null;
  trimestre_id: string | null;
  aula_id: string | null;
  modo_liberacao: ReleaseMode;
  libera_em: string | null;
  encerra_em: string | null;
  duracao_minutos: number | null;
  tentativas_max: number;
  pontuacao_maxima: number;
  nota_minima: number;
  embaralhar_questoes: boolean;
  embaralhar_alternativas: boolean;
  exibicao_resultado: ResultMode;
  permite_biblia: boolean;
};

export type Assessment = AssessmentSettings & {
  id: string;
  igreja_id: string;
  status: AssessmentStatus;
  versao: number;
  classes: Option[];
  total_questoes: number;
  pode_editar: boolean;
  criado_por: string;
  criador_nome: string | null;
  created_at: string;
  updated_at: string;
};

export type StudentAssessment = {
  id: string;
  titulo: string;
  descricao: string;
  instrucoes: string;
  status: AssessmentStatus;
  libera_em: string | null;
  encerra_em: string | null;
  duracao_minutos: number | null;
  tentativas_max: number;
  pontuacao_maxima: number;
  nota_minima: number;
  permite_biblia: boolean;
  professor: string | null;
  total_questoes: number;
  tentativas_usadas: number;
};

export type AssessmentEvent = {
  id: string;
  tipo: string;
  detalhes: Record<string, unknown>;
  created_at: string;
  pessoa_nome: string | null;
};
