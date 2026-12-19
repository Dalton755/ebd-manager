// Extração de texto de PDF (Missão 03) com pdf.js, sem execução de scripts do documento.
// PDF escaneado (sem camada de texto) é detectado e explicado; não há OCR.

export type PdfTextItem = { str: string; transform?: number[]; hasEOL?: boolean; width?: number; height?: number };
export type PdfExtraction = { texto: string; paginas: number; paginas_sem_texto: number; escaneado: boolean };

type PdfPage = { getTextContent(): Promise<{ items: unknown[] }>; cleanup?: () => void };
type PdfDoc = { numPages: number; getPage(n: number): Promise<PdfPage>; destroy?: () => Promise<void> | void };
export type PdfjsLike = { getDocument(src: Record<string, unknown>): { promise: Promise<PdfDoc>; destroy?: () => unknown } };

export const PDF_LIMITS = { maxPages: 80, maxChars: 400_000 };

// Agrupa os trechos por linha (posição vertical) e ordena da esquerda para a direita.
export function pdfItemsToText(items: PdfTextItem[]): string {
  type Line = { y: number; parts: Array<{ x: number; str: string; w: number }> };
  const lines: Line[] = [];
  for (const it of items) {
    if (typeof it.str !== "string") continue;
    const x = it.transform?.[4] ?? 0, y = it.transform?.[5] ?? 0;
    const h = Math.max(2, Math.abs(it.height ?? it.transform?.[3] ?? 10));
    let line = lines.find(l => Math.abs(l.y - y) <= h * 0.45);
    if (!line) { line = { y, parts: [] }; lines.push(line); }
    if (it.str) line.parts.push({ x, str: it.str, w: it.width ?? 0 });
  }
  lines.sort((a, b) => b.y - a.y);
  const out: string[] = [];
  let prevY: number | null = null;
  for (const l of lines) {
    l.parts.sort((a, b) => a.x - b.x);
    let text = "", end: number | null = null;
    for (const p of l.parts) {
      if (end !== null && p.x - end > 1.5 && !text.endsWith(" ") && !p.str.startsWith(" ")) text += " ";
      text += p.str; end = p.x + p.w;
    }
    // Espaço vertical grande separa parágrafos.
    if (prevY !== null && prevY - l.y > 24 && out.length && out[out.length - 1] !== "") out.push("");
    out.push(text.replace(/\s+/g, " ").trim());
    prevY = l.y;
  }
  return out.join("\n");
}

export async function extractPdfText(data: Uint8Array, pdfjs: PdfjsLike, onProgress?: (page: number, total: number) => void): Promise<PdfExtraction> {
  if (data.length < 5 || String.fromCharCode(...data.subarray(0, 5)) !== "%PDF-") throw Object.assign(new Error("O arquivo não é um PDF válido."), { code: "arquivo_invalido" });
  const task = pdfjs.getDocument({ data, isEvalSupported: false, enableXfa: false, disableFontFace: true, useSystemFonts: false, stopAtErrors: false, verbosity: 0 });
  let doc: PdfDoc;
  try { doc = await task.promise; }
  catch (e) {
    const name = (e as { name?: string })?.name;
    if (name === "PasswordException") throw Object.assign(new Error("O PDF é protegido por senha. Remova a senha e tente novamente."), { code: "pdf_senha" });
    throw Object.assign(new Error("Não foi possível ler o PDF. O arquivo pode estar corrompido."), { code: "arquivo_invalido" });
  }
  try {
    const total = Math.min(doc.numPages, PDF_LIMITS.maxPages);
    const pages: string[] = [];
    let empty = 0, chars = 0;
    for (let n = 1; n <= total; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const text = pdfItemsToText(content.items as PdfTextItem[]);
      page.cleanup?.();
      if (text.replace(/\s/g, "").length < 15) empty++;
      pages.push(text);
      chars += text.length;
      onProgress?.(n, total);
      if (chars > PDF_LIMITS.maxChars) break;
    }
    const texto = pages.join("\n\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, PDF_LIMITS.maxChars);
    const escaneado = texto.replace(/\s/g, "").length < 40 || empty / Math.max(1, pages.length) >= 0.6;
    return { texto, paginas: doc.numPages, paginas_sem_texto: empty, escaneado };
  } finally {
    await doc.destroy?.();
  }
}
