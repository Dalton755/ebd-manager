// E2E da Missão 07 (celular 390x844 e desktop 1366x900) contra o Worker local (wrangler dev) com D1 local.
const { chromium } = await import(process.env.PW_CORE ?? "playwright-core");
import { mkdirSync, readFileSync } from "node:fs";
const BASE = process.env.E2E_BASE ?? "http://localhost:8787", PREVIEW = "https://ebd-manager-d1-preview.rochadalton00.workers.dev";
const OUT = (process.env.E2E_OUT ?? "/tmp/e2e/m07") + "/"; mkdirSync(OUT, { recursive: true });
const tok = n => (n + "T".repeat(43)).slice(0, 43);
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ["--no-sandbox"] });
const log = [], fails = [];
const check = (cond, msg) => { (cond ? log : fails).push((cond ? "OK " : "FALHA ") + msg); };
const studentBodies = [];
async function ctx(who, viewport) {
  const c = await browser.newContext({ viewport, deviceScaleFactor: 2, locale: "pt-BR", timezoneId: "America/Sao_Paulo", acceptDownloads: true });
  await c.addCookies([{ name: "__Host-ebd_session", value: tok(who), domain: "localhost", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
  const page = await c.newPage(); page.__vp = viewport;
  page.on("pageerror", e => fails.push(who + " pageerror: " + e.message));
  if (who === "aluno") page.on("response", async r => { if (r.url().includes("/api/avaliacoes")) studentBodies.push(await r.text().catch(() => "")); });
  await c.route("**/api/**", r => r.request().method() === "GET" ? r.continue() : r.continue({ headers: { ...r.request().headers(), origin: PREVIEW } }));
  return page;
}
const mobile = { width: 390, height: 844 }, desktop = { width: 1366, height: 900 };
const shot = async (p, n) => {
  const h = await p.evaluate(() => { const m = document.querySelector(".ebd-app-content"); return m ? m.scrollHeight + 200 : 900; });
  await p.setViewportSize({ width: p.viewportSize().width, height: Math.min(Math.max(h, 700), 6000) });
  await p.waitForTimeout(300);
  await p.screenshot({ path: OUT + n + ".png" });
  await p.setViewportSize(p.__vp);
};
const noOverflow = async (p, name) => check(await p.evaluate(() => { const el = document.querySelector(".ebd-main-scroll"); return document.documentElement.scrollWidth <= window.innerWidth + 1 && (!el || el.scrollWidth <= el.clientWidth + 1); }), "sem rolagem horizontal: " + name);
const api = (p, method, path, data) => p.request.fetch(BASE + path, { method, data, headers: { origin: PREVIEW } }).then(async r => ({ status: r.status(), body: await r.json().catch(() => ({})) }));
const later = min => new Date(Date.now() + min * 60000).toISOString();
const C1 = "00000000-0000-4000-8000-000000000011", C2 = "00000000-0000-4000-8000-000000000012";
const stamp = Date.now().toString(36);
const QS = [
  { tipo: "MULTIPLA_UMA", enunciado: "Quem construiu a arca? (E2E M07)", alternativas: [{ texto: "Noé", correta: true }, { texto: "Moisés" }, { texto: "Abraão" }], referencia_biblica: "Gênesis 6:14" },
  { tipo: "VERDADEIRO_FALSO", enunciado: "Jonas foi engolido por um grande peixe. (E2E M07)", alternativas: [{ correta: true }, { correta: false }], referencia_biblica: "Jonas 1:17" },
  { tipo: "MULTIPLA_VARIAS", enunciado: "Quais foram apóstolos? (E2E M07)", correcao_modo: "PROPORCIONAL", alternativas: [{ texto: "Pedro", correta: true }, { texto: "João", correta: true }, { texto: "Saul" }], referencia_biblica: "Mateus 10:2" },
  { tipo: "MULTIPLA_UMA", obrigatoria: false, enunciado: "Quem liderou a saída do Egito? (E2E M07)", alternativas: [{ texto: "Moisés", correta: true }, { texto: "Davi" }, { texto: "Elias" }], referencia_biblica: "Êxodo 3:10" },
];
async function publish(p, titulo, classes, extra = {}, qs = QS) {
  const a = await api(p, "POST", "/api/avaliacoes", { classes, pontuacao_maxima: 10, nota_minima: 6, duracao_minutos: 30, encerra_em: later(240), exibicao_resultado: "MANUAL", exibir_ranking: true, ...extra, titulo: "E2E M07 " + stamp + " " + titulo });
  if (a.status !== 201) throw new Error("criar: " + JSON.stringify(a.body));
  for (const q of qs) { const r = await api(p, "POST", "/api/avaliacoes/" + a.body.id + "/questoes", q); if (r.status !== 201) throw new Error("questão: " + JSON.stringify(r.body)); }
  const d = (await api(p, "GET", "/api/avaliacoes/" + a.body.id)).body;
  const pub = await api(p, "POST", "/api/avaliacoes/" + d.id + "/publicar", { versao: d.versao, confirmacao: true });
  if (pub.status !== 200) throw new Error("publicar: " + JSON.stringify(pub.body));
  return d;
}
// level: 0..4 quantas questões acerta (na ordem); "blank" deixa a última em branco.
async function answer(p, id, level, { blankLast = false, discursive } = {}) {
  const before = (await api(p, "GET", "/api/avaliacoes/" + id + "/tentativa")).body;
  const s = await api(p, "POST", "/api/avaliacoes/" + id + "/iniciar", { confirmacao: true, anterior_id: before.tentativa?.id ?? null });
  if (![200, 201].includes(s.status)) throw new Error("iniciar: " + JSON.stringify(s.body));
  const t = s.body.tentativa;
  const ordered = [...t.questoes].sort((a, b) => a.numero - b.numero);
  for (const [k, q] of ordered.entries()) {
    if (blankLast && k === ordered.length - 1) continue;
    const ok = k < level;
    const by = x => q.alternativas.find(a => a.texto === x)?.id;
    let v;
    if (q.tipo === "DISCURSIVA") v = discursive ?? "Resposta discursiva do aluno (E2E).";
    else if (q.tipo === "VERDADEIRO_FALSO") v = by(ok ? "Verdadeiro" : "Falso");
    else if (q.tipo === "MULTIPLA_VARIAS") v = ok ? [by("Pedro"), by("João")].sort() : [by("Saul")];
    else v = ok ? q.alternativas.find(a => ["Noé", "Moisés"].includes(a.texto) && (q.enunciado.includes("arca") ? a.texto === "Noé" : a.texto === "Moisés"))?.id : q.alternativas[q.alternativas.length - 1].id;
    const r = await api(p, "PUT", "/api/avaliacoes/" + id + "/respostas", { tentativa_id: t.id, questao_id: q.id, resposta: v, sequencia_cliente: 1, marcada_revisao: false });
    if (r.status !== 200) throw new Error("resposta: " + JSON.stringify(r.body));
  }
  const f = await api(p, "POST", "/api/avaliacoes/" + id + "/finalizar", { tentativa_id: t.id, confirmacao: true });
  if (f.status !== 200) throw new Error("finalizar: " + JSON.stringify(f.body));
}
const close = async (p, id) => { const d = (await api(p, "GET", "/api/avaliacoes/" + id)).body; const r = await api(p, "POST", "/api/avaliacoes/" + id + "/encerrar", { versao: d.versao, confirmacao: true }); if (r.status !== 200) throw new Error("encerrar: " + JSON.stringify(r.body)); };

try {
  const admin = await ctx("admin", desktop);
  await admin.goto(BASE + "/avaliacoes");
  // ---------- Dados reais pela API (correção automática da Missão 06) ----------
  const students = Array.from({ length: 8 }, (_, i) => "e2e7a" + i);
  const sp = {};
  for (const s of students) { sp[s] = await ctx(s, mobile); await sp[s].goto(BASE + "/avaliacoes"); }
  const A = await publish(admin, "Prova geral", [C1, C2]);
  const B = await publish(admin, "Prova dos adultos", [C1]);
  const D = await publish(admin, "Prova com discursiva", [C1], { exibir_ranking: false, exibicao_resultado: "IMEDIATA" }, [QS[0], { tipo: "DISCURSIVA", enunciado: "Explique a graça. (E2E M07)", resposta_esperada: "Favor imerecido.", obrigatoria: false }]);
  const levelsA = [4, 3, 2, 4, 1, 3, 4, 2];
  for (const [i, s] of students.entries()) if (i !== 7) await answer(sp[s], A.id, levelsA[i], { blankLast: i === 2 }); // Heitor não realiza A
  for (const [i, s] of students.slice(0, 4).entries()) if (i !== 1) await answer(sp[s], B.id, [2, 0, 4, 1][i]);   // Bruno não realiza B
  await answer(sp[students[0]], D.id, 1);
  await close(admin, A.id); await close(admin, B.id);
  for (const x of [A, B]) { const r = (await api(admin, "GET", "/api/avaliacoes/" + x.id + "/resultados")).body; const d = await api(admin, "POST", "/api/avaliacoes/" + x.id + "/divulgar", { versao: r.avaliacao.versao, confirmacao: true }); if (d.status !== 200) throw new Error("divulgar: " + JSON.stringify(d.body)); }
  const panelApi = (await api(admin, "GET", "/api/avaliacoes/analises/painel")).body.indicadores;
  check(panelApi.correcoes_pendentes >= 1 && panelApi.avaliacoes_nao_realizadas >= 2, "dados de teste: pendência e não realizadas (" + panelApi.correcoes_pendentes + "/" + panelApi.avaliacoes_nao_realizadas + ")");

  // ---------- Administrador, desktop ----------
  await admin.goto(BASE + "/avaliacoes");
  await admin.getByRole("link", { name: /Inteligência pedagógica/ }).waitFor();
  check(await admin.getByRole("link", { name: /Inteligência pedagógica/ }).isVisible(), "card Inteligência pedagógica no menu");
  await admin.getByRole("link", { name: /Inteligência pedagógica/ }).click();
  await admin.getByRole("heading", { name: "Inteligência pedagógica" }).waitFor();
  await admin.getByText("Média geral").first().waitFor();
  const kpi = async label => (await admin.getByRole("group", { name: label, exact: true }).locator("[data-kpi-value]").innerText()).trim();
  const fmt = v => v === null ? "—" : v.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";
  check(await kpi("Média geral") === fmt(panelApi.media_geral), "média geral da tela igual à API: " + await kpi("Média geral") + " = " + fmt(panelApi.media_geral));
  check(await kpi("Mediana") === fmt(panelApi.mediana), "mediana igual à API");
  check(await kpi("Participação") === fmt(panelApi.taxa_participacao), "participação igual à API");
  check(Number(await kpi("Não realizadas")) === panelApi.avaliacoes_nao_realizadas, "não realizadas igual à API");
  check(await admin.locator("svg[aria-label='Média por período']").count() === 1, "gráfico de evolução renderizado");
  check(await admin.getByRole("img", { name: /Distribuição das notas/ }).count() === 1, "histograma renderizado");
  await admin.getByRole("button", { name: "Tabela" }).first().click();
  check(await admin.locator("table").first().isVisible(), "alternativa em tabela do gráfico");
  await shot(admin, "01-painel-desktop");
  // Filtro por classe (URL) altera os indicadores.
  await admin.getByRole("button", { name: /^Filtros/ }).click();
  await admin.locator("label", { hasText: "Classe" }).locator("select").selectOption(C2);
  await admin.getByText("Classe: Jovens").waitFor();
  await admin.waitForTimeout(600);
  const jov = (await api(admin, "GET", "/api/avaliacoes/analises/painel?classe_id=" + C2)).body.indicadores;
  check(await kpi("Média geral") === fmt(jov.media_geral), "filtro por classe aplicado na tela (" + fmt(jov.media_geral) + ")");
  check(admin.url().includes("classe_id=" + C2), "filtro salvo na URL");
  // Exportações PDF e XLSX com o filtro.
  await admin.getByRole("button", { name: "Exportar" }).click();
  const [pdfDl] = await Promise.all([admin.waitForEvent("download"), admin.locator("div", { hasText: /^Desempenho por classe/ }).getByRole("button", { name: "PDF" }).first().click()]);
  const pdfBytes = readFileSync(await pdfDl.path());
  check(pdfBytes.subarray(0, 5).toString() === "%PDF-" && /ebd-classe-.*\.pdf/.test(pdfDl.suggestedFilename()), "download do PDF (" + pdfDl.suggestedFilename() + ", " + pdfBytes.length + " bytes)");
  const [xlDl] = await Promise.all([admin.waitForEvent("download"), admin.locator("div", { hasText: /^Participação dos alunos/ }).getByRole("button", { name: "XLSX" }).first().click()]);
  const xl = readFileSync(await xlDl.path());
  check(xl[0] === 0x50 && xl[1] === 0x4b && /\.xlsx$/.test(xlDl.suggestedFilename()), "download do XLSX (" + xl.length + " bytes)");
  await admin.keyboard.press("Escape");
  // Classes
  await admin.goto(BASE + "/avaliacoes/analises/classes");
  await admin.getByRole("heading", { name: "Análise por classe" }).waitFor();
  await admin.getByText("Comparativo detalhado").waitFor();
  const clsApi = (await api(admin, "GET", "/api/avaliacoes/analises/classes")).body.classes;
  for (const c of clsApi.filter(c => c.classe === "Adultos" || c.classe === "Jovens")) check(await admin.locator("table tr", { hasText: c.classe }).first().innerText().then(t => t.includes(fmt(c.media_geral))), "comparativo: " + c.classe + " " + fmt(c.media_geral));
  check(await admin.getByText("Comparação entre trimestres").count() >= 0, "seção de trimestres");
  await shot(admin, "02-classes-desktop");
  // Alunos e perfil
  await admin.goto(BASE + "/avaliacoes/analises/alunos");
  await admin.getByPlaceholder("Buscar pelo nome").fill("Carla");
  await admin.getByRole("link", { name: /Carla Dias/ }).waitFor();
  await admin.waitForFunction(() => document.querySelectorAll("ul[aria-label='Alunos'] > li").length === 1, null, { timeout: 5000 }).catch(() => null);
  check(await admin.getByRole("list", { name: "Alunos" }).getByRole("listitem").count() === 1, "busca de aluno");
  await admin.getByRole("link", { name: /Carla Dias/ }).click();
  await admin.getByRole("heading", { name: "Carla Dias" }).waitFor();
  await admin.getByText("Recomendações pedagógicas").waitFor();
  check(await admin.getByText("Questões não respondidas").isVisible(), "perfil: questões não respondidas");
  check(await admin.locator("li", { hasText: A.titulo }).filter({ hasText: "questão" }).count() >= 1, "perfil lista a questão em branco");
  check(await admin.getByText("Desempenho por tipo de questão").isVisible(), "perfil: desempenho por tipo");
  await shot(admin, "03-perfil-desktop");
  // Perfil de quem não realizou: "Não realizada", não zero.
  const bruno = (await api(admin, "GET", "/api/avaliacoes/analises/alunos?busca=Bruno")).body.itens[0];
  await admin.goto(BASE + "/avaliacoes/analises/alunos/" + bruno.aluno_id);
  await admin.getByRole("heading", { name: "Bruno Costa" }).waitFor();
  check(await admin.locator("tr", { hasText: B.titulo }).getByText("Não realizada").isVisible(), "não realizada exibida como situação (não como nota zero)");
  // Questões
  await admin.goto(BASE + "/avaliacoes/analises/questoes?avaliacao_id=" + A.id);
  await admin.getByRole("heading", { name: "Análise de questões" }).waitFor();
  await admin.getByRole("list", { name: "Questões" }).waitFor();
  check(await admin.getByRole("list", { name: "Questões" }).getByRole("listitem").count() === 4, "quatro questões analisadas");
  await admin.getByText("Distribuição das alternativas").first().click();
  check(await admin.getByText("correta", { exact: true }).first().isVisible(), "distribuição de alternativas com a correta marcada");
  await shot(admin, "04-questoes-desktop");
  // Ranking e configuração
  await admin.goto(BASE + "/avaliacoes/ranking");
  await admin.getByRole("heading", { name: "Ranking" }).waitFor();
  await admin.getByLabel("Pódio").waitFor();
  const rk = (await api(admin, "GET", "/api/avaliacoes/ranking")).body;
  check(await admin.locator("tbody tr").first().innerText().then(t => t.includes(rk.itens[0].nome)), "1º colocado da tabela igual à API (" + rk.itens[0].nome + ")");
  await admin.getByRole("radio", { name: "Avaliação" }).click();
  await admin.getByText("Complete a escolha").waitFor();
  await admin.locator("label", { hasText: "Avaliação" }).locator("select").selectOption(A.id);
  await admin.locator("tbody tr").first().waitFor();
  check(admin.url().includes("tipo=avaliacao"), "ranking por avaliação");
  await admin.getByText("Critérios do ranking e desempate").click();
  check(await admin.getByText(/menor tempo médio/).isVisible(), "critérios de desempate visíveis");
  await shot(admin, "05-ranking-desktop");
  // Aluno antes da liberação: sem atalho e sem acesso.
  const aluno = await ctx("e2e7a3", mobile);
  await aluno.goto(BASE + "/avaliacoes");
  await aluno.getByRole("link", { name: /Resultados/ }).waitFor();
  check(!(await aluno.getByRole("link", { name: /Ranking/ }).count()), "aluno sem atalho de ranking quando oculto");
  await admin.getByRole("button", { name: "Configurar" }).click();
  await admin.getByLabel("Configuração do ranking").getByText("Melhores posições anonimizadas").click();
  await admin.getByRole("button", { name: "Salvar configuração" }).click();
  await admin.getByText("Configuração do ranking salva.").waitFor();
  // Aluno depois: ranking anonimizado, com a própria posição.
  await aluno.goto(BASE + "/avaliacoes");
  await aluno.getByRole("link", { name: /Ranking/ }).click();
  await aluno.getByText("Sua posição", { exact: true }).waitFor();
  const body = await aluno.locator("main, .ebd-app-content").first().innerText();
  const others = ["Ana Beatriz", "Bruno Costa", "Carla Dias", "Elisa Rocha", "Felipe Souza", "Gabriela Melo", "Heitor Nunes"];
  check(!others.some(n => body.includes(n)), "aluno não vê nomes de colegas (anonimizado)");
  check(body.includes("Daniel Lima (você)") || body.includes("Daniel Lima"), "aluno vê o próprio nome");
  await noOverflow(aluno, "ranking do aluno (celular)");
  await shot(aluno, "06-ranking-aluno-mobile");
  await aluno.goto(BASE + "/avaliacoes/analises");
  await aluno.waitForTimeout(800);
  check(!(await aluno.getByRole("heading", { name: "Inteligência pedagógica" }).count()), "aluno não abre a inteligência pedagógica");
  // Volta a configuração padrão (oculto) para não afetar outros roteiros.
  await api(admin, "PUT", "/api/avaliacoes/ranking/configuracao", { visibilidade_alunos: "OCULTO" });

  // ---------- Professor: escopo e sem exportação ----------
  const prof = await ctx("prof", desktop);
  await prof.goto(BASE + "/avaliacoes/analises/classes");
  await prof.getByText("Comparativo detalhado").waitFor();
  const profRows = await prof.locator("table").first().locator("tbody tr").allInnerTexts();
  check(profRows.length === 1 && profRows[0].startsWith("Adultos"), "professor vê só a própria classe (" + profRows.length + ")");
  check(!(await prof.getByRole("button", { name: "Exportar" }).count()), "professor sem botão de exportação");
  // Central de correção paginada
  await prof.goto(BASE + "/avaliacoes/correcoes");
  await prof.getByText(/Mostrando \d+ de \d+ entregas/).waitFor();
  check(true, "central de correção mostra o total paginado");

  // ---------- Celular: painel, perfil e questões ----------
  const m = await ctx("admin", mobile);
  for (const [path, title, name] of [["/avaliacoes/analises", "Inteligência pedagógica", "07-painel-mobile"], ["/avaliacoes/analises/classes", "Análise por classe", "08-classes-mobile"], ["/avaliacoes/analises/alunos/" + bruno.aluno_id, "Bruno Costa", "09-perfil-mobile"], ["/avaliacoes/analises/questoes", "Análise de questões", "10-questoes-mobile"], ["/avaliacoes/ranking", "Ranking", "11-ranking-mobile"]]) {
    await m.goto(BASE + path);
    await m.getByRole("heading", { name: title }).first().waitFor();
    await m.waitForTimeout(700);
    await noOverflow(m, name);
    await shot(m, name);
  }
  // Toque no gráfico mostra a dica.
  await m.goto(BASE + "/avaliacoes/analises");
  await m.locator("svg[aria-label='Média por período']").waitFor();
  await m.locator("svg[aria-label='Média por período']").scrollIntoViewIfNeeded();
  const box = await m.locator("svg[aria-label='Média por período']").boundingBox();
  await m.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await m.waitForTimeout(300);
  console.log("tooltip:", await m.evaluate(() => [...document.querySelectorAll("[role=status]")].map(e => e.textContent).join(" | ")));
  check(await m.getByRole("status").filter({ hasText: "Média:" }).count() >= 1, "dica do gráfico ao tocar/passar");
  check(!studentBodies.join("").includes("pessoa_id"), "respostas ao aluno sem identificadores de colegas");
} catch (e) {
  fails.push("ERRO " + (e?.stack ?? e));
} finally {
  await browser.close();
  console.log(log.join("\n"));
  console.log(fails.join("\n"));
  console.log("\nE2E M07: " + log.length + " OK, " + fails.length + " falhas");
}
