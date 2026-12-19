// Validação estrutural de PDF (Missão 03.1). Nada do documento é executado: o arquivo é lido como dados.
// Diferencia metadados legítimos (Content Credentials / C2PA) de conteúdo potencialmente perigoso:
//   bloqueia JavaScript, ações automáticas perigosas, formulários XFA, mídia interativa e anexos
//   que não sejam um manifesto C2PA estruturalmente válido.
import {unzlibSync, Unzlib} from "fflate";

const LIMITS = {objects: 200000, objStreams: 5000, inflatedTotal: 60 * 1024 * 1024, chunk: 1024};
const EXECUTABLE = /\.(?:exe|com|bat|cmd|msi|msp|scr|pif|cpl|dll|sys|ps1|psm1|vbs|vbe|js|jse|jar|wsf|wsh|hta|lnk|sh|bash|app|dmg|pkg|deb|rpm|apk|iso|reg|scf|docm|xlsm|pptm|dotm|xlam)$/i;
const DANGEROUS_ACTIONS = ["JavaScript", "Launch", "SubmitForm", "ImportData", "GoToE", "RichMediaExecute"];

export class PdfInspectionError extends Error {
 constructor(code, message, detail = null) { super(message); this.code = code; this.detail = detail; }
}
const reject = (code, message, detail) => { throw new PdfInspectionError(code, message, detail); };

// Bytes -> string 1:1 (latin1), em blocos para não estourar a pilha.
function latin1(bytes) {
 let out = "";
 for (let i = 0; i < bytes.length; i += 32768) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
 return out;
}
const toBytes = str => { const b = new Uint8Array(str.length); for (let i = 0; i < str.length; i++) b[i] = str.charCodeAt(i) & 0xff; return b; };

// Nomes PDF podem esconder letras com #xx (ex.: /J#61vaScript). Normaliza antes de qualquer verificação.
export const normalizeNames = s => s.replace(/\/[^\s/[\]<>(){}%]+/g, n => n.replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));

function inflateBounded(data, budget) {
 const chunks = [];
 let total = 0;
 const stream = new Unzlib(chunk => {
  total += chunk.length;
  if (total > budget.left) reject("pdf_estrutura_excessiva", "O PDF tem conteúdo compactado grande demais para ser verificado com segurança.");
  chunks.push(chunk);
 });
 try {
  for (let i = 0; i < data.length; i += LIMITS.chunk) stream.push(data.subarray(i, i + LIMITS.chunk), i + LIMITS.chunk >= data.length);
 } catch (e) {
  if (e instanceof PdfInspectionError) throw e;
  return null;
 }
 budget.left -= total;
 const out = new Uint8Array(total);
 let pos = 0;
 for (const c of chunks) { out.set(c, pos); pos += c.length; }
 return out;
}

const filtersOf = dict => {
 const m = dict.match(/\/Filter\s*(\[[^\]]*\]|\/[A-Za-z0-9]+)/);
 return m ? [...m[1].matchAll(/\/([A-Za-z0-9]+)/g)].map(x => x[1]) : [];
};

// Decodifica um stream (somente FlateDecode ou sem filtro). `null` quando não é possível verificar.
function decodeStream(raw, dict, budget, onlyHeader = false) {
 const filters = filtersOf(dict);
 if (!filters.length) return raw;
 if (filters.length !== 1 || !/^(FlateDecode|Fl)$/.test(filters[0]) || /\/DecodeParms/.test(dict) && /\/Predictor\s*(?:1[0-5]|[2-9])/.test(dict)) return null;
 if (onlyHeader) {
  try { return unzlibSync(raw, {out: new Uint8Array(256)}); } catch { return null; }
 }
 return inflateBounded(raw, budget);
}

