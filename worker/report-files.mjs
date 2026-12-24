// Missão 07: geração de PDF e XLSX no próprio Worker, sem dependências nem serviços externos.
// Um relatório é {titulo, igreja, gerado_em, filtros: [[rótulo, valor]], indicadores: [[rótulo, valor]], tabelas: [{titulo, colunas, linhas}]}.
// As células já chegam com os mesmos valores (arredondados) exibidos na interface.

const enc = new TextEncoder();

// ---------- ZIP (método "stored") ----------
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(bytes) { let c = 0xffffffff; for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

function zip(files) {
 const parts = [], central = [];
 let offset = 0;
 for (const [name, content] of files) {
  const data = typeof content === "string" ? enc.encode(content) : content;
  const nameBytes = enc.encode(name), crc = crc32(data);
  const local = new DataView(new ArrayBuffer(30));
  local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); local.setUint16(8, 0, true);
  local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true); local.setUint16(26, nameBytes.length, true);
  parts.push(new Uint8Array(local.buffer), nameBytes, data);
  const cen = new DataView(new ArrayBuffer(46));
  cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
  cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true); cen.setUint16(28, nameBytes.length, true); cen.setUint32(42, offset, true);
  central.push(new Uint8Array(cen.buffer), nameBytes);
  offset += 30 + nameBytes.length + data.length;
 }
 const size = central.reduce((s, p) => s + p.length, 0);
 const end = new DataView(new ArrayBuffer(22));
 end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, offset, true);
 const all = [...parts, ...central, new Uint8Array(end.buffer)];
 const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
 let pos = 0; for (const p of all) { out.set(p, pos); pos += p.length; }
 return out;
}

