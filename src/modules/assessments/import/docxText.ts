// Extração de texto de DOCX (Missão 03). Lê só o XML do documento: nunca executa macros, campos ou scripts.
// Limites de descompressão evitam "zip bombs". Módulo puro, testado em node.
import { unzipSync } from "fflate";

export const DOCX_LIMITS = {
  maxEntries: 2000,
  maxXmlBytes: 15 * 1024 * 1024,
  maxTotalBytes: 40 * 1024 * 1024,
  maxRatio: 120,
};

export class ImportFileError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

const WANTED = new Set(["word/document.xml", "word/numbering.xml", "[Content_Types].xml"]);
const MACRO = /(^|\/)vbaProject\.bin$|(^|\/)vbaData\.xml$|\.bin$/i;

export function unzipDocx(data: Uint8Array): Record<string, string> {
  if (data.length < 4 || data[0] !== 0x50 || data[1] !== 0x4b || data[2] !== 0x03 || data[3] !== 0x04) {
    throw new ImportFileError("arquivo_invalido", "O arquivo não é um DOCX válido.");
  }
  let entries = 0, total = 0, macro = false;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data, {
      filter(file) {
        entries++;
        if (entries > DOCX_LIMITS.maxEntries) throw new ImportFileError("arquivo_complexo", "O DOCX tem arquivos internos demais.");
        if (MACRO.test(file.name)) macro = true;
        if (!WANTED.has(file.name)) return false;
        total += file.originalSize;
        if (file.originalSize > DOCX_LIMITS.maxXmlBytes || total > DOCX_LIMITS.maxTotalBytes || (file.size > 0 && file.originalSize / file.size > DOCX_LIMITS.maxRatio)) {
          throw new ImportFileError("arquivo_complexo", "O DOCX descompactado excede o limite de processamento.");
        }
        return file.compression === 0 || file.compression === 8;
      },
    });
  } catch (e) {
    if (e instanceof ImportFileError) throw e;
    throw new ImportFileError("arquivo_invalido", "Não foi possível abrir o DOCX. O arquivo pode estar corrompido.");
  }
  if (macro) throw new ImportFileError("macro", "O documento contém macros. Salve uma cópia como .docx comum (sem macros) e tente novamente.");
  if (!files["word/document.xml"]) throw new ImportFileError("arquivo_invalido", "O arquivo não contém um documento do Word.");
  const dec = new TextDecoder("utf-8");
  const out: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(files)) out[name] = dec.decode(bytes);
  if (out["[Content_Types].xml"] && /macroEnabled/i.test(out["[Content_Types].xml"])) {
    throw new ImportFileError("macro", "O documento contém macros. Salve uma cópia como .docx comum (sem macros) e tente novamente.");
  }
  return out;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[e] ?? m;
  });
}

const attr = (tag: string, name: string) => tag.match(new RegExp("\\b" + name + '="([^"]*)"'))?.[1] ?? null;

type Level = { fmt: string; text: string; start: number };
type Numbering = Map<string, Map<number, Level>>;

export function parseNumbering(xml: string | undefined): Numbering {
  const result: Numbering = new Map();
  if (!xml) return result;
  const abstracts = new Map<string, Map<number, Level>>();
  for (const m of xml.matchAll(/<w:abstractNum\b([^>]*)>([\s\S]*?)<\/w:abstractNum>/g)) {
    const id = attr(m[1], "w:abstractNumId");
    if (!id) continue;
    const levels = new Map<number, Level>();
    for (const l of m[2].matchAll(/<w:lvl\b([^>]*)>([\s\S]*?)<\/w:lvl>/g)) {
      const ilvl = Number(attr(l[1], "w:ilvl") ?? 0);
      const fmt = l[2].match(/<w:numFmt\b[^>]*w:val="([^"]*)"/)?.[1] ?? "decimal";
      const text = decodeXml(l[2].match(/<w:lvlText\b[^>]*w:val="([^"]*)"/)?.[1] ?? "%1.");
      const start = Number(l[2].match(/<w:start\b[^>]*w:val="(\d+)"/)?.[1] ?? 1);
      levels.set(ilvl, { fmt, text, start });
    }
    abstracts.set(id, levels);
  }
  for (const m of xml.matchAll(/<w:num\b([^>]*)>([\s\S]*?)<\/w:num>/g)) {
    const numId = attr(m[1], "w:numId");
    const abs = m[2].match(/<w:abstractNumId\b[^>]*w:val="([^"]*)"/)?.[1];
    if (numId && abs && abstracts.has(abs)) result.set(numId, abstracts.get(abs)!);
  }
  return result;
}

const roman = (n: number) => {
  const map: Array<[number, string]> = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
  let out = "";
  for (const [v, s] of map) while (n >= v) { out += s; n -= v; }
  return out;
};
function formatNumber(n: number, fmt: string): string | null {
  switch (fmt) {
    case "decimal": case "decimalZero": return fmt === "decimalZero" && n < 10 ? "0" + n : String(n);
    case "lowerLetter": return String.fromCharCode(96 + ((n - 1) % 26) + 1);
    case "upperLetter": return String.fromCharCode(64 + ((n - 1) % 26) + 1);
    case "lowerRoman": return roman(n);
    case "upperRoman": return roman(n).toUpperCase();
    default: return null;
  }
}

// Converte word/document.xml em linhas de texto, preservando parágrafos, quebras e numeração automática.
export function docxXmlToText(documentXml: string, numberingXml?: string): string {
  const numbering = parseNumbering(numberingXml);
  const counters = new Map<string, number[]>();
  const body = documentXml.match(/<w:body\b[^>]*>([\s\S]*)<\/w:body>/)?.[1] ?? documentXml;
  const lines: string[] = [];
  for (const p of body.matchAll(/<w:p\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:p>)/g)) {
    const inner = p[1] ?? "";
    let text = "";
    // Só texto visível: ignora texto excluído (w:delText) e códigos de campo (w:instrText).
    for (const t of inner.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>|<w:noBreakHyphen\b[^>]*\/>/g)) {
      if (t[1] !== undefined) text += decodeXml(t[1]);
      else if (t[2] === "tab") text += " ";
      else if (t[2] === "br" || t[2] === "cr") text += "\n";
      else text += "-";
    }
    const numPr = inner.match(/<w:numPr>([\s\S]*?)<\/w:numPr>/)?.[1];
    if (numPr && text.trim()) {
      const numId = numPr.match(/<w:numId\b[^>]*w:val="([^"]*)"/)?.[1];
      const ilvl = Number(numPr.match(/<w:ilvl\b[^>]*w:val="(\d+)"/)?.[1] ?? 0);
      const levels = numId ? numbering.get(numId) : undefined;
      const level = levels?.get(ilvl);
      if (numId && numId !== "0" && level) {
        const c = counters.get(numId) ?? [];
        for (let i = 0; i <= ilvl; i++) if (c[i] === undefined) c[i] = (levels!.get(i)?.start ?? 1) - 1;
        c[ilvl]++;
        c.length = ilvl + 1;
        counters.set(numId, c);
        const label = level.text.replace(/%(\d)/g, (_, d: string) => {
          const idx = Number(d) - 1;
          return formatNumber(c[idx] ?? 1, levels!.get(idx)?.fmt ?? "decimal") ?? "";
        });
        if (formatNumber(1, level.fmt) !== null && label.trim()) text = label.trim() + " " + text.trim();
      }
    }
    lines.push(text.trimEnd());
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function extractDocxText(data: Uint8Array): string {
  const files = unzipDocx(data);
  return docxXmlToText(files["word/document.xml"], files["word/numbering.xml"]);
}
