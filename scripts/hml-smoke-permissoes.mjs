// Teste ponta a ponta de permissões na HOMOLOGAÇÃO publicada (Missão 01.1).
// Cria pessoas fictícias e sessões temporárias com tokens aleatórios gerados aqui (nunca impressos nem versionados),
// exercita a API real com cada perfil e, ao final, apaga somente essas sessões temporárias.
// Uso (no workflow): node scripts/hml-smoke-permissoes.mjs <origin> <arquivo wrangler>
import {execFileSync} from "node:child_process";
import {createHash, randomBytes} from "node:crypto";
import {readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join, dirname} from "node:path";

const [origin, config] = process.argv.slice(2);
if (!/^https:\/\/[a-z0-9.-]+$/.test(origin || "") || !config) { console.error("uso: origin config"); process.exit(2); }
const IG_A = "00000000-0000-4000-8000-00000000a001", IG_B = "00000000-0000-4000-8000-00000000a002";
const ADULTOS = "00000000-0000-4000-8000-00000000c001", JOVENS = "00000000-0000-4000-8000-00000000c002";
const PEOPLE = {
 admin: [IG_A, "ADMIN", null], super: [IG_A, "SUPERINTENDENTE", null], prof: [IG_A, "PROFESSOR", ADULTOS],
 aluno: [IG_A, "ALUNO", ADULTOS], aluno2: [IG_A, "ALUNO", JOVENS], adminB: [IG_B, "ADMIN", null]
};
const q = v => v === null ? "NULL" : "'" + String(v).replace(/'/g, "''") + "'";
// SMOKE_LOCAL_PERSIST e SMOKE_TARGET existem só para ensaiar o script localmente (wrangler dev).
const target = process.env.SMOKE_TARGET || origin;
const local = Boolean(process.env.SMOKE_LOCAL_PERSIST);
const strict = process.env.SMOKE_STRICT === "1";
const ACCOUNT = "8b569e836f8baded2d05378265c9bc0e";
const DATABASE = "73e9787f-cbb0-4a3f-b4c4-63c76027c35d";
const WORKER = "ebd-manager-avaliacoes-hml";
const HML = "https://ebd-manager-avaliacoes-hml.nethanel-tec.workers.dev";

async function validateTarget() {
 if (local) {
  const u = new URL(target);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) throw new Error("SMOKE local exige target de loopback.");
  return;
 }
 if (origin !== HML || target !== HML || process.env.CLOUDFLARE_ACCOUNT_ID !== ACCOUNT || !process.env.CLOUDFLARE_API_TOKEN) throw new Error("Ambiente remoto não autorizado.");
 const cfg = JSON.parse(readFileSync(config, "utf8").replace(/^\s*\/\/.*$/gm, ""));
 if (cfg.name !== WORKER || cfg.account_id !== ACCOUNT || cfg.vars?.ENVIRONMENT !== "hml" || cfg.vars?.APP_ORIGIN !== HML || cfg.d1_databases?.length !== 1 || cfg.d1_databases[0].binding !== "DB" || cfg.d1_databases[0].database_id !== DATABASE || cfg.env) throw new Error("Configuração Wrangler não corresponde à homologação.");
 const api = async path => {
  const r = await fetch("https://api.cloudflare.com/client/v4/accounts/" + ACCOUNT + path, {headers: {Authorization: "Bearer " + process.env.CLOUDFLARE_API_TOKEN}, redirect: "error", signal: AbortSignal.timeout(20000)});
  const body = await r.json();
  if (!r.ok || !body.success) throw new Error("Cloudflare não confirmou infraestrutura de homologação: HTTP " + r.status);
  return body.result;
 };
 const sub = await api("/workers/subdomain");
 if (sub.subdomain !== "nethanel-tec") throw new Error("Subdomínio inesperado.");
 const db = await api("/d1/database/" + DATABASE);
 const dbId = db.uuid ?? db.id;
 console.log("D1 retornado: " + JSON.stringify({
  uuid: db.uuid ?? null,
  id: db.id ?? null,
  name: db.name ?? null,
  esperado: DATABASE
 }));
 if (dbId !== DATABASE || db.name !== "ebd-manager-db-preview") {
  throw new Error("D1 inesperado: identificador ou nome divergente.");
 }
 const settings = await api("/workers/scripts/" + WORKER + "/settings");
 const binding = settings.bindings?.find(b => b.type === "d1" && b.name === "DB");
 if (!binding || (binding.database_id ?? binding.id) !== DATABASE) throw new Error("Binding do Worker publicado não corresponde ao D1 de homologação.");
 const health = await fetch(HML + "/api/health", {redirect: "error", signal: AbortSignal.timeout(20000)});
 const h = await health.json();
 if (!health.ok || h.d1_connected !== true || h.auth?.schema_ready !== true || !String(h.revision).startsWith("avaliacoes-")) throw new Error("Health remoto não confirmado.");
 if (strict && (h.r2_binding_present !== true || h.bible_api_configured !== true || process.env.BIBLE_EXPECTED !== "true")) throw new Error("R2 e Bíblia são obrigatórios na validação completa.");
 console.log("Homologação confirmada; revisão publicada: " + h.revision);
}
await validateTarget(); // Antes de qualquer criação de sessão.

