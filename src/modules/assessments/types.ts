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
  distribuicao_pontos: DistributionMode;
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

// ---------- Missão 02: questões e banco de questões ----------

export type QuestionType = "MULTIPLA_UMA" | "MULTIPLA_VARIAS" | "VERDADEIRO_FALSO" | "DISCURSIVA" | "LACUNAS";
export type Difficulty = "FACIL" | "MEDIO" | "DIFICIL";
export type GradingMode = "INTEGRAL" | "PROPORCIONAL";
export type DistributionMode = "AUTOMATICA" | "MANUAL";

export type Alternative = { id?: string; texto: string; correta: boolean };
export type BlankConfig = { respostas: string[][]; diferenciar_maiusculas: boolean; diferenciar_acentos: boolean };

export type QuestionInput = {
  tipo: QuestionType;
  enunciado: string;
  pontuacao: number;
  referencia_biblica: string | null;
  explicacao: string | null;
  categoria: string | null;
  dificuldade: Difficulty | null;
  obrigatoria: boolean;
  correcao_modo: GradingMode;
  resposta_esperada: string | null;
  criterios_correcao: string | null;
  lacunas: BlankConfig | null;
  alternativas: Alternative[];
  trimestre_id?: string | null;
};

export type Question = QuestionInput & {
  id: string;
  avaliacao_id: string | null;
  origem_questao_id: string | null;
  ordem: number;
  versao: number;
  trimestre_id: string | null;
  arquivada: boolean;
  criado_por: string;
  criador_nome: string | null;
  created_at: string;
  updated_at: string;
  alternativas: Array<Alternative & { id: string; ordem: number }>;
  pendencias: string[];
  pode_editar?: boolean;
};

export type QuestionSummary = {
  total_questoes: number;
  pontuacao_maxima: number;
  pontuacao_distribuida: number;
  pontuacao_restante: number;
  completa: boolean;
  pendencias: string[];
};

export type QuestionList = {
  avaliacao: { id: string; titulo: string; status: AssessmentStatus; pontuacao_maxima: number; distribuicao_pontos: DistributionMode; trimestre_id: string | null };
  pode_editar: boolean;
  resumo: QuestionSummary;
  questoes: Question[];
  questao_id?: string;
  importadas?: number;
};

export type StudentQuestion = {
  id: string;
  tipo: QuestionType;
  enunciado: string;
  pontuacao: number;
  obrigatoria: boolean;
  referencia_biblica: string | null;
  lacunas?: number;
  alternativas: Array<{ id: string; texto: string }>;
};

export type AssessmentPreview = {
  avaliacao: StudentAssessment;
  gabarito: boolean;
  resumo: QuestionSummary;
  questoes: Array<Question | StudentQuestion>;
};

export type BankFilters = { q?: string; tipo?: string; dificuldade?: string; categoria?: string; referencia?: string; trimestre_id?: string; situacao?: "ativas" | "arquivadas" };
