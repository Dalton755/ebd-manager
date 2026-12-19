import { AssessmentApiError } from "./AssessmentService";
import type { QuestionInput } from "../types";

export type ImportOrigin = "PDF" | "DOCX" | "GOOGLE_DOCS" | "TEXTO";
export type ImportStatus = "RASCUNHO" | "CONCLUIDA" | "CANCELADA";
export type ImportRecord = {
  id: string;
  origem: ImportOrigin;
  nome: string;
  status: ImportStatus;
  link_origem: string | null;
  questoes_identificadas: number;
  questoes_importadas: number;
  destino_tipo: "NOVA_AVALIACAO" | "AVALIACAO" | "BANCO" | null;
  avaliacao_id: string | null;
  avaliacao_titulo: string | null;
  criado_por: string;
  criador_nome: string | null;
  created_at: string;
  updated_at: string;
  concluida_em: string | null;
  documento: { id: string; tamanho_bytes: number; tipo_mime: string; status_extracao: string } | null;
  tem_original: boolean;
  texto_extraido?: string | null;
  rascunho?: unknown;
};
export type PreviousImport = { id: string; status: ImportStatus; created_at: string; questoes_importadas: number };
export type ImportList = {
  items: ImportRecord[];
  limites: { max_bytes: number; formatos: ImportOrigin[]; max_questoes: number };
  google_disponivel: boolean;
  armazenamento_disponivel: boolean;
};
type Created = { importacao: ImportRecord; anteriores: PreviousImport[]; repetida?: boolean; avisos?: string[] };

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch("/api/avaliacoes/importacoes" + path, { credentials: "same-origin", cache: "no-store", ...init });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const { error, ...extra } = data ?? {};
    throw new AssessmentApiError(typeof error === "string" ? error : "Não foi possível concluir a operação.", response.status, extra);
  }
  return data as T;
}
const json = (method: string, body: unknown, headers: Record<string, string> = {}): RequestInit =>
  ({ method, body: JSON.stringify(body), headers: { "Content-Type": "application/json", ...headers } });
const enc = encodeURIComponent;

export type ConfirmInput = {
  destino: "BANCO" | "AVALIACAO";
  avaliacao_id?: string;
  nova?: boolean;
  trimestre_id?: string | null;
  questoes: QuestionInput[];
};

export const ImportService = {
  list: (status?: ImportStatus) => request<ImportList>(status ? "?status=" + status : ""),
  get: (id: string) => request<Created>("/" + enc(id)),
  uploadFile: (file: File, mime: string, key: string) =>
    request<Created>("", { method: "POST", body: file, headers: { "Content-Type": mime, "X-File-Name": enc(file.name), "Idempotency-Key": key } }),
  createText: (nome: string, texto: string, key: string) =>
    request<Created>("", json("POST", { origem: "TEXTO", nome, texto }, { "Idempotency-Key": key })),
  patch: (id: string, body: { texto_extraido?: string; rascunho?: unknown; questoes_identificadas?: number; status_extracao?: "CONCLUIDA" | "SEM_TEXTO" | "FALHOU"; mensagem_extracao?: string }) =>
    request<{ importacao: ImportRecord }>("/" + enc(id), json("PATCH", body)),
  confirm: (id: string, body: ConfirmInput) =>
    request<{ importacao: ImportRecord; questoes?: string[]; ja_concluida?: boolean }>("/" + enc(id) + "/confirmar", json("POST", body)),
  cancel: (id: string) => request<{ importacao: ImportRecord }>("/" + enc(id) + "/cancelar", json("POST", {})),
  original: async (id: string) => {
    const response = await fetch("/api/avaliacoes/importacoes/" + enc(id) + "/original", { credentials: "same-origin", cache: "no-store" });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new AssessmentApiError(data?.error ?? "Não foi possível abrir o original.", response.status);
    }
    return response.blob();
  },
  googleStartUrl: (link: string) => "/api/avaliacoes/importacoes/google/iniciar?link=" + enc(link),
};

// Abre o original sem que o navegador o interprete como página do sistema: PDF em nova aba, DOCX baixado.
export async function openOriginal(rec: Pick<ImportRecord, "id" | "nome" | "origem">) {
  const blob = await ImportService.original(rec.id);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  if (rec.origem === "PDF") a.target = "_blank";
  else a.download = rec.nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const ORIGIN_LABEL: Record<ImportOrigin, string> = { PDF: "PDF", DOCX: "DOCX", GOOGLE_DOCS: "Google Docs", TEXTO: "Texto colado" };
export const STATUS_LABEL: Record<ImportStatus, string> = { RASCUNHO: "Em andamento", CONCLUIDA: "Concluída", CANCELADA: "Cancelada" };
export const GOOGLE_ERRORS: Record<string, string> = {
  google_indisponivel: "A importação do Google Docs ainda não está configurada neste ambiente. Use PDF, DOCX ou cole o texto.",
  google_link_invalido: "O link não é de um documento do Google Docs. Copie o endereço do documento aberto (docs.google.com/document/...).",
  google_negado: "A autorização foi recusada. Nenhum documento foi lido.",
  google_sem_acesso: "A conta escolhida não tem acesso a este documento. Entre com a conta que pode abri-lo ou peça acesso ao dono. O documento não foi alterado.",
  google_nao_encontrado: "Documento não encontrado. Confira o link.",
  google_api_desativada: "A leitura de documentos do Google ainda não foi ativada neste ambiente. Use PDF, DOCX ou cole o texto.",
  google_estado_invalido: "A autorização expirou ou veio de outra janela. Tente novamente.",
  google_grande: "O documento é grande demais para importar de uma vez.",
  google_falhou: "Não foi possível concluir a leitura do Google Docs. Tente novamente.",
};
