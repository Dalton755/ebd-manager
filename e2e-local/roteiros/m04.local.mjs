// E2E da Missão 04 (celular 390x844 e desktop), contra o Worker local (wrangler dev) com o D1 local.
const { chromium } = await import(process.env.PW_CORE ?? "playwright-core");
import { mkdirSync } from "node:fs";
import { utcToZonedInput } from "../../src/modules/assessments/timezone.ts";
const BASE = process.env.E2E_BASE ?? "http://localhost:8787", PREVIEW = "https://ebd-manager-d1-preview.rochadalton00.workers.dev";
const OUT = (process.env.E2E_OUT ?? "/tmp/e2e/m04") + "/"; mkdirSync(OUT, { recursive: true });
const tok = n => (n + "T".repeat(43)).slice(0, 43);
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ["--no-sandbox"] });
const log = [], fails = [];
const check = (cond, msg) => { (cond ? log : fails).push((cond ? "OK " : "FALHA ") + msg); };
const studentBodies = [];
async function ctx(who, viewport, timezoneId = "America/Sao_Paulo") {
  const c = await browser.newContext({ viewport, deviceScaleFactor: 2, locale: "pt-BR", timezoneId });
  await c.addCookies([{ name: "__Host-ebd_session", value: tok(who), domain: "localhost", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
  const page = await c.newPage(); page.__vp = viewport;
  page.on("pageerror", e => fails.push(who + " pageerror: " + e.message));
  page.on("console", m => { if (m.type() === "error" && !/bible|passage|Failed to load resource/i.test(m.text())) log.push(who + " console: " + m.text().slice(0, 200)); });
  if (who === "aluno") page.on("response", async r => { if (r.url().includes("/api/avaliacoes")) studentBodies.push(await r.text().catch(() => "")); });
  await c.route("**/api/**", r => r.request().method() === "GET" ? r.continue() : r.continue({ headers: { ...r.request().headers(), origin: PREVIEW } }));
  return page;
}
const mobile = { width: 390, height: 844 }, desktop = { width: 1366, height: 900 };
const shot = async (p, n, full = true) => {
  if (full) {
    const h = await p.evaluate(() => { const m = document.querySelector(".ebd-app-content"); return m ? m.scrollHeight + 200 : 900; });
    await p.setViewportSize({ width: p.viewportSize().width, height: Math.min(Math.max(h, 700), 6000) });
    await p.waitForTimeout(250);
  }
  await p.screenshot({ path: OUT + n + ".png" });
  if (full) await p.setViewportSize(p.__vp);
};
const noOverflow = async (p, name) => check(await p.evaluate(() => { const el = document.querySelector(".ebd-main-scroll"); return document.documentElement.scrollWidth <= window.innerWidth + 1 && (!el || el.scrollWidth <= el.clientWidth + 1); }), "sem rolagem horizontal: " + name);
const api = (p, method, path, data, headers = {}) => p.request.fetch(BASE + path, { method, data, headers: { origin: PREVIEW, ...headers } }).then(async r => ({ status: r.status(), body: await r.json().catch(() => ({})) }));
const later = min => new Date(Date.now() + min * 60000).toISOString();
const MC = { tipo: "MULTIPLA_UMA", enunciado: "Quem construiu a arca? (E2E M04)", alternativas: [{ texto: "Noé construtor", correta: true }, { texto: "Moisés" }], referencia_biblica: "Gênesis 6:14" };
const C1 = "00000000-0000-4000-8000-000000000011", C2 = "00000000-0000-4000-8000-000000000012";
const stamp = Date.now().toString(36);
async function readyViaApi(p, extra = {}, questions = [MC]) {
  const a = await api(p, "POST", "/api/avaliacoes", { classes: [C1], pontuacao_maxima: 10, nota_minima: 6, duracao_minutos: 30, ...extra, titulo: "E2E " + stamp + " " + (extra.titulo ?? "avaliação") });
  if (a.status !== 201) throw new Error("criar: " + JSON.stringify(a.body));
  for (const q of questions) await api(p, "POST", "/api/avaliacoes/" + a.body.id + "/questoes", q);
  return (await api(p, "GET", "/api/avaliacoes/" + a.body.id)).body;
}

let p = await ctx("prof", mobile);
try {
  // 1. Início
  await p.goto(BASE + "/avaliacoes");
  await p.getByRole("link", { name: /Gerenciar avaliações/ }).waitFor();
  check(await p.getByRole("link", { name: /Calendário de avaliações/ }).isVisible(), "menu mostra Calendário de avaliações");
  await shot(p, "01-inicio");

  // 2. Nova avaliação com seções organizadas
  await p.goto(BASE + "/avaliacoes/nova");
  await p.getByRole("heading", { name: "Nova avaliação" }).waitFor();
  for (const s of ["Identificação", "Público", "Disponibilidade", "Regras", "Divulgação dos resultados"]) check(await p.getByRole("heading", { name: s, exact: true }).isVisible(), "seção " + s);
  await p.getByLabel("Título").fill("E2E " + stamp + " Lição 13");
  await p.getByRole("button", { name: "Adultos" }).click();
  await p.getByText(/1 aluno elegível/).waitFor();
  check(true, "contagem de elegíveis atualizada ao escolher a classe");
  await p.getByRole("radio", { name: "Alunos", exact: true }).click();
  check(await p.getByText("Selecione os alunos").isVisible(), "seleção individual de alunos disponível");
  await p.getByRole("checkbox", { name: /João Aluno/ }).check();
  await p.getByText(/1 aluno elegível/).waitFor();
  await p.getByRole("radio", { name: "Classes", exact: true }).click();
  await p.getByLabel("Encerrar em (opcional)").fill(utcToZonedInput(later(60 * 26)));
  await p.getByRole("switch", { name: "Permitir retornar às questões anteriores" }).uncheck({ force: true });
  check(await p.getByText("Configurações que impedirão a publicação").isVisible(), "aviso de regras incompatíveis no formulário");
  await p.getByRole("switch", { name: "Permitir retornar às questões anteriores" }).check({ force: true });
  await p.getByText("Após o encerramento", { exact: true }).click();
  await noOverflow(p, "formulário"); await shot(p, "02-formulario-secoes");
  await p.getByRole("button", { name: "Salvar rascunho" }).click();
  await p.waitForURL(/\/avaliacoes\/[0-9a-f-]{36}$/);
  const draftId = p.url().split("/").pop();
  check(await p.locator('span:text-is("Rascunho"):visible').first().waitFor({ timeout: 10000 }).then(() => true, () => false), "salvo como rascunho");

  // 3. Publicação bloqueada sem questões, com orientação
  await p.getByRole("button", { name: "Publicar" }).click();
  await p.getByText(/pendência impede a publicação/).waitFor();
  check(await p.getByText("A avaliação não tem questões.").isVisible(), "pendência: sem questões");
  check(await p.getByRole("link", { name: /Corrigir/ }).first().isVisible(), "pendência com link Corrigir");
  check(await p.getByRole("button", { name: "Publicar agora" }).isDisabled(), "publicar desabilitado com pendências");
  await noOverflow(p, "publicação com pendências"); await shot(p, "03-publicacao-pendencias");
  // Sem gabarito
  await api(p, "POST", "/api/avaliacoes/" + draftId + "/questoes", { tipo: "MULTIPLA_UMA", enunciado: "Sem gabarito", alternativas: [{ texto: "A" }, { texto: "B" }] });
  await p.getByRole("button", { name: "Verificar novamente" }).click();
  await p.getByText(/sem gabarito válido/).waitFor();
  check(true, "pendência: questão objetiva sem gabarito");
  const qs = (await api(p, "GET", "/api/avaliacoes/" + draftId + "/questoes")).body.questoes;
  await api(p, "PATCH", "/api/avaliacoes/" + draftId + "/questoes/" + qs[0].id, { versao: qs[0].versao, alternativas: [{ texto: "A", correta: true }, { texto: "B" }] });
  await p.getByRole("button", { name: "Verificar novamente" }).click();
  await p.getByText("Nenhuma pendência. Revise o resumo e confirme.").waitFor();
  for (const t of ["Questões", "Pontuação máxima", "Nota mínima", "Alunos", "Classes", "Início", "Encerramento", "Duração", "Tentativas", "Consulta bíblica"]) check(await p.locator("section[aria-labelledby=resumo]").getByText(t, { exact: true }).first().isVisible(), "resumo mostra " + t);
  check(await p.getByRole("button", { name: "Publicar agora" }).isDisabled(), "exige marcar a confirmação explícita");
  await shot(p, "04-publicacao-resumo");
  await p.getByRole("checkbox", { name: /Revisei o resumo/ }).check();
  await p.getByRole("button", { name: "Publicar agora" }).click();
  await p.waitForURL(new RegExp(draftId + "$"));
  await p.locator('span:text-is("Disponível"):visible').first().waitFor();
  check(await p.getByText(/Versão publicada nº 1/).isVisible(), "detalhe mostra versão publicada congelada");
  check(!(await p.getByRole("button", { name: "Editar" }).isVisible()), "publicada não oferece Editar");
  await noOverflow(p, "detalhe publicada"); await shot(p, "05-detalhe-disponivel");

  // 4. Agendar, reagendar, liberar, encerrar e arquivar pela gestão
  const sch = await readyViaApi(p, { titulo: "agendada", modo_liberacao: "AGENDADA", libera_em: later(180), encerra_em: later(60 * 30) });
  check((await api(p, "POST", "/api/avaliacoes/" + sch.id + "/publicar", { versao: sch.versao, confirmacao: true })).status === 200, "agendamento futuro publicado");
  await p.goto(BASE + "/avaliacoes/lista/disponiveis");
  await p.getByRole("tab", { name: /Agendadas/ }).click();
  const card = p.locator("li").filter({ hasText: "E2E " + stamp + " agendada" });
  await card.waitFor();
  check(await card.getByText(/Libera \d/).isVisible(), "card agendado mostra data de liberação");
  await noOverflow(p, "gestão"); await shot(p, "06-gestao-agendadas");
  await card.getByRole("button", { name: "Mais ações" }).click();
  await shot(p, "07-menu-acoes", false);
  await p.getByRole("menuitem", { name: "Reagendar" }).click();
  const newStart = utcToZonedInput(later(240));
  await p.getByLabel(/Liberar em/).fill(newStart);
  await p.getByRole("button", { name: "Salvar" }).click();
  await p.getByText("Agendamento atualizado.").waitFor();
  const afterRes = (await api(p, "GET", "/api/avaliacoes/" + sch.id)).body;
  check(utcToZonedInput(afterRes.libera_em) === newStart, "reagendamento gravado no fuso da igreja");
  await card.getByRole("button", { name: "Liberar agora" }).click();
  await p.getByRole("dialog").getByRole("button", { name: "Liberar agora" }).click();
  await p.getByText("Avaliação liberada.").waitFor();
  await p.getByRole("tab", { name: /Disponíveis/ }).click();
  await card.getByRole("button", { name: "Encerrar" }).click();
  await shot(p, "08-confirmar-encerrar", false);
  await p.getByRole("dialog").getByRole("button", { name: "Encerrar agora" }).click();
  await p.getByText("Avaliação encerrada.").waitFor();
  await p.getByRole("tab", { name: /Encerradas/ }).click();
  await card.getByRole("button", { name: "Arquivar" }).click();
  await p.getByRole("dialog").getByRole("button", { name: "Arquivar" }).click();
  await p.getByText("Avaliação arquivada.").waitFor();
  await p.getByRole("tab", { name: /Arquivadas/ }).click();
  check(await card.isVisible(), "fluxo agendar → reagendar → liberar → encerrar → arquivar");
  const types = (await api(p, "GET", "/api/avaliacoes/" + sch.id + "/eventos")).body.items.map(e => e.tipo);
  check(["PUBLICADA_AGENDADA", "REAGENDADA", "LIBERADA_MANUALMENTE", "ENCERRADA_MANUALMENTE", "ARQUIVADA"].every(t => types.includes(t)), "auditoria registra todas as operações");

  // 5. Cancelamento do agendamento e cancelamento da avaliação
  const un = await readyViaApi(p, { titulo: "cancelar agendamento", modo_liberacao: "AGENDADA", libera_em: later(300) });
  await api(p, "POST", "/api/avaliacoes/" + un.id + "/publicar", { versao: un.versao, confirmacao: true });
  await p.goto(BASE + "/avaliacoes/" + un.id);
  await p.getByRole("button", { name: "Mais ações" }).click();
  await p.getByRole("menuitem", { name: "Cancelar agendamento" }).click();
  await p.getByRole("dialog").getByRole("button", { name: "Cancelar agendamento" }).click();
  await p.getByText(/voltou a ser rascunho/).first().waitFor();
  check(await p.locator('span:text-is("Rascunho"):visible').first().waitFor({ timeout: 10000 }).then(() => true, () => false), "cancelar agendamento devolve a rascunho");
  const ca = await readyViaApi(p, { titulo: "cancelada" });
  await api(p, "POST", "/api/avaliacoes/" + ca.id + "/publicar", { versao: ca.versao, confirmacao: true });
  await p.goto(BASE + "/avaliacoes/" + ca.id);
  await p.getByRole("button", { name: "Mais ações" }).click();
  await p.getByRole("menuitem", { name: "Cancelar avaliação" }).click();
  await p.getByLabel("Motivo (opcional)").fill("Aula remarcada");
  await shot(p, "09-confirmar-cancelamento", false);
  await p.getByRole("dialog").getByRole("button", { name: "Cancelar avaliação" }).click();
  await p.locator('span:text-is("Cancelada"):visible').first().waitFor();
  check(await p.getByText(/Aula remarcada/).first().isVisible(), "cancelamento mostra o motivo");
  await p.locator("#historico").scrollIntoViewIfNeeded();
  check(await p.getByText("Avaliação cancelada", { exact: true }).isVisible(), "histórico mostra o cancelamento");
  await shot(p, "10-detalhe-cancelada");

  // 6. Duplicar
  await p.getByRole("button", { name: "Mais ações" }).click();
  await p.getByRole("menuitem", { name: "Duplicar" }).click();
  await p.getByRole("dialog").getByRole("button", { name: "Duplicar" }).click();
  await p.getByText(/Cópia de E2E/).first().waitFor();
  check(await p.locator('span:text-is("Rascunho"):visible').first().waitFor({ timeout: 10000 }).then(() => true, () => false), "duplicar cria rascunho editável");

  // 7. Datas inválidas bloqueiam a publicação
  const bad = await readyViaApi(p, { titulo: "datas", modo_liberacao: "AGENDADA", libera_em: later(60), encerra_em: later(70), duracao_minutos: 40 });
  await p.goto(BASE + "/avaliacoes/" + bad.id + "/publicar");
  await p.getByText(/menor que a duração/).waitFor();
  check(true, "pendência: janela menor que a duração");

  // 8. Calendário
  await p.goto(BASE + "/avaliacoes/lista/calendario");
  await p.getByRole("grid").waitFor();
  check(await p.getByRole("button", { name: "Próximo mês" }).isVisible(), "calendário navegável");
  await noOverflow(p, "calendário"); await shot(p, "11-calendario");

  // 9. Professor não opera avaliação de classe fora do seu escopo
  const admin = await ctx("admin", mobile);
  const mixed = await readyViaApi(admin, { titulo: "mista", classes: [C1, C2] });
  await p.goto(BASE + "/avaliacoes/" + mixed.id);
  await p.getByText(/Somente leitura/).first().waitFor();
  check(!(await p.getByRole("button", { name: "Publicar" }).isVisible()), "professor sem ações em avaliação mista");
  check((await api(p, "POST", "/api/avaliacoes/" + mixed.id + "/publicar", { versao: mixed.versao, confirmacao: true })).status === 403, "backend recusa publicação pelo professor");
  await admin.context().close();

  // 10. Desktop
  const d = await ctx("prof", desktop);
  await d.goto(BASE + "/avaliacoes/lista/disponiveis"); await d.getByRole("tab", { name: /Ativas/ }).waitFor(); await shot(d, "12-desktop-gestao");
  await d.goto(BASE + "/avaliacoes/lista/calendario"); await d.getByRole("grid").waitFor(); await shot(d, "13-desktop-calendario", false);
  await d.goto(BASE + "/avaliacoes/" + bad.id + "/publicar"); await d.getByText(/pendência/).first().waitFor(); await shot(d, "14-desktop-publicacao", false);
  await d.context().close();

  // 11. Fuso da igreja independe do fuso do aparelho
  const tokyo = await ctx("prof", mobile, "Asia/Tokyo");
  const fixed = "2027-01-10T13:00:00.000Z"; // 10:00 em Brasília, 22:00 em Tóquio
  const tz = await readyViaApi(tokyo, { titulo: "fuso", modo_liberacao: "AGENDADA", libera_em: fixed });
  await tokyo.goto(BASE + "/avaliacoes/" + tz.id + "/editar");
  check(await tokyo.getByLabel(/Liberar em/).inputValue() === "2027-01-10T10:00", "formulário mostra o horário da igreja num aparelho em outro fuso");
  check(await tokyo.getByText(/horário de Brasília \(UTC−3\)/).isVisible(), "fuso indicado no formulário");
  await tokyo.context().close();
  // Agendada de amanhã para o aluno ver em "Próximas"
  const nx = await readyViaApi(p, { titulo: "próxima", modo_liberacao: "AGENDADA", libera_em: later(60 * 20) });
  await api(p, "POST", "/api/avaliacoes/" + nx.id + "/publicar", { versao: nx.versao, confirmacao: true });
} catch (e) {
  fails.push("EXCEÇÃO prof: " + e.message.split("\n")[0]);
  await p.screenshot({ path: OUT + "erro-prof.png" }).catch(() => {});
}

// 12. Aluno: disponíveis, próximas e encerradas, sem gabarito
const s = await ctx("aluno", mobile);
try {
  await s.goto(BASE + "/avaliacoes/lista/disponiveis");
  await s.getByRole("heading", { name: /Disponíveis agora/ }).waitFor();
  for (const h of ["Disponíveis agora", "Próximas", "Encerradas"]) check(await s.getByRole("heading", { name: new RegExp(h) }).isVisible(), "aluno vê seção " + h);
  check(await s.getByText("E2E " + stamp + " Lição 13").isVisible(), "aluno vê a avaliação publicada");
  check(await s.getByText("E2E " + stamp + " próxima").isVisible(), "aluno vê a próxima agendada");
  check(!(await s.getByText("E2E " + stamp + " cancelada").isVisible()), "aluno não vê a cancelada");
  check(await s.getByText("Prof. Ana").first().isVisible(), "card mostra professor");
  await noOverflow(s, "aluno lista"); await shot(s, "15-aluno-lista");
  await s.getByText("E2E " + stamp + " próxima").click();
  await s.getByText(/Disponível a partir de/).waitFor();
  // Comportamento aprovado na Missão 05: antes da liberação não existe botão de início; o ambiente informa que não há tentativa disponível.
  await s.getByText("Não há nova tentativa disponível no momento.").waitFor();
  check(await s.getByRole("button", { name: /Iniciar (avaliação|nova tentativa)/ }).count() === 0, "próxima sem botão de início (Missão 05)");
  check(await s.getByText("Não há nova tentativa disponível no momento.").isVisible(), "próxima informa que não há tentativa disponível (Missão 05)");
  await shot(s, "16-aluno-proxima");
  await s.goto(BASE + "/avaliacoes/lista/calendario"); await s.getByRole("grid").waitFor(); await shot(s, "17-aluno-calendario");
  const leaked = studentBodies.filter(b => /Noé construtor|"correta"|criterios_correcao|questoes_json|resposta_esperada/.test(b));
  check(leaked.length === 0, "nenhuma resposta da API ao aluno contém gabarito (" + studentBodies.length + " respostas)");
} catch (e) {
  fails.push("EXCEÇÃO aluno: " + e.message.split("\n")[0]);
  await s.screenshot({ path: OUT + "erro-aluno.png" }).catch(() => {});
}
await browser.close();
console.log(log.join("\n"));
console.log(fails.length ? "\n" + fails.join("\n") : "\nTODOS OK");
console.log("\n" + log.filter(l => l.startsWith("OK")).length + " OK, " + fails.length + " falhas");
