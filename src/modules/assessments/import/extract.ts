// Extração no navegador (Missão 03): PDF com pdf.js (carregado sob demanda) e DOCX com fflate.
// O conteúdo dos documentos é tratado apenas como texto; nada é executado.
import { extractDocxText, ImportFileError } from "./docxText";
import { extractPdfText, type PdfjsLike } from "./pdfText";

export type Extraction = { texto: string; escaneado: boolean; paginas?: number; paginas_sem_texto?: number };

let pdfjsPromise: Promise<PdfjsLike> | null = null;
function loadPdfjs(): Promise<PdfjsLike> {
  pdfjsPromise ??= Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
  ]).then(([lib, worker]) => {
    lib.GlobalWorkerOptions.workerSrc = worker.default;
    return lib as unknown as PdfjsLike;
  });
  return pdfjsPromise;
}

export const fileKind = (name: string): "PDF" | "DOCX" | null => {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  return ext === "pdf" ? "PDF" : ext === "docx" ? "DOCX" : null;
};

export const MIME = {
  PDF: "application/pdf",
  DOCX: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
} as const;

export async function extractFile(file: File, onProgress?: (page: number, total: number) => void): Promise<Extraction> {
  const kind = fileKind(file.name);
  const data = new Uint8Array(await file.arrayBuffer());
  if (kind === "DOCX") {
    const texto = extractDocxText(data);
    return { texto, escaneado: false };
  }
  if (kind === "PDF") {
    const pdfjs = await loadPdfjs();
    return extractPdfText(data, pdfjs, onProgress);
  }
  throw new ImportFileError("formato_invalido", "Formato não aceito. Envie um arquivo PDF ou DOCX.");
}

export const formatBytes = (n: number) =>
  n < 1024 ? n + " B" : n < 1024 * 1024 ? (n / 1024).toFixed(0) + " KB" : (n / 1024 / 1024).toFixed(1).replace(".", ",") + " MB";