// Lê os objetos indiretos (inclusive os guardados dentro de object streams compactados).
export function parsePdfObjects(bytes) {
 const text = latin1(bytes);
 const objects = new Map();
 const streams = [];
 const header = /(\d+)\s+(\d+)\s+obj\b/g;
 let m;
 while ((m = header.exec(text))) {
  if (objects.size > LIMITS.objects) reject("pdf_estrutura_excessiva", "O PDF tem objetos demais para ser verificado com segurança.");
  const start = m.index + m[0].length;
  const end = text.indexOf("endobj", start);
  const streamAt = text.indexOf("stream", start);
  const num = Number(m[1]);
  if (streamAt !== -1 && (end === -1 || streamAt < end) && text.slice(streamAt - 3, streamAt) !== "end") {
   let dataStart = streamAt + 6;
   if (text[dataStart] === "\r") dataStart++;
   if (text[dataStart] === "\n") dataStart++;
   const dataEnd = text.indexOf("endstream", dataStart);
   if (dataEnd === -1) { objects.set(num, {num, dict: normalizeNames(text.slice(start, streamAt))}); break; }
   let realEnd = dataEnd;
   if (text[realEnd - 1] === "\n") realEnd--;
   if (text[realEnd - 1] === "\r") realEnd--;
   const obj = {num, dict: normalizeNames(text.slice(start, streamAt)), data: bytes.subarray(dataStart, Math.max(dataStart, realEnd))};
   objects.set(num, obj);
   streams.push(obj);
   header.lastIndex = dataEnd + 9;
  } else {
   objects.set(num, {num, dict: normalizeNames(text.slice(start, end === -1 ? text.length : end))});
   if (end === -1) break;
   header.lastIndex = end + 6;
  }
 }
 const encrypted = /\/Encrypt\b/.test(normalizeNames(text.slice(-4096))) || [...objects.values()].some(o => /\/Type\s*\/XRef\b/.test(o.dict) && /\/Encrypt\b/.test(o.dict)) || /trailer[\s\S]{0,2000}?\/Encrypt\b/.test(text);
 const budget = {left: LIMITS.inflatedTotal};
 const objStreams = streams.filter(s => /\/Type\s*\/ObjStm\b/.test(s.dict));
 if (objStreams.length > LIMITS.objStreams) reject("pdf_estrutura_excessiva", "O PDF tem estruturas compactadas demais para ser verificado.");
 for (const s of objStreams) {
  const decoded = encrypted ? null : decodeStream(s.data, s.dict, budget);
  if (!decoded) {
   reject(encrypted ? "pdf_protegido" : "pdf_estrutura_ilegivel",
    encrypted
     ? "O PDF está protegido (criptografado), e por isso o conteúdo não pode ser verificado. Abra o arquivo e salve uma cópia sem proteção, ou use “Imprimir > Salvar como PDF”."
     : "Não foi possível verificar uma parte compactada do PDF. Salve o arquivo novamente como PDF (por exemplo, “Imprimir > Salvar como PDF”) e tente outra vez.");
  }
  const body = latin1(decoded);
  const n = Number(s.dict.match(/\/N\s+(\d+)/)?.[1] ?? 0), first = Number(s.dict.match(/\/First\s+(\d+)/)?.[1] ?? 0);
  const nums = body.slice(0, first).trim().split(/\s+/).map(Number);
  for (let i = 0; i < n && i * 2 + 1 < nums.length; i++) {
   const from = first + nums[i * 2 + 1], to = i + 1 < n ? first + nums[i * 2 + 3] : body.length;
   if (!objects.has(nums[i * 2]) || objects.get(nums[i * 2]).fromObjStm) objects.set(nums[i * 2], {num: nums[i * 2], dict: normalizeNames(body.slice(from, to)), fromObjStm: true});
  }
 }
 return {text, objects, encrypted, budget};
}