const where = local ? ["--local", "--persist-to", process.env.SMOKE_LOCAL_PERSIST] : ["--remote"];
const customWrangler = process.env.SMOKE_WRANGLER;
if (customWrangler && !local) throw new Error("SMOKE_WRANGLER personalizado só é permitido localmente.");
const npxCli = join(dirname(process.execPath), "node_modules", "npm", "bin", "npx-cli.js");
if (process.platform === "win32" && !customWrangler && !existsSync(npxCli)) throw new Error("npx-cli.js não localizado; execute o smoke pelo workflow Ubuntu.");
const executable = customWrangler || (process.platform === "win32" ? process.execPath : "npx");
const prefix = customWrangler ? [] : [...(process.platform === "win32" ? [npxCli] : []), "--yes", "wrangler@4"];
const runD1 = args => execFileSync(executable, [...prefix, "d1", "execute", "DB", ...where, "-c", config, ...args], {stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", env: {...process.env, CI: "true"}});
const d1 = sqlFile => runD1(["--file", sqlFile]);
const d1Safe = sqlFile => {
 try { d1(sqlFile); }
 catch (e) {
  // A saída do wrangler não contém tokens (só os hashes estão no SQL); mostramos apenas as linhas de erro.
  const lines = String((e.stderr || "") + "\n" + (e.stdout || "")).split("\n").filter(l => /error|failed|constraint|not found|unauthor/i.test(l)).slice(0, 6);
  for (const l of lines) console.log("::warning::wrangler: " + l.replace(/\u001b\[[0-9;]*m/g, "").slice(0, 300));
  throw new Error("wrangler d1 execute falhou");
 }
};
const d1Json = command => {
 const out = runD1(["--json", "--command", command]);
 return JSON.parse(out.slice(out.indexOf("[")))[0].results[0];
};
const tokens = {};
const runId = randomBytes(12).toString("hex");
const sessionIds = [];
const expires = new Date(Date.now() + 15 * 60000).toISOString();
let sql = "";
let n = 0;
for (const [name, [church, perfil, classe]] of Object.entries(PEOPLE)) {
 n++;
 const token = randomBytes(32).toString("base64url");
 tokens[name] = token;
 const uid = "smoke-u-" + name, pid = "00000000-0000-4000-8000-0000000e00" + String(n).padStart(2, "0");
 const email = "smoke-" + name.toLowerCase() + "@exemplo.invalid";
 sql += `INSERT OR IGNORE INTO usuarios(id,email,nome,ativo) VALUES (${q(uid)},${q(email)},${q("Teste " + name)},1);\n`;
 sql += `INSERT OR IGNORE INTO pessoas(id,user_id,igreja_id,classe_id,nome,email,perfil,status) VALUES (${q(pid)},${q(uid)},${q(church)},${q(classe)},${q("Teste " + name)},${q(email)},${q(perfil)},'ATIVO');\n`;
 const sessionId = "smoke-s-" + name + "-" + runId;
 sessionIds.push(sessionId);
 sql += `INSERT INTO sessoes(id,usuario_id,token_hash,expira_em) VALUES (${q(sessionId)},${q(uid)},${q(createHash("sha256").update(token).digest("base64url"))},${q(expires)});\n`;
}
const temp = mkdtempSync(join(tmpdir(), "ebd-smoke-"));
const setupPath = join(temp, "setup.sql");
const cleanupPath = join(temp, "cleanup.sql");
writeFileSync(setupPath, sql, {mode: 0o600});
writeFileSync(cleanupPath, "DELETE FROM sessoes WHERE id IN (" + sessionIds.map(q).join(",") + ");\n", {mode: 0o600});

const results = [];
// O GitHub mostra no máximo 10 anotações de aviso por etapa: os acertos vão para o log, as falhas viram ::error::.
const check = (label, ok, extra = "") => { results.push(ok); console.log((ok ? "OK " : "::error::FALHOU ") + label + (extra ? " — " + extra : "")); };
async function call(who, method, path, body, headers = {}) {
 const h = {Cookie: "__Host-ebd_session=" + tokens[who], ...(method !== "GET" ? {Origin: origin} : {}), ...headers};
 if (body !== undefined) h["Content-Type"] = "application/json";
 const r = await fetch(target + path, {redirect: "error", method, headers: h, body: body === undefined ? undefined : JSON.stringify(body)});
 return {status: r.status, body: await r.json().catch(() => ({}))};
}

try {
 d1Safe(setupPath);
 if (process.env.SMOKE_PLAYWRIGHT === "1") {
  const {runAuthenticatedTests} = await import("../e2e/authenticated.mjs");
  await runAuthenticatedTests({origin: target, tokens, check});
 }
 const profile = await call("admin", "GET", "/api/auth/profile");
 check("sessão válida e perfil ADMIN em /api/auth/profile", profile.status === 200 && profile.body.pessoa?.perfil === "ADMIN", "HTTP " + profile.status);
 const scope = {};
 for (const who of Object.keys(PEOPLE)) scope[who] = (await call(who, "GET", "/api/avaliacoes/escopo")).body;
 check("admin vê as 2 classes da igreja", scope.admin.classes?.length === 2);
 check("superintendente vê as 2 classes da igreja", scope.super.classes?.length === 2);
 check("professor vê apenas a própria classe", JSON.stringify(scope.prof.classes?.map(c => c.id)) === JSON.stringify([ADULTOS]));
 check("aluno recebe menu restrito e não pode criar", scope.aluno.capacidades?.criar === false && scope.aluno.menu?.some(m => m.chave === "notificacoes") && !scope.aluno.menu?.some(m => ["nova", "correcoes", "analises", "automacoes"].includes(m.chave)), JSON.stringify(scope.aluno.menu?.map(m => m.chave)));
 check("admin de outra igreja não vê classes da igreja A", (scope.adminB.classes ?? []).every(c => c.id !== ADULTOS && c.id !== JOVENS));

 const key = "smoke" + randomBytes(8).toString("hex");
 const input = {titulo: "Teste automático de homologação", classes: [ADULTOS], duracao_minutos: 20};
 const [c1, c2] = await Promise.all([call("prof", "POST", "/api/avaliacoes", input, {"Idempotency-Key": key}), call("prof", "POST", "/api/avaliacoes", input, {"Idempotency-Key": key})]);
 const id = c1.body.id;
 check("professor cria avaliação para a própria classe", [c1.status, c2.status].includes(201), "HTTP " + c1.status + "/" + c2.status);
 check("envio duplicado gera uma única avaliação", id && c1.body.id === c2.body.id);
 check("professor não cria para classe de outro professor", (await call("prof", "POST", "/api/avaliacoes", {...input, classes: [JOVENS]})).status === 400);
 check("aluno não cria avaliação", (await call("aluno", "POST", "/api/avaliacoes", input)).status === 403);
 check("aluno não vê rascunho da própria classe", (await call("aluno", "GET", "/api/avaliacoes/" + id)).status === 404);
 check("aluno de outra classe não vê a avaliação", (await call("aluno2", "GET", "/api/avaliacoes/" + id)).status === 404);
 check("admin de outra igreja não vê a avaliação", (await call("adminB", "GET", "/api/avaliacoes/" + id)).status === 404);
 check("admin de outra igreja não altera a avaliação", (await call("adminB", "PATCH", "/api/avaliacoes/" + id, {versao: 1, titulo: "Invasão"})).status === 404);
 const upd = await call("super", "PATCH", "/api/avaliacoes/" + id, {versao: 1, titulo: "Teste automático (editado)"});
 check("superintendente edita com controle de versão", upd.status === 200 && upd.body.versao === 2, "HTTP " + upd.status);
 check("versão desatualizada é recusada", (await call("admin", "PATCH", "/api/avaliacoes/" + id, {versao: 1, titulo: "x y z"})).status === 409);
 const ev = await call("admin", "GET", "/api/avaliacoes/" + id + "/eventos");
 check("auditoria registra criação e alteração", ev.status === 200 && ev.body.items?.length === 2);
 // Missão 02: questões, banco e pré-visualização (antes do arquivamento, enquanto é rascunho)
 const Q = "/api/avaliacoes/" + id + "/questoes";
 const mc = {tipo: "MULTIPLA_UMA", enunciado: "Quem construiu a arca? (teste automático)", alternativas: [{texto: "Noé", correta: true}, {texto: "Moisés"}]};
 const q1 = await call("prof", "POST", Q, mc);
 const q2 = await call("prof", "POST", Q, {tipo: "LACUNAS", enunciado: "Jesus nasceu em ___.", lacunas: {respostas: [["Belém", "Belem"]]}});
 check("professor cria questões e a distribuição automática fecha a pontuação", q1.status === 201 && q2.status === 201 && q2.body.resumo?.pontuacao_restante === 0 && q2.body.resumo?.completa === true, "HTTP " + q1.status + "/" + q2.status);
 const prev = await call("prof", "GET", "/api/avaliacoes/" + id + "/previa");
 check("pré-visualização sem gabarito não expõe respostas", prev.status === 200 && !JSON.stringify(prev.body.questoes).includes("correta") && !JSON.stringify(prev.body.questoes).includes("Belém"));
 check("aluno não acessa editor, pré-visualização nem banco", (await call("aluno", "GET", Q)).status === 403 && (await call("aluno", "GET", "/api/avaliacoes/" + id + "/previa?gabarito=1")).status === 403 && (await call("aluno", "GET", "/api/avaliacoes/banco")).status === 403);
 check("admin de outra igreja não acessa as questões", (await call("adminB", "GET", Q)).status === 404);
 const bank = await call("prof", "POST", "/api/avaliacoes/banco", {...mc, enunciado: "Questão de banco (teste automático)"});
 const imp = await call("prof", "POST", Q + "/importar", {ids: [bank.body.id]});
 check("importação do banco cria cópia independente", bank.status === 201 && imp.status === 201 && imp.body.questoes?.length === 3 && imp.body.questoes[2].id !== bank.body.id);
 check("banco de outra igreja não é visível", !((await call("adminB", "GET", "/api/avaliacoes/banco")).body.items ?? []).some(i => i.id === bank.body.id));
 await call("prof", "POST", "/api/avaliacoes/banco/" + bank.body.id + "/arquivar", {versao: 1, arquivar: true});
 const arch = await call("admin", "POST", "/api/avaliacoes/" + id + "/arquivar", {versao: 2});
 check("administrador arquiva sem apagar", arch.status === 200 && arch.body.status === "ARQUIVADA");
 // Missão 04: publicação, horário do servidor, público e proteção do gabarito
 const later = min => new Date(Date.now() + min * 60000).toISOString();
 const pub = await call("prof", "POST", "/api/avaliacoes", {...input, titulo: "Publicação automática (teste)", encerra_em: later(120)}, {"Idempotency-Key": "smoke-m04-" + Date.now()});
 const P = "/api/avaliacoes/" + pub.body.id;
 const blocked = await call("prof", "POST", P + "/publicar", {versao: pub.body.versao, confirmacao: true});
 check("publicação sem questões é bloqueada com pendência orientada", blocked.status === 422 && blocked.body.pendencias?.[0]?.codigo === "sem_questoes" && !!blocked.body.pendencias?.[0]?.orientacao, "HTTP " + blocked.status);
 await call("prof", "POST", P + "/questoes", mc);
 const chk = await call("prof", "GET", P + "/publicacao");
 check("resumo da publicação sem pendências", chk.status === 200 && chk.body.pode_publicar === true && chk.body.resumo?.alunos_elegiveis >= 1, "HTTP " + chk.status + " " + JSON.stringify(chk.body.pendencias ?? []));
 check("admin de outra igreja não publica", (await call("adminB", "POST", P + "/publicar", {versao: chk.body.versao, confirmacao: true})).status === 404);
 check("publicação exige confirmação explícita", (await call("prof", "POST", P + "/publicar", {versao: chk.body.versao})).status === 400);
 const done = await call("prof", "POST", P + "/publicar", {versao: chk.body.versao, confirmacao: true});
 check("professor publica com liberação imediata", done.status === 200 && done.body.situacao === "DISPONIVEL" && /^[0-9a-f]{64}$/.test(done.body.hash ?? ""), "HTTP " + done.status);
 const seen = await call("aluno", "GET", "/api/avaliacoes");
 check("aluno da classe vê a avaliação disponível, sem gabarito", seen.status === 200 && seen.body.items?.some(i => i.id === pub.body.id && i.situacao === "DISPONIVEL") && !/Noé|"correta"/.test(JSON.stringify(seen.body)));
 check("aluno de outra classe não vê", (await call("aluno2", "GET", P)).status === 404);
 check("aluno não acessa versões nem publicação", (await call("aluno", "GET", P + "/versoes")).status === 403 && (await call("aluno", "GET", P + "/publicacao")).status === 403);
 const live = await call("prof", "GET", P);
 check("publicada fica congelada", (await call("prof", "PATCH", P, {versao: live.body.versao, titulo: "Alterada depois"})).status === 409 && (await call("prof", "POST", P + "/questoes", mc)).status === 409);
 const closed = await call("prof", "POST", P + "/encerrar", {versao: live.body.versao, confirmacao: true});
 const after = await call("prof", "GET", P);
 check("encerramento manual registrado", closed.status === 200 && after.body.situacao === "ENCERRADA" && after.body.encerramento_modo === "MANUAL", "HTTP " + closed.status);
 await call("prof", "POST", P + "/arquivar", {versao: after.body.versao});
 // Missão 06: correção automática, central de correção, divulgação manual e proteção do resultado
 const gNew = await call("prof", "POST", "/api/avaliacoes", {...input, titulo: "Correção automática (teste)", encerra_em: later(120), exibicao_resultado: "MANUAL"}, {"Idempotency-Key": "smoke-m06-" + Date.now()});
 const G = "/api/avaliacoes/" + gNew.body.id;
 await call("prof", "POST", G + "/questoes", mc);
 await call("prof", "POST", G + "/questoes", {tipo: "DISCURSIVA", enunciado: "Explique Gênesis 6 (teste automático).", resposta_esperada: "Resposta modelo (teste)."});
 const gDraft = await call("prof", "GET", G);
 const gPub = await call("prof", "POST", G + "/publicar", {versao: gDraft.body.versao, confirmacao: true});
 const gStart = await call("aluno", "POST", G + "/iniciar", {confirmacao: true, anterior_id: null});
 const gAttempt = gStart.body.tentativa;
 check("aluno inicia a avaliação publicada para correção", gPub.status === 200 && [200, 201].includes(gStart.status) && gAttempt?.questoes?.length === 2, "HTTP " + gPub.status + "/" + gStart.status);
 if (gAttempt?.questoes) {
  for (const qq of gAttempt.questoes) {
   const resposta = qq.tipo === "MULTIPLA_UMA" ? qq.alternativas.find(a => a.texto === "Noé")?.id : "Noé obedeceu a Deus (teste).";
   await call("aluno", "PUT", G + "/respostas", {tentativa_id: gAttempt.id, questao_id: qq.id, resposta, sequencia_cliente: 1, marcada_revisao: false});
  }
  const gFin = await call("aluno", "POST", G + "/finalizar", {tentativa_id: gAttempt.id, confirmacao: true});
  const gView = await call("prof", "GET", "/api/avaliacoes/correcoes/" + gAttempt.id);
  const byTipo = Object.fromEntries((gView.body.questoes ?? []).map(x => [x.tipo, x]));
  check("entrega corrigida no servidor: objetiva automática, discursiva pendente", gFin.status === 200 && gView.status === 200 && byTipo.MULTIPLA_UMA?.correcao?.situacao === "CORRETA" && byTipo.DISCURSIVA?.correcao?.situacao === "PENDENTE" && gView.body.tentativa?.correcao_status === "PENDENTE", "HTTP " + gFin.status + "/" + gView.status);
  const gDash = await call("prof", "GET", "/api/avaliacoes/correcoes?avaliacao_id=" + gNew.body.id);
  check("central de correção lista a entrega pendente", gDash.status === 200 && gDash.body.itens?.some(i => i.tentativa_id === gAttempt.id && i.correcao_status === "PENDENTE") && gDash.body.indicadores?.pendentes >= 1);
  const early = await call("aluno", "GET", G + "/resultado");
  check("resultado e gabarito não vazam antes da correção e da divulgação", early.status === 200 && early.body.divulgado === false && !/Noé|"correta"|"nota":\d|Resposta modelo/.test(JSON.stringify(early.body)));
  check("aluno, outra classe e outra igreja não acessam a correção", (await call("aluno", "GET", "/api/avaliacoes/correcoes")).status === 403 && (await call("aluno2", "GET", G + "/resultado")).status === 404 && (await call("adminB", "GET", "/api/avaliacoes/correcoes/" + gAttempt.id)).status === 404);
  const disc = byTipo.DISCURSIVA;
  const tooHigh = await call("prof", "PUT", "/api/avaliacoes/correcoes/" + gAttempt.id + "/questoes/" + disc?.id, {versao: disc?.correcao?.versao, pontuacao: (disc?.pontuacao ?? 0) + 1});
  const graded = await call("prof", "PUT", "/api/avaliacoes/correcoes/" + gAttempt.id + "/questoes/" + disc?.id, {versao: disc?.correcao?.versao, pontuacao: disc?.pontuacao, feedback: "Muito bem (teste)."});
  check("correção manual respeita o máximo e conclui a nota", tooHigh.status === 400 && graded.status === 200 && graded.body.tentativa?.correcao_status === "CONCLUIDA" && graded.body.tentativa?.aprovado === 1, "HTTP " + tooHigh.status + "/" + graded.status);
  const mcItem = graded.body.questoes?.find(x => x.tipo === "MULTIPLA_UMA");
  check("revisão de nota exige justificativa", (await call("prof", "PUT", "/api/avaliacoes/correcoes/" + gAttempt.id + "/questoes/" + mcItem?.id, {versao: mcItem?.correcao?.versao, pontuacao: 0})).status === 400);
  const hidden = await call("aluno", "GET", G + "/resultado");
  const gRes = await call("prof", "GET", G + "/resultados");
  const gDiv = await call("prof", "POST", G + "/divulgar", {versao: gRes.body.avaliacao?.versao, confirmacao: true});
  const shown = await call("aluno", "GET", G + "/resultado");
  check("divulgação manual: oculto até divulgar, depois nota e feedback sem gabarito", hidden.body.divulgado === false && gDiv.status === 200 && shown.body.divulgado === true && shown.body.resultado?.nota === gView.body.avaliacao?.escala && !/"correta"|Resposta modelo/.test(JSON.stringify(shown.body)), "HTTP " + gDiv.status);
 }
 const gLive = await call("prof", "GET", G);
 if (gLive.body.situacao === "DISPONIVEL") await call("prof", "POST", G + "/encerrar", {versao: gLive.body.versao, confirmacao: true});
 // Missão 07: inteligência pedagógica, ranking e exportações (somente leitura; nenhuma configuração é alterada)
 {
  const AN = "/api/avaliacoes/analises/";
  const aId = gNew.body.id;
  const panel = await call("prof", "GET", AN + "painel?avaliacao_id=" + aId);
  check("painel pedagógico calcula o resultado final da avaliação corrigida", panel.status === 200 && panel.body.indicadores?.resultados_finais === 1 && panel.body.indicadores?.media_geral === 100 && !!panel.body.denominadores?.taxa_participacao, "HTTP " + panel.status + " " + JSON.stringify(panel.body.indicadores ?? panel.body));
  const [cls, qs, rk] = await Promise.all([call("admin", "GET", AN + "classes"), call("prof", "GET", AN + "questoes?avaliacao_id=" + aId), call("admin", "GET", "/api/avaliacoes/ranking")]);
  check("análise por classe, de questões e ranking respondem", cls.status === 200 && Array.isArray(cls.body.classes) && qs.status === 200 && qs.body.itens?.length === 2 && rk.status === 200 && rk.body.criterios?.length >= 5, "HTTP " + cls.status + "/" + qs.status + "/" + rk.status);
  const alunoRk = await call("aluno", "GET", "/api/avaliacoes/ranking");
  check("aluno não acessa análises e o ranking não expõe dados sem autorização", (await call("aluno", "GET", AN + "painel")).status === 403 && (alunoRk.status === 403 || !/aluno_id|pessoa_id/.test(JSON.stringify(alunoRk.body))), "HTTP " + alunoRk.status);
  check("outra igreja não acessa as análises desta avaliação", (await call("adminB", "GET", AN + "painel?avaliacao_id=" + aId)).status === 404);
  const pdf = await fetch(target + "/api/avaliacoes/relatorios/avaliacao?formato=pdf&avaliacao_id=" + aId, {redirect: "error", headers: {Cookie: "__Host-ebd_session=" + tokens.admin}});
  const pdfHead = new TextDecoder().decode(new Uint8Array(await pdf.arrayBuffer()).slice(0, 8));
  const xlsx = await fetch(target + "/api/avaliacoes/relatorios/avaliacao?formato=xlsx&avaliacao_id=" + aId, {redirect: "error", headers: {Cookie: "__Host-ebd_session=" + tokens.admin}});
  const xlsxHead = new Uint8Array(await xlsx.arrayBuffer()).slice(0, 2);
  check("exportação PDF e XLSX para o administrador", pdf.status === 200 && pdfHead.startsWith("%PDF-") && xlsx.status === 200 && xlsxHead[0] === 0x50 && xlsxHead[1] === 0x4b, "HTTP " + pdf.status + "/" + xlsx.status);
  check("professor não exporta relatórios", (await call("prof", "GET", "/api/avaliacoes/relatorios/avaliacao?formato=pdf&avaliacao_id=" + aId)).status === 403);
  const page = await call("admin", "GET", "/api/avaliacoes/correcoes?por_pagina=10");
  check("central de correção paginada, com total e indicadores por agregação", page.status === 200 && Number.isInteger(page.body.total) && page.body.itens?.length <= 10 && page.body.indicadores?.entregues === page.body.total, "HTTP " + page.status);
 }
 check("sem sessão a API responde 401", (await fetch(target + "/api/avaliacoes")).status === 401);
 check("origem estranha é recusada", (await call("admin", "POST", "/api/avaliacoes", input, {Origin: "https://malicioso.example"})).status === 403);

 // Missão 03: importação de documentos (texto, PDF fictício, banco de questões e isolamento)
 const I = "/api/avaliacoes/importacoes";
 const txt = await call("prof", "POST", I, {origem: "TEXTO", nome: "Smoke importação", texto: "1. Quem construiu a arca?\nA) Moisés\nB) Noé\n\nGABARITO\n1 — B"}, {"Idempotency-Key": "smoke" + randomBytes(8).toString("hex")});
 const impId = txt.body.importacao?.id;
 check("professor inicia importação por texto", txt.status === 201 && !!impId, "HTTP " + txt.status);
 check("aluno não acessa importações", (await call("aluno", "GET", I)).status === 403 && (await call("aluno", "GET", I + "/" + impId)).status === 403);
 check("admin de outra igreja não vê a importação", (await call("adminB", "GET", I + "/" + impId)).status === 404 && !((await call("adminB", "GET", I)).body.items ?? []).some(i => i.id === impId));
 const qImp = {tipo: "MULTIPLA_UMA", enunciado: "Quem construiu a arca? (importação automática)", alternativas: [{texto: "Moisés", correta: false}, {texto: "Noé", correta: true}]};
 const conf = await call("prof", "POST", I + "/" + impId + "/confirmar", {destino: "BANCO", questoes: [qImp]});
 const conf2 = await call("prof", "POST", I + "/" + impId + "/confirmar", {destino: "BANCO", questoes: [qImp]});
 check("confirmação grava no banco uma única vez", conf.status === 201 && conf2.status === 200 && conf2.body.ja_concluida === true, "HTTP " + conf.status + "/" + conf2.status);
 const pdfBytes = readFileSync(new URL("../tests/fixtures/importacao/prova-objetiva.pdf", import.meta.url));
 const up = await fetch(target + I, {method: "POST", headers: {Cookie: "__Host-ebd_session=" + tokens.prof, Origin: origin, "Content-Type": "application/pdf", "X-File-Name": "smoke-prova-ficticia.pdf"}, body: pdfBytes});
 const upBody = await up.json().catch(() => ({}));
 if (up.status === 503) console.log("::warning::R2 indisponível: envio de arquivo não verificado.");
 else {
  check("PDF fictício é aceito e guardado no R2", up.status === 201 && upBody.importacao?.documento?.tamanho_bytes === pdfBytes.length, "HTTP " + up.status);
  const orig = await fetch(target + I + "/" + upBody.importacao?.id + "/original", {headers: {Cookie: "__Host-ebd_session=" + tokens.prof}});
  check("original baixado com proteção (anexo e sandbox)", orig.status === 200 && /attachment/.test(orig.headers.get("content-disposition") ?? "") && /sandbox/.test(orig.headers.get("content-security-policy") ?? ""), "HTTP " + orig.status);
  check("outra igreja não baixa o original", (await fetch(target + I + "/" + upBody.importacao?.id + "/original", {headers: {Cookie: "__Host-ebd_session=" + tokens.adminB}})).status === 404);
  await call("prof", "POST", I + "/" + upBody.importacao?.id + "/cancelar", {});
 }
 // Missão 03.1: Content Credentials aceitas; anexo executável recusado
 const sendPdf = (name) => fetch(target + I, {method: "POST", headers: {Cookie: "__Host-ebd_session=" + tokens.prof, Origin: origin, "Content-Type": "application/pdf", "X-File-Name": name}, body: readFileSync(new URL("../tests/fixtures/importacao/" + name, import.meta.url))});
 const c2pa = await sendPdf("prova-content-credentials.pdf");
 const c2paBody = await c2pa.json().catch(() => ({}));
 if (c2pa.status !== 503) {
  check("PDF com Content Credentials é aceito", c2pa.status === 201 && /Content Credentials/.test(c2paBody.avisos?.[0] ?? ""), "HTTP " + c2pa.status + " " + (c2paBody.error ?? ""));
  if (c2paBody.importacao?.id) await call("prof", "POST", I + "/" + c2paBody.importacao.id + "/cancelar", {});
  const exe = await sendPdf("malicioso-anexo-exe.pdf");
  check("PDF com anexo executável é recusado", exe.status === 422 && (await exe.json().catch(() => ({}))).motivo === "pdf_anexo_executavel", "HTTP " + exe.status);
 }
 const fake = await fetch(target + I, {method: "POST", headers: {Cookie: "__Host-ebd_session=" + tokens.prof, Origin: origin, "Content-Type": "application/pdf", "X-File-Name": "falso.pdf"}, body: "<html><script>alert(1)</script></html>"});
 check("arquivo falso é recusado", [415, 422, 503].includes(fake.status), "HTTP " + fake.status);

 // Missão 02.1: leitor bíblico (serviço existente, cache D1 compartilhado de 14 dias)
 if (process.env.BIBLE_EXPECTED === "true") {
  const st = await call("admin", "GET", "/api/bible/status");
  check("API.Bible conectada com ARC, ARA e NAA disponíveis", st.status === 200 && st.body.connected === true && ["ARC", "ARA", "NAA"].every(v => st.body.versions?.find(x => x.codigo === v)?.disponivel), "HTTP " + st.status + " " + (st.body.error ?? ""));
  const apiCalls = () => Number(d1Json("SELECT coalesce(sum(chamadas),0) AS n FROM biblia_api_diario").n);
  const before = apiCalls();
  const read = (who, versao, extra = {}) => call(who, "POST", "/api/bible/passage", {versao, livroCodigo: "GN", capitulo: 6, versiculoInicio: 14, versiculoFim: 14, ...extra});
  const fontes = {};
  for (const v of ["ARC", "ARA", "NAA"]) {
   const r = await read("prof", v);
   fontes[v] = r.body.source ?? r.body.error;
   check("Gênesis 6:14 na " + v, r.status === 200 && r.body.versao === v && r.body.versos?.[0]?.numero === 14 && !!r.body.credito, "HTTP " + r.status);
  }
  const cachedSources = ["d1", "d1_interval", "cache", "inflight"];
  const again = await read("prof", "ARC");
  check("repetição da consulta usa o cache", again.status === 200 && cachedSources.includes(again.body.source), again.body.source);
  const other = await read("aluno", "ARC");
  check("outro usuário aproveita a passagem armazenada", other.status === 200 && cachedSources.includes(other.body.source), other.body.source);
  check("referências e traduções inválidas são recusadas", (await read("prof", "ARC", {livroCodigo: "XX"})).status === 400 && (await read("prof", "KJV")).status === 400 && (await read("prof", "ARC", {capitulo: 0})).status === 400);
  const missing = await read("prof", "ARC", {versiculoInicio: 99, versiculoFim: 99});
  check("versículo inexistente responde 404 com mensagem simples", missing.status === 404 && !("stage" in missing.body), "HTTP " + missing.status);
  await new Promise(r => setTimeout(r, 3000)); // métricas gravadas após a resposta
  const used = apiCalls() - before;
  const expected = Object.values(fontes).filter(f => f === "api").length + 1; // +1: versículo inexistente
  console.log("::notice::Leitor bíblico: " + JSON.stringify({fontes_primeira_leitura: fontes, repeticao: again.body.source, outro_usuario: other.body.source, chamadas_api_nesta_execucao: used, maximo_esperado: expected + 1}));
  check("repetições não geram chamadas extras à API.Bible", used <= expected + 1, used + " chamadas"); // +1: catálogo, se expirou
 } else {
  console.log("::warning::Leitor bíblico não configurado nesta execução: verificações bíblicas puladas.");
 }

 // Missão 08: notificações e automações. Fica por último: depois da preparação, nenhuma requisição de usuário
 // às avaliações é feita, para provar que a liberação agendada acontece somente pelo Cron (sem usuários conectados).
 {
  const NT = "/api/avaliacoes/notificacoes/";
  const prefs = await call("aluno", "GET", NT + "preferencias");
  check("aluno consulta as próprias preferências de notificação", prefs.status === 200 && prefs.body.preferencias?.resultados === 1 && typeof prefs.body.push?.configurado === "boolean", "HTTP " + prefs.status);
  check("preferências inválidas são recusadas no servidor", (await call("aluno", "PUT", NT + "preferencias", {silencio_inicio: "25:00", silencio_fim: "06:00"})).status === 400 && (await call("aluno", "PUT", NT + "preferencias", {silencio_inicio: "22:00"})).status === 400);
  const saved = await call("aluno", "PUT", NT + "preferencias", {lembretes: true, interna: true});
  check("aluno salva preferências", saved.status === 200 && saved.body.preferencias?.salvo === true);
  const test1 = await call("aluno", "POST", NT + "teste", {});
  const test2 = await call("aluno", "POST", NT + "teste", {});
  check("notificação de teste entregue na caixa interna e limitada a uma a cada 30 s", test1.status === 200 && test1.body.canal_interno === "ENTREGUE" && test1.body.status === "ENVIADA" && test2.status === 429, "HTTP " + test1.status + "/" + test2.status + " " + (test1.body.motivo_falha ?? ""));
  const inbox = await fetch(target + "/api/notifications", {headers: {Cookie: "__Host-ebd_session=" + tokens.aluno}}).then(r => r.json());
  check("central de notificações mostra o teste com categoria", inbox.items?.some(i => i.id === test1.body.id && i.categoria === "TESTE"));
  check("destino de notificação de outra pessoa não é revelado", (await call("aluno2", "GET", NT + "destino?id=" + test1.body.id)).status === 404);
  const diag = await call("admin", "GET", "/api/avaliacoes/automacoes/diagnostico");
  check("diagnóstico operacional para o administrador, sem segredos", diag.status === 200 && !!diag.body.cron?.proxima_prevista && typeof diag.body.fila?.por_status?.PENDENTE === "number" && !/PUSH_VAPID|endpoint|p256dh|"auth"|token/i.test(JSON.stringify(diag.body)), "HTTP " + diag.status);
  check("professor e aluno não acessam o diagnóstico; reprocessar exige administrador e confirmação", (await call("prof", "GET", "/api/avaliacoes/automacoes/diagnostico")).status === 403 && (await call("aluno", "GET", "/api/avaliacoes/automacoes/diagnostico")).status === 403 && (await call("super", "POST", "/api/avaliacoes/automacoes/reprocessar", {confirmacao: true})).status === 403 && (await call("admin", "POST", "/api/avaliacoes/automacoes/reprocessar", {})).status === 400);
  check("somente o administrador altera lembretes e exportação", (await call("prof", "PUT", NT + "configuracao", {exportacao_professores: true})).status === 403 && (await call("aluno", "GET", NT + "configuracao")).status === 403 && (await call("admin", "GET", NT + "configuracao")).status === 200);
  // Liberação agendada para daqui a 75 segundos, sem nenhuma requisição posterior às avaliações.
  const sch = await call("prof", "POST", "/api/avaliacoes", {...input, titulo: "Liberação pelo Cron (teste automático)", modo_liberacao: "AGENDADA", libera_em: later(1.25), encerra_em: later(240)}, {"Idempotency-Key": "smoke-m08-" + Date.now()});
  const S = "/api/avaliacoes/" + sch.body.id;
  await call("prof", "POST", S + "/questoes", mc);
  const sDraft = await call("prof", "GET", S);
  const sPub = await call("prof", "POST", S + "/publicar", {versao: sDraft.body.versao, confirmacao: true});
  check("avaliação agendada publicada para liberação automática", sch.status === 201 && sPub.status === 200 && sPub.body.situacao === "AGENDADA", "HTTP " + sch.status + "/" + sPub.status + " " + JSON.stringify(sPub.body.pendencias ?? sPub.body.error ?? ""));
  const started = Date.now();
  let st = {};
  while (Date.now() - started < 240000) {
   await new Promise(r => setTimeout(r, 15000));
   if (process.env.SMOKE_TRIGGER_SCHEDULED === "1") await fetch(target + "/cdn-cgi/handler/scheduled?cron=*+*+*+*+*").catch(() => {});
   st = d1Json("SELECT status,(SELECT json_extract(detalhes_json,'$.origem') FROM avaliacao_eventos WHERE avaliacao_id=a.id AND tipo='LIBERADA_AUTOMATICAMENTE') AS origem,(SELECT count(*) FROM avaliacao_notificacoes_fila WHERE entidade_id=a.id AND tipo='AV_NOVA') AS fila,(SELECT count(*) FROM avaliacao_notificacoes_fila WHERE entidade_id=a.id AND tipo='AV_NOVA' AND status IN ('ENVIADA','IGNORADA')) AS processadas,(SELECT count(*) FROM avaliacao_notificacoes_fila WHERE entidade_id=a.id AND tipo='AV_NOVA' AND canal_interno='ENTREGUE') AS entregues FROM avaliacoes a WHERE a.id=" + q(sch.body.id));
   if (st.status === "LIBERADA" && st.fila > 0 && st.processadas === st.fila) break;
  }
  console.log("::notice::Cron sem usuários: " + JSON.stringify({segundos: Math.round((Date.now() - started) / 1000), ...st}));
  check("Cron liberou a avaliação agendada sem requisições de usuários", st.status === "LIBERADA" && st.origem === "AUTOMACAO", JSON.stringify(st));
  check("aviso de nova avaliação enfileirado e processado pelo Cron", st.fila >= 1 && st.processadas === st.fila && st.entregues >= 1, JSON.stringify(st));
  const box = await fetch(target + "/api/notifications", {headers: {Cookie: "__Host-ebd_session=" + tokens.aluno}}).then(r => r.json());
  const link = "/avaliacoes/" + sch.body.id;
  const nova = box.items?.find(i => i.tipo === "AV_NOVA" && i.url === link);
  check("aluno recebe 'Nova avaliação disponível' com o texto e o link previstos", !!nova && nova.titulo === "Nova avaliação disponível" && /^Uma nova avaliação de .+ está disponível\. Confira o prazo e participe\.$/.test(nova.mensagem));
  check("aluno de outra classe não recebe o aviso", !((await fetch(target + "/api/notifications", {headers: {Cookie: "__Host-ebd_session=" + tokens.aluno2}}).then(r => r.json())).items ?? []).some(i => i.url === link));
  const run = d1Json("SELECT origem,status,iniciada_em,duracao_ms FROM automacao_execucoes WHERE origem='CRON' AND status<>'IGNORADA' ORDER BY iniciada_em DESC LIMIT 1");
  console.log("::notice::Última execução do Cron: " + JSON.stringify(run));
  check("Cron Trigger executando (última execução há menos de 3 minutos)", !!run && Date.now() - Date.parse(run.iniciada_em) < 180000 && run.status !== "ERRO", JSON.stringify(run));
  const sLive = await call("prof", "GET", S);
  if (sLive.body.situacao === "DISPONIVEL") await call("prof", "POST", S + "/encerrar", {versao: sLive.body.versao, confirmacao: true});
 }
} catch (e) {
 check("execução do teste", false, e?.message ?? String(e));
} finally {
 try { d1Safe(cleanupPath); console.log("Sessões desta execução removidas."); } catch { check("limpeza das sessões desta execução", false, "Expiram em 15 minutos."); }
 finally { rmSync(temp, {recursive: true, force: true}); }
}
if (strict && results.length < 55) check("cobertura mínima de 55 verificações", false, "Algumas verificações foram omitidas.");
const ok = results.filter(Boolean).length;
console.log(`::notice::Permissões em homologação: ${ok}/${results.length} verificações aprovadas.`);
process.exit(ok === results.length ? 0 : 1);