// ---------- XLSX ----------
const xml = s => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const colName = i => { let s = ""; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

function sheetXml(rows) {
 const body = rows.map((row, r) => "<row r=\"" + (r + 1) + "\">" + row.map((cell, c) => {
  const ref = colName(c) + (r + 1);
  const style = cell && typeof cell === "object" && cell.negrito ? " s=\"1\"" : "";
  const value = cell && typeof cell === "object" ? cell.v : cell;
  if (value === null || value === undefined || value === "") return "<c r=\"" + ref + "\"" + style + "/>";
  if (typeof value === "number" && Number.isFinite(value)) return "<c r=\"" + ref + "\"" + style + "><v>" + value + "</v></c>";
  return "<c r=\"" + ref + "\" t=\"inlineStr\"" + style + "><is><t xml:space=\"preserve\">" + xml(value) + "</t></is></c>";
 }).join("") + "</row>").join("");
 return "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><sheetData>" + body + "</sheetData></worksheet>";
}

const sheetName = (s, used) => { let base = String(s).replace(/[\\/?*[\]:]/g, " ").slice(0, 28) || "Planilha"; let n = base, i = 2; while (used.has(n)) n = base.slice(0, 26) + " " + i++; used.add(n); return n; };

export function buildXlsx(report) {
 const summary = [[{v: report.titulo, negrito: true}], ["Igreja", report.igreja], ["Gerado em", report.gerado_em_texto ?? report.gerado_em], [],
  [{v: "Filtros aplicados", negrito: true}], ...(report.filtros.length ? report.filtros : [["Nenhum", ""]]), [],
  [{v: "Indicadores", negrito: true}], ...report.indicadores];
 const sheets = [["Resumo", summary], ...report.tabelas.map(t => [t.titulo, [t.colunas.map(c => ({v: c, negrito: true})), ...t.linhas]])];
 const used = new Set();
 const named = sheets.map(([n, rows]) => [sheetName(n, used), rows]);
 const files = [
  ["[Content_Types].xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/><Override PartName=\"/xl/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml\"/>" + named.map((_, i) => "<Override PartName=\"/xl/worksheets/sheet" + (i + 1) + ".xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>").join("") + "</Types>"],
  ["_rels/.rels", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>"],
  ["xl/workbook.xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets>" + named.map(([n], i) => "<sheet name=\"" + xml(n) + "\" sheetId=\"" + (i + 1) + "\" r:id=\"rId" + (i + 1) + "\"/>").join("") + "</sheets></workbook>"],
  ["xl/_rels/workbook.xml.rels", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">" + named.map((_, i) => "<Relationship Id=\"rId" + (i + 1) + "\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet" + (i + 1) + ".xml\"/>").join("") + "<Relationship Id=\"rId" + (named.length + 1) + "\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/></Relationships>"],
  ["xl/styles.xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><styleSheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><fonts count=\"2\"><font><sz val=\"11\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"11\"/><name val=\"Calibri\"/></font></fonts><fills count=\"2\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill></fills><borders count=\"1\"><border/></borders><cellStyleXfs count=\"1\"><xf/></cellStyleXfs><cellXfs count=\"2\"><xf fontId=\"0\"/><xf fontId=\"1\" applyFont=\"1\"/></cellXfs></styleSheet>"],
  ...named.map(([, rows], i) => ["xl/worksheets/sheet" + (i + 1) + ".xml", sheetXml(rows)])
 ];
 return zip(files);
}

// ---------- PDF ----------
// Helvetica (fonte padrão do PDF) com WinAnsiEncoding: acentos do português sem embutir fontes.
const CP1252 = {0x20ac: 0x80, 0x201a: 0x82, 0x192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x2c6: 0x88, 0x2030: 0x89, 0x160: 0x8a, 0x2039: 0x8b, 0x152: 0x8c, 0x17d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x2dc: 0x98, 0x2122: 0x99, 0x161: 0x9a, 0x203a: 0x9b, 0x153: 0x9c, 0x17e: 0x9e, 0x178: 0x9f};
function pdfString(text) {
 let out = "(";
 for (const ch of String(text ?? "").normalize("NFC")) {
  const cp = ch.codePointAt(0);
  let b = cp < 0x80 ? cp : cp >= 0xa0 && cp <= 0xff ? cp : CP1252[cp] ?? 0x3f;
  if (b < 0x20) b = 0x20;
  if (b === 0x28 || b === 0x29 || b === 0x5c) out += "\\" + String.fromCharCode(b);
  else if (b < 0x80) out += String.fromCharCode(b);
  else out += "\\" + b.toString(8).padStart(3, "0");
 }
 return out + ")";
}
const W = 595, H = 842, M = 40;
const width = (s, size) => String(s ?? "").length * size * 0.5; // aproximação suficiente para truncar colunas
function fit(s, max, size) { s = String(s ?? ""); if (width(s, size) <= max) return s; let t = s; while (t.length > 1 && width(t + "…", size) > max) t = t.slice(0, -1); return t + "…"; }
const cellText = c => { const v = c && typeof c === "object" ? c.v : c; return typeof v === "number" ? v.toLocaleString("pt-BR", {maximumFractionDigits: 2}) : v ?? ""; };

export function buildPdf(report) {
 const pages = [];
 let ops = [], y = H - M;
 const newPage = () => { if (ops.length) pages.push(ops); ops = []; y = H - M; };
 const text = (s, x, size = 10, bold = false, color = "0.1 0.12 0.16") => ops.push("BT /" + (bold ? "F2" : "F1") + " " + size + " Tf " + color + " rg " + x.toFixed(1) + " " + y.toFixed(1) + " Td " + pdfString(s) + " Tj ET");
 const need = h => { if (y - h < M + 20) newPage(); };
 const line = (x1, x2, gray = "0.85") => ops.push(gray + " G 0.5 w " + x1 + " " + (y + 3).toFixed(1) + " m " + x2 + " " + (y + 3).toFixed(1) + " l S");
 // Cabeçalho
 ops.push("0.15 0.39 0.92 rg " + M + " " + (H - M - 6) + " 4 22 re f");
 y -= 12; text(report.titulo, M + 12, 16, true); y -= 18;
 text((report.igreja ?? "") + " · Gerado em " + (report.gerado_em_texto ?? report.gerado_em), M + 12, 9, false, "0.4 0.45 0.5"); y -= 20;
 const pairs = (title, list) => {
  need(30); text(title, M, 11, true); y -= 14;
  for (const [k, v] of list.length ? list : [["Nenhum", ""]]) { need(14); text(fit(k, 230, 9), M, 9, false, "0.4 0.45 0.5"); text(fit(cellText(v), W - 2 * M - 240, 9), M + 240, 9, true); y -= 13; }
  y -= 8;
 };
 pairs("Filtros aplicados", report.filtros);
 pairs("Indicadores", report.indicadores);
 for (const t of report.tabelas) {
  need(44); text(t.titulo + " (" + t.linhas.length + ")", M, 11, true); y -= 16;
  const size = t.colunas.length > 7 ? 7 : 8;
  const lens = t.colunas.map((c, i) => Math.min(40, Math.max(String(c).length, ...t.linhas.slice(0, 200).map(r => String(cellText(r[i])).length), 3)));
  const total = lens.reduce((s, l) => s + l, 0);
  const cols = lens.map(l => (W - 2 * M) * l / total);
  const header = () => { let x = M; t.colunas.forEach((c, i) => { text(fit(c, cols[i] - 4, size), x, size, true); x += cols[i]; }); y -= 4; line(M, W - M, "0.6"); y -= size + 4; };
  header();
  if (!t.linhas.length) { text("Sem dados para os filtros aplicados.", M, size, false, "0.4 0.45 0.5"); y -= size + 6; }
  for (const row of t.linhas) {
   if (y - size < M + 20) { newPage(); header(); }
   let x = M; row.forEach((c, i) => { text(fit(cellText(c), cols[i] - 4, size), x, size); x += cols[i]; });
   y -= 2; line(M, W - M); y -= size + 3;
  }
  y -= 10;
 }
 if (report.notas?.length) { need(20); for (const n of report.notas) { need(12); text(fit(n, W - 2 * M, 7.5), M, 7.5, false, "0.4 0.45 0.5"); y -= 11; } }
 pages.push(ops);
 // Montagem dos objetos
 const objects = [];
 const add = s => { objects.push(s); return objects.length; };
 const catalog = add(null), pagesId = add(null);
 const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
 const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
 const kids = pages.map((p, i) => {
  const footer = "BT /F1 7.5 Tf 0.5 0.55 0.6 rg " + M + " 22 Td " + pdfString("EBD Manager · " + report.titulo + " · Página " + (i + 1) + " de " + pages.length) + " Tj ET";
  const stream = [...p, footer].join("\n");
  const content = add("<< /Length " + enc.encode(stream).length + " >>\nstream\n" + stream + "\nendstream");
  return add("<< /Type /Page /Parent " + pagesId + " 0 R /MediaBox [0 0 " + W + " " + H + "] /Resources << /Font << /F1 " + f1 + " 0 R /F2 " + f2 + " 0 R >> >> /Contents " + content + " 0 R >>");
 });
 objects[catalog - 1] = "<< /Type /Catalog /Pages " + pagesId + " 0 R >>";
 objects[pagesId - 1] = "<< /Type /Pages /Kids [" + kids.map(k => k + " 0 R").join(" ") + "] /Count " + kids.length + " >>";
 let out = "%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n";
 const offsets = [];
 const chunks = [];
 const push = s => { const b = latin1(s); chunks.push(b); return b.length; };
 let len = push(out);
 objects.forEach((o, i) => { offsets.push(len); len += push((i + 1) + " 0 obj\n" + o + "\nendobj\n"); });
 const xrefAt = len;
 push("xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n" + offsets.map(o => String(o).padStart(10, "0") + " 00000 n \n").join("") + "trailer\n<< /Size " + (objects.length + 1) + " /Root " + catalog + " 0 R /Info << /Producer (EBD Manager) /Title " + pdfString(report.titulo) + " >> >>\nstartxref\n" + xrefAt + "\n%%EOF\n");
 const total = new Uint8Array(chunks.reduce((s, c) => s + c.length, 0));
 let p = 0; for (const c of chunks) { total.set(c, p); p += c.length; }
 return total;
}
// Conteúdo já está em ASCII (bytes acima de 127 escapados em octal); o cabeçalho binário usa latin-1.
function latin1(s) { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff; return b; }

// Extrai o texto de um PDF gerado aqui (usado nos testes para comparar com a interface).
export function pdfText(bytes) {
 const s = Array.from(bytes, b => String.fromCharCode(b)).join("");
 const rev = Object.fromEntries(Object.entries(CP1252).map(([k, v]) => [v, String.fromCodePoint(Number(k))]));
 return [...s.matchAll(/\((?:\\.|[^\\)])*\) Tj/g)].map(m => m[0].slice(1, -4).replace(/\\([0-7]{3}|.)/g, (_, e) => {
  if (e.length === 3) { const b = parseInt(e, 8); return rev[b] ?? String.fromCharCode(b); }
  return e;
 })).join("\n");
}
