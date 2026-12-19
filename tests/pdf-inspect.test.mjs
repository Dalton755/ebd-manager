// Missão 03.1: validação estrutural de PDF (Content Credentials aceitas; conteúdo perigoso recusado).
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import {inspectPdfSafe, isC2paManifest, normalizeNames, parsePdfObjects} from "../worker/pdf-inspect.mjs";
import {extractPdfText} from "../src/modules/assessments/import/pdfText.ts";
import {parseDocument} from "../src/modules/assessments/import/questionParser.ts";

const fixture = name => new Uint8Array(readFileSync(new URL("./fixtures/importacao/" + name, import.meta.url)));
const OLD_RULE = /\/(?:JavaScript|Launch|EmbeddedFiles?|RichMedia)\b/; // regra da Missão 03 (substituída)

test("reprodução: a regra antiga recusava um PDF legítimo com Content Credentials", () => {
 const text = new TextDecoder("utf-8").decode(fixture("prova-content-credentials.pdf"));
 assert.equal(OLD_RULE.test(text), true, "a regra por texto bruto via /EmbeddedFile e recusava");
 const r = inspectPdfSafe(fixture("prova-content-credentials.pdf"));
 assert.equal(r.ok, true, JSON.stringify(r));
 assert.deepEqual(r.metadados, [{tipo: "C2PA", nome: "manifest.c2pa"}]);
});

test("PDFs legítimos são aceitos: C2PA comum, C2PA em object stream, link clicável e provas anteriores", () => {
 for (const f of ["prova-content-credentials.pdf", "prova-content-credentials-objstm.pdf", "prova-com-link.pdf", "prova-objetiva.pdf", "prova-gabarito-separado.pdf", "prova-discursiva.pdf", "prova-escaneada.pdf"]) {
  const r = inspectPdfSafe(fixture(f));
  assert.equal(r.ok, true, f + ": " + JSON.stringify(r));
 }
});

test("PDFs maliciosos continuam recusados com o motivo certo", () => {
 const expected = {
  "malicioso-javascript.pdf": "pdf_javascript",
  "malicioso-javascript-oculto.pdf": "pdf_javascript",
  "malicioso-launch.pdf": "pdf_acao_perigosa",
  "malicioso-submitform.pdf": "pdf_acao_perigosa",
  "malicioso-uri-automatico.pdf": "pdf_acao_automatica",
  "malicioso-xfa.pdf": "pdf_conteudo_interativo",
  "malicioso-anexo-exe.pdf": "pdf_anexo_executavel",
  "malicioso-c2pa-executavel.pdf": "pdf_anexo_executavel",
  "malicioso-anexo-comum.pdf": "pdf_anexo_nao_permitido",
  "malicioso-anexo-sem-filespec.pdf": "pdf_anexo_nao_permitido",
  "malicioso-c2pa-falso.pdf": "pdf_c2pa_invalido",
  "arquivo-invalido.pdf": "pdf_invalido"
 };
 for (const [f, code] of Object.entries(expected)) {
  const r = inspectPdfSafe(fixture(f));
  assert.equal(r.ok, false, f);
  assert.equal(r.code, code, f + ": " + r.message);
  assert.ok(r.message.length > 40 && !/undefined|null/.test(r.message), "mensagem clara: " + r.message);
 }
});

test("mensagens explicam o motivo e o que fazer", () => {
 assert.match(inspectPdfSafe(fixture("malicioso-anexo-exe.pdf")).message, /anexo executável.*atualizacao\.exe/);
 assert.match(inspectPdfSafe(fixture("malicioso-c2pa-falso.pdf")).message, /Content Credentials.*não é um manifesto C2PA válido/);
 assert.match(inspectPdfSafe(fixture("malicioso-javascript.pdf")).message, /JavaScript.*Salvar como PDF/);
});

test("nomes com #xx e objetos compactados não escondem JavaScript", () => {
 assert.equal(normalizeNames("/S /J#61vaScript /J#53 (x)"), "/S /JavaScript /JS (x)");
 const {objects} = parsePdfObjects(fixture("malicioso-javascript-oculto.pdf"));
 assert.ok([...objects.values()].some(o => o.fromObjStm && /\/JavaScript/.test(o.dict)), "objeto lido de dentro do object stream");
});

test("manifesto C2PA exige estrutura JUMBF", () => {
 const box = (type, payload) => { const b = Buffer.alloc(8 + payload.length); b.writeUInt32BE(b.length, 0); b.write(type, 4, "latin1"); payload.copy(b, 8); return b; };
 const jumd = box("jumd", Buffer.concat([Buffer.from("6332706100110010800000aa00389b71", "hex"), Buffer.from([3]), Buffer.from("c2pa\0")]));
 assert.equal(isC2paManifest(box("jumb", jumd)), true);
 assert.equal(isC2paManifest(Buffer.from("MZ" + "\0".repeat(40))), false);
 assert.equal(isC2paManifest(box("jumb", box("jumd", Buffer.from("outro rotulo qualquer aqui")))), false);
});

test("PDF corrompido, compactação excessiva e trechos ilegíveis falham de forma segura", () => {
 const pdf = Buffer.from(fixture("prova-content-credentials-objstm.pdf"));
 const broken = Buffer.from(pdf.toString("latin1").replace("/Type /ObjStm", "/Type /ObjStm /Filter /LZWDecode"), "latin1");
 const r = inspectPdfSafe(new Uint8Array(broken));
 assert.equal(r.ok, false);
 assert.equal(r.code, "pdf_estrutura_ilegivel", r.message);
 const truncated = fixture("prova-objetiva.pdf").subarray(0, 300);
 assert.equal(inspectPdfSafe(truncated).code, "pdf_invalido");
});

test("a extração de texto continua funcionando nos PDFs com Content Credentials", async () => {
 for (const f of ["prova-content-credentials.pdf", "prova-content-credentials-objstm.pdf"]) {
  const pdf = await extractPdfText(fixture(f), pdfjs);
  assert.equal(pdf.escaneado, false, f);
  const r = parseDocument(pdf.texto);
  assert.equal(r.questoes.length, 1, f);
  assert.equal(r.questoes[0].alternativas.find(a => a.correta)?.texto, "Noé", f);
 }
});