// Extrai o valor bruto de uma chave: referência "N G R", dicionário << >> ou array [ ].
function valueOf(dict, key) {
 const re = new RegExp("/" + key + "(?![A-Za-z0-9])\\s*");
 const m = re.exec(dict);
 if (!m) return null;
 let i = m.index + m[0].length;
 const ref = dict.slice(i).match(/^(\d+)\s+\d+\s+R/);
 if (ref) return {ref: Number(ref[1]), raw: ref[0]};
 const open = dict.slice(i, i + 2) === "<<" ? ["<<", ">>"] : dict[i] === "[" ? ["[", "]"] : null;
 if (!open) return {raw: dict.slice(i).match(/^[^/\s>\]]*(?:\/[A-Za-z0-9.#_-]+)?/)?.[0] ?? ""};
 let depth = 0, j = i;
 while (j < dict.length) {
  if (dict.startsWith(open[0], j)) { depth++; j += open[0].length; continue; }
  if (dict.startsWith(open[1], j)) { depth--; j += open[1].length; if (!depth) break; continue; }
  j++;
 }
 return {raw: dict.slice(i, j)};
}
const refsIn = raw => [...raw.matchAll(/(\d+)\s+\d+\s+R/g)].map(x => Number(x[1]));

function pdfString(dict, key) {
 const m = new RegExp("/" + key + "\\s*(\\((?:\\\\.|[^\\\\)])*\\)|<[0-9A-Fa-f\\s]*>)").exec(dict);
 if (!m) return null;
 let s = m[1];
 if (s.startsWith("<")) {
  const hex = s.slice(1, -1).replace(/\s/g, "");
  s = "";
  for (let i = 0; i + 1 < hex.length; i += 2) s += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
 } else s = s.slice(1, -1).replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, c) => ({n: "\n", r: "\r", t: "\t", b: "\b", f: "\f"}[c] ?? (/[0-7]/.test(c) ? String.fromCharCode(parseInt(c, 8)) : c)));
 if (s.charCodeAt(0) === 0xfe && s.charCodeAt(1) === 0xff) { let u = ""; for (let i = 2; i + 1 < s.length; i += 2) u += String.fromCharCode((s.charCodeAt(i) << 8) | s.charCodeAt(i + 1)); s = u; }
 return s.replace(/[\u0000-\u001f]/g, "").slice(0, 200);
}

// Manifesto C2PA: caixa JUMBF ("jumb") cuja descrição ("jumd") traz o rótulo "c2pa".
export function isC2paManifest(bytes) {
 if (!bytes || bytes.length < 24) return false;
 const head = latin1(bytes.subarray(0, Math.min(bytes.length, 256)));
 if (head.slice(4, 8) !== "jumb") return false;
 const size = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
 if (size !== 1 && (size < 16 || size > 0x7fffffff)) return false;
 const jumd = head.indexOf("jumd");
 return jumd > 0 && jumd < 32 && /c2pa/.test(head.slice(jumd, jumd + 64));
}

// Ações disparadas sem clique: /OpenAction do documento e /AA (ações adicionais) de páginas, campos e anotações.
function automaticActions(objects) {
 const out = [];
 const seen = new Set();
 const follow = (raw, depth) => {
  out.push(raw);
  if (depth > 4) return;
  for (const r of refsIn(raw)) {
   if (seen.has(r)) continue;
   seen.add(r);
   const o = objects.get(r);
   if (o) follow(o.dict, depth + 1);
  }
 };
 for (const o of objects.values()) {
  for (const key of ["OpenAction", "AA"]) {
   const v = valueOf(o.dict, key);
   if (v) follow(v.raw, 0);
  }
 }
 return out.join("\n");
}

export function inspectPdfStructure(bytes) {
 const head = latin1(bytes.subarray(0, Math.min(1024, bytes.length)));
 if (!head.startsWith("%PDF-")) reject("pdf_invalido", "O conteúdo do arquivo não é um PDF válido.");
 if (!/%%EOF\s*$/.test(latin1(bytes.subarray(Math.max(0, bytes.length - 2048))))) reject("pdf_invalido", "O PDF está incompleto ou corrompido. Baixe ou exporte o arquivo novamente.");
 const {text, objects, budget} = parsePdfObjects(bytes);
 const dicts = [...objects.values()].map(o => o.dict).join("\n");

 // 1) JavaScript em qualquer lugar da estrutura (inclusive escondido com #xx ou dentro de object streams).
 if (/\/S\s*\/JavaScript\b|\/JS(?![A-Za-z0-9])|\/JavaScript\b/.test(dicts) || /\/JavaScript\b/.test(normalizeNames(text)))
  reject("pdf_javascript", "O PDF contém JavaScript, que pode executar comandos ao ser aberto. Por segurança ele não é aceito. Gere uma nova cópia com “Imprimir > Salvar como PDF” e envie de novo.");
 // 2) Ações perigosas (executar programas, enviar dados, abrir anexos) e conteúdo interativo.
 for (const a of DANGEROUS_ACTIONS) {
  if (new RegExp("/S\\s*/" + a + "\\b").test(dicts) || (a === "Launch" && /\/Launch\b/.test(normalizeNames(text))))
   reject("pdf_acao_perigosa", "O PDF contém uma ação que pode " + (a === "Launch" ? "abrir programas no computador" : a === "SubmitForm" || a === "ImportData" ? "enviar ou importar dados automaticamente" : a === "GoToE" ? "abrir um anexo embutido" : "executar conteúdo interativo") + ". Por segurança ele não é aceito. Gere uma nova cópia com “Imprimir > Salvar como PDF”.", a);
 }
 if (/\/RichMedia\b|\/XFA\b/.test(dicts))
  reject("pdf_conteudo_interativo", "O PDF contém formulário dinâmico (XFA) ou mídia interativa, que não são aceitos. Gere uma nova cópia com “Imprimir > Salvar como PDF”.");
 // 3) Ações automáticas ao abrir a página ou o documento que saem do arquivo (links externos ou outros arquivos).
 const auto = automaticActions(objects);
 if (/\/S\s*\/(?:URI|GoToR|Rendition|Sound|Movie)\b/.test(auto))
  reject("pdf_acao_automatica", "O PDF tenta abrir um endereço ou outro arquivo automaticamente ao ser aberto. Por segurança ele não é aceito. Gere uma nova cópia com “Imprimir > Salvar como PDF”.");

 // 4) Anexos: somente manifestos Content Credentials (C2PA) estruturalmente válidos são aceitos.
 const metadata = [];
 const approved = new Set();
 for (const o of objects.values()) {
  const ef = valueOf(o.dict, "EF");
  if (!ef) continue;
  const name = pdfString(o.dict, "UF") ?? pdfString(o.dict, "F") ?? "sem nome";
  const targets = refsIn(ef.raw);
  if (!targets.length) reject("pdf_anexo_nao_permitido", "O PDF contém um anexo embutido (“" + name + "”). Anexos não são aceitos. Remova o anexo ou gere uma nova cópia com “Imprimir > Salvar como PDF”.", name);
  if (EXECUTABLE.test(name.trim())) reject("pdf_anexo_executavel", "O PDF contém um anexo executável ou com macros (“" + name + "”). Por segurança ele não é aceito. Remova o anexo e envie de novo.", name);
  const relationship = o.dict.match(/\/AFRelationship\s*\/([A-Za-z0-9_]+)/)?.[1] ?? null;
  for (const t of targets) {
   const target = objects.get(t);
   const subtype = target?.dict.match(/\/Subtype\s*(\/[^\s/<>[\]]+(?:\/[^\s/<>[\]]+)?)/)?.[1] ?? "";
   const claimsC2pa = relationship === "C2PA_Manifest" || /^\/application\/c2pa$/i.test(subtype) || /\.c2pa$/i.test(name);
   if (!claimsC2pa) reject("pdf_anexo_nao_permitido", "O PDF contém um anexo embutido (“" + name + "”). Anexos não são aceitos; apenas metadados Content Credentials. Remova o anexo ou gere uma nova cópia com “Imprimir > Salvar como PDF”.", name);
   const content = target?.data ? decodeStream(target.data, target.dict, budget, true) : null;
   if (!content || !isC2paManifest(content))
    reject("pdf_c2pa_invalido", "O PDF declara Content Credentials (“" + name + "”), mas o conteúdo não é um manifesto C2PA válido. Por segurança ele não é aceito. Gere uma nova cópia do PDF e envie de novo.", name);
   approved.add(t);
  }
  metadata.push({tipo: "C2PA", nome: name});
 }
 for (const o of objects.values()) {
  if (/\/Type\s*\/EmbeddedFile\b/.test(o.dict) && !approved.has(o.num))
   reject("pdf_anexo_nao_permitido", "O PDF contém um arquivo embutido que não é um metadado reconhecido. Remova o anexo ou gere uma nova cópia com “Imprimir > Salvar como PDF”.");
 }
 return {metadados: metadata};
}

// Versão para a API: devolve a mensagem de recusa (ou null) e os metadados aceitos.
export function inspectPdfSafe(bytes) {
 try { return {ok: true, ...inspectPdfStructure(bytes)}; }
 catch (e) {
  if (e instanceof PdfInspectionError) return {ok: false, code: e.code, message: e.message, detail: e.detail};
  return {ok: false, code: "pdf_estrutura_ilegivel", message: "Não foi possível verificar a estrutura do PDF. Salve o arquivo novamente como PDF e tente outra vez."};
 }
}

export {toBytes as _toBytes};
