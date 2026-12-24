// E2E da Missão 08 (celular 390x844 e desktop 1366x900) contra o Worker local (wrangler dev --local --test-scheduled)
// com D1 local. A liberação agendada acontece só pelo disparo do Cron simulado, sem requisições de usuários no meio.
const { chromium } = await import(process.env.PW_CORE ?? "playwright-core");
import { mkdirSync } from "node:fs";
const BASE = process.env.E2E_BASE ?? "http://localhost:8787", PREVIEW = process.env.E2E_ORIGIN ?? BASE;
const OUT = (process.env.E2E_OUT ?? "/tmp/e2e/m08") + "/"; mkdirSync(OUT, { recursive: true });
const C1 = process.env.E2E_C1 ?? "00000000-0000-4000-8000-00000000c001";
const tok = n => (n + "T".repeat(43)).slice(0, 43);
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ["--no-sandbox"] });
const log = [], fails = [];
const check = (cond, msg) => { (cond ? log : fails).push((cond ? "OK " : "FALHA ") + msg); };
const mobile = { width: 390, height: 844 }, desktop = { width: 1366, height: 900 };
async function ctx(who, viewport) {
  const c = await browser.newContext({ viewport, deviceScaleFactor: 2, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  await c.addCookies([{ name: "__Host-ebd_session", value: tok(who), domain: "localhost", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
  const page = await c.newPage(); page.__vp = viewport;
  page.on("pageerror", e => fails.push(who + " pageerror: " + e.message));
  await c.route("**/api/**", r => r.request().method() === "GET" ? r.continue() : r.continue({ headers: { ...r.request().headers(), origin: PREVIEW } }));
  return page;
}
const shot = async (p, n) => {
  const h = await p.evaluate(() => { const m = document.querySelector(".ebd-app-content"); return m ? m.scrollHeight + 200 : 900; });
  await p.setViewportSize({ width: p.viewportSize().width, height: Math.min(Math.max(h, 700), 5000) });
  await p.waitForTimeout(300);
  await p.screenshot({ path: OUT + n + ".png" });
  await p.setViewportSize(p.__vp);
};
const noOverflow = async (p, name) => check(await p.evaluate(() => { const el = document.querySelector(".ebd-main-scroll"); return document.documentElement.scrollWidth <= window.innerWidth + 1 && (!el || el.scrollWidth <= el.clientWidth + 1); }), "sem rolagem horizontal: " + name);
const api = (p, method, path, data) => p.request.fetch(BASE + path, { method, data, headers: { origin: PREVIEW } }).then(async r => ({ status: r.status(), body: await r.json().catch(() => ({})) }));
const stamp = Date.now().toString(36);

try {
  const prof = await ctx("prof", desktop);
  // Avaliação agendada para daqui a 70 segundos.
  const a = await api(prof, "POST", "/api/avaliacoes", { titulo: "E2E M08 " + stamp + " Lição 1", classes: [C1], duracao_minutos: 30, pontuacao_maxima: 10, nota_minima: 6, modo_liberacao: "AGENDADA", libera_em: new Date(Date.now() + 70000).toISOString(), encerra_em: new Date(Date.now() + 240 * 60000).toISOString() });
  if (a.status !== 201) throw new Error("criar: " + JSON.stringify(a.body));
  await api(prof, "POST", "/api/avaliacoes/" + a.body.id + "/questoes", { tipo: "MULTIPLA_UMA", enunciado: "Quem construiu a arca?", alternativas: [{ texto: "Noé", correta: true }, { texto: "Moisés" }] });
  const d = (await api(prof, "GET", "/api/avaliacoes/" + a.body.id)).body;
  const pub = await api(prof, "POST", "/api/avaliacoes/" + d.id + "/publicar", { versao: d.versao, confirmacao: true });
  check(pub.status === 200 && pub.body.situacao === "AGENDADA", "avaliação agendada publicada");
  await prof.close();
  // Ninguém acessa o sistema; o Cron simulado roda depois do horário de liberação.
  await new Promise(r => setTimeout(r, 75000));
  const cron = await (await browser.newContext({ ignoreHTTPSErrors: true })).request.get(BASE + "/cdn-cgi/handler/scheduled?cron=*+*+*+*+*").then(r => r.text());
  check(cron.trim() === "ok", "Cron simulado executado");
  await new Promise(r => setTimeout(r, 2500));

  // Aluno no celular: sino, central, filtro e navegação direta.
  const s = await ctx("aluno", mobile);
  await s.goto(BASE + "/inicio");
  const badge = s.getByRole("button", { name: "Notificações" });
  await badge.waitFor();
  await s.waitForTimeout(1500);
  check(/\d/.test(await badge.innerText()), "sino com contador de não lidas");
  await badge.click();
  await s.getByText("Nova avaliação disponível").first().waitFor();
  check(await s.getByRole("link", { name: "Ver todas" }).isVisible(), "sino leva à central");
  await shot(s, "01-aluno-sino-celular");
  await s.getByRole("link", { name: "Ver todas" }).click();
  await s.getByRole("heading", { name: "Notificações" }).waitFor();
  const item = s.getByRole("button", { name: new RegExp("Uma nova avaliação de E2E M08 " + stamp) });
  await item.waitFor();
  check(await item.isVisible(), "central mostra o aviso com o texto previsto");
  await noOverflow(s, "central celular");
  await shot(s, "02-aluno-central-celular");
  await s.getByRole("tab", { name: /Resultados/ }).click();
  await s.getByText(/Nenhuma notificação nesta categoria/).waitFor();
  check(true, "filtro por categoria sem itens de outra categoria");
  await s.getByRole("tab", { name: /Avaliações/ }).click();
  await item.waitFor();
  await item.click();
  await s.waitForURL(new RegExp("/avaliacoes/" + a.body.id + "$"));
  check(true, "navegação direta para a avaliação a partir do aviso");
  await s.goto(BASE + "/notificacoes/preferencias");
  await s.getByRole("heading", { name: "Preferências de notificação" }).waitFor();
  await s.getByText("Novas avaliações").waitFor();
  check(!(await s.getByText("Correções pendentes").isVisible()), "aluno não vê preferências de professor");
  await noOverflow(s, "preferências celular");
  await shot(s, "03-aluno-preferencias-celular");
  await s.getByRole("button", { name: "Enviar notificação de teste" }).click();
  await s.getByText(/Teste entregue na caixa de notificações/).waitFor();
  check(true, "teste de notificação pela tela de preferências");
  await s.getByRole("switch", { name: /Lembretes de prazo/ }).click();
  await s.getByText("Preferências salvas.").waitFor();
  check(true, "preferência salva");
  await shot(s, "04-aluno-preferencias-teste-celular");
  const home = await api(s, "GET", "/api/avaliacoes/escopo");
  check(home.body.menu.some(m => m.chave === "notificacoes") && !home.body.menu.some(m => m.chave === "automacoes"), "menu do aluno com Notificações e sem Automações");
  await s.close();

  // Administração: diagnóstico e configuração (desktop e celular).
  for (const [vp, name] of [[desktop, "desktop"], [mobile, "celular"]]) {
    const ad = await ctx("admin", vp);
    await ad.goto(BASE + "/avaliacoes/automacoes");
    await ad.getByRole("heading", { name: "Automações e diagnóstico" }).waitFor();
    await ad.getByText("Última execução").waitFor();
    await ad.getByText("Professores podem exportar relatórios").waitFor();
    const txt = await ad.locator("main").innerText().catch(() => ad.locator("body").innerText());
    check(!/PUSH_VAPID|fcm\.googleapis|p256dh/.test(txt), "diagnóstico sem segredos (" + name + ")");
    check(/concluida/i.test(txt), "última execução do Cron concluída (" + name + ")");
    await noOverflow(ad, "automações " + name);
    await shot(ad, "05-admin-automacoes-" + name);
    if (name === "desktop") {
      await ad.goto(BASE + "/avaliacoes");
      await ad.getByText("Automações e diagnóstico").first().waitFor();
      check(await ad.getByText("Notificações", { exact: true }).first().isVisible(), "cartões de Notificações e Automações na página de avaliações");
      await shot(ad, "06-admin-avaliacoes-desktop");
      await ad.goto(BASE + "/avaliacoes/ranking");
      const cfg = ad.getByRole("button", { name: /Configurar/ });
      if (await cfg.waitFor({ timeout: 15000 }).then(() => true).catch(() => false)) {
        await cfg.click();
        await ad.getByText("Usar o tempo como desempate").waitFor();
        check(true, "configuração do ranking com desempate por tempo opcional");
        await shot(ad, "07-admin-ranking-config-desktop");
      } else check(false, "botão de configurar ranking");
      await ad.goto(BASE + "/notificacoes");
      await ad.getByRole("heading", { name: "Notificações" }).waitFor();
      await shot(ad, "08-admin-central-desktop");
    }
    await ad.close();
  }
  // Professor: sem acesso ao diagnóstico.
  const pr = await ctx("prof", mobile);
  const diag = await api(pr, "GET", "/api/avaliacoes/automacoes/diagnostico");
  check(diag.status === 403, "professor sem acesso ao diagnóstico");
  await pr.goto(BASE + "/notificacoes/preferencias");
  await pr.getByText("Correções pendentes", { exact: true }).waitFor();
  check(await pr.getByText("Resumo diário").isVisible(), "professor vê correções e resumo diário");
  await shot(pr, "09-prof-preferencias-celular");
  await pr.close();
} catch (e) {
  fails.push("EXCEÇÃO: " + e.message.split("\n").slice(0, 3).join(" | "));
  for (const c of browser.contexts()) for (const [i, pg] of c.pages().entries()) await pg.screenshot({ path: OUT + "erro-" + i + ".png" }).catch(() => {});
}
await browser.close();
console.log(log.join("\n"));
console.log(fails.length ? fails.join("\n") : "SEM FALHAS");
process.exit(fails.length ? 1 : 0);
