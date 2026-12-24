import { chromium, devices } from "playwright";
import assert from "node:assert/strict";

export async function runAuthenticatedTests({ origin, tokens, check }) {
  const browser = await chromium.launch({ headless: true });

  const profiles = {
    admin: "ADMIN",
    super: "SUPERINTENDENTE",
    prof: "PROFESSOR",
    aluno: "ALUNO",
    aluno2: "ALUNO",
    adminB: "ADMIN"
  };

  try {
    for (const device of ["Desktop Chrome", "Pixel 7"]) {
      for (const [who, perfil] of Object.entries(profiles)) {
        const context = await browser.newContext({
          ...devices[device],
          baseURL: origin
        });

        try {
          await context.addCookies([{
            name: "__Host-ebd_session",
            value: tokens[who],
            url: origin,
            secure: true,
            httpOnly: true,
            sameSite: "Lax"
          }]);

          const page = await context.newPage();

          const response = await context.request.get(
            "/api/auth/profile"
          );

          assert.equal(response.status(), 200);

          const profile = await response.json();
          assert.equal(profile.pessoa.perfil, perfil);

          await page.goto("/avaliacoes");

          const menu = page.getByRole("navigation", {
            name: "Menu de avaliações"
          });

          await menu.waitFor({
            state: "visible",
            timeout: 30000
          });

          const create = menu.locator(
            'a[href="/avaliacoes/nova"]'
          );

          if (perfil === "ALUNO") {
            assert.equal(await create.count(), 0);
          } else {
            assert.equal(await create.count(), 1);
            assert.ok(await create.isVisible());
          }

          check(`Playwright ${device} ${who}: menu e perfil`, true);

          if (who === "prof") {
            let createdAssessmentId = null;
            try {
              if (device === "Pixel 7") {
                const modal = page.getByRole("dialog", {
                  name: "Instale o EBD Manager"
                });

                await modal.waitFor({
                  state: "visible",
                  timeout: 15000
                });

                await modal.getByRole("button", {
                  name: "Agora não",
                  exact: true
                }).last().click();

                await modal.waitFor({
                  state: "hidden"
                });

                check("Playwright mobile: modal de instalacao dispensado", true);
              }

              await create.click();

              const title = page.getByPlaceholder(
                "Ex.: Avaliação da Lição 13"
              );

              await title.waitFor({state: "visible"});
              await title.fill("Avaliacao automatizada E2E");

              await page.getByRole("radio", {
                name: "Todas as classes",
                exact: true
              }).click();

              const numbers = page.locator(
                '#regras input[type="number"]'
              );

              assert.equal(await numbers.count(), 4);

              await numbers.nth(0).fill("30");
              await numbers.nth(1).fill("1");
              await numbers.nth(2).fill("100");
              await numbers.nth(3).fill("70");

              assert.equal(await numbers.nth(0).inputValue(), "30");
              assert.equal(await numbers.nth(1).inputValue(), "1");
              assert.equal(await numbers.nth(2).inputValue(), "100");
              assert.equal(await numbers.nth(3).inputValue(), "70");

              check(`Playwright ${device}: configuracao da avaliacao`, true);

              await numbers.nth(3).fill("101");

              await page.getByText(
                "A nota mínima não pode superar a pontuação máxima.",
                {exact: true}
              ).waitFor({state: "visible"});

              check(`Playwright ${device}: validacao da nota minima`, true);

              await numbers.nth(3).fill("70");

              await page.getByRole("radio", {
                name: "Agendar liberação",
                exact: true
              }).click();

              assert.equal(
                await page.locator('input[type="datetime-local"]').count(),
                2
              );

              check(`Playwright ${device}: configuracao de agendamento`, true);

              await page.getByRole("radio", {
                name: "Liberar ao publicar",
                exact: true
              }).click();

              const uniqueTitle = `E2E ${device} ${Date.now()}`;

              await title.fill(uniqueTitle);

              await page.getByRole("button", {
                name: "Salvar rascunho",
                exact: true
              }).click();

              await page.waitForURL(
                /\/avaliacoes\/[0-9a-f-]{36}$/,
                {timeout: 30000}
              );

              const assessmentId = new URL(page.url())
                .pathname.split("/").pop();

              createdAssessmentId = assessmentId;
              const endpoint = `/api/avaliacoes/${assessmentId}`;

              const saved = await context.request.get(endpoint);

              assert.equal(saved.status(), 200);

              const data = await saved.json();

              assert.equal(data.titulo, uniqueTitle);
              assert.equal(data.duracao_minutos, 30);
              assert.equal(data.tentativas_max, 1);
              assert.equal(data.pontuacao_maxima, 100);
              assert.equal(data.nota_minima, 70);
              assert.equal(data.situacao, "RASCUNHO");

              check(`Playwright ${device}: rascunho persistido`, true);

              await page.reload();

              await page.getByText(uniqueTitle, {
                exact: true
              }).first().waitFor({
                state: "visible",
                timeout: 30000
              });

              check(`Playwright ${device}: persistencia apos recarregar`, true);

              await page.getByRole("button", {
                name: "Mais ações",
                exact: true
              }).click();

              await page.getByRole("menuitem", {
                name: "Editar",
                exact: true
              }).click();

              const editTitle = page.getByPlaceholder(
                "Ex.: Avaliação da Lição 13"
              );

              await editTitle.waitFor({state: "visible"});

              assert.equal(
                await editTitle.inputValue(),
                uniqueTitle
              );

              const updatedTitle = uniqueTitle + " EDITADA";

              await editTitle.fill(updatedTitle);

              await page.getByRole("button", {
                name: "Salvar alterações",
                exact: true
              }).click();

              await page.waitForURL(
                url => url.pathname === "/avaliacoes/" + assessmentId
              );

              const updated = await context.request.get(endpoint);

              assert.equal(updated.status(), 200);

              const updatedData = await updated.json();

              assert.equal(updatedData.titulo, updatedTitle);
              assert.equal(updatedData.duracao_minutos, 30);
              assert.equal(updatedData.pontuacao_maxima, 100);
              assert.ok(updatedData.versao > data.versao);

              check(`Playwright ${device}: edicao persistida`, true);

              await page.getByRole("button", {
                name: "Publicar",
                exact: true
              }).click();

              await page.getByRole("heading", {
                name: /pendência.*publicação/
              }).waitFor({state: "visible"});

              check(`Playwright ${device}: bloqueio de publicacao incompleta`, true);

              await page.goto(`/avaliacoes/${assessmentId}`);

              await page.getByRole("link", {
                name: "Adicionar questão",
                exact: true
              }).click();

              const question = page.getByPlaceholder("Digite a pergunta");

              await question.waitFor({state: "visible"});
              await question.fill("Questao ficticia de teste E2E");

              const alternatives = page.getByRole("textbox", {
                name: /Texto da alternativa/
              });

              await alternatives.first().waitFor({state: "visible"});

              const count = await alternatives.count();
              assert.ok(count >= 2);

              for (let i = 0; i < count; i++) {
                await alternatives.nth(i).fill(
                  `Alternativa ficticia ${i + 1}`
                );
              }

              const correct = page.getByRole("radio", {
                name: "Marcar alternativa A como correta"
              });

              if (await correct.getAttribute("aria-checked") !== "true") {
                await correct.click();
              }

              const points = page.locator('input[type="number"]');

              await points.waitFor({state: "visible"});
              assert.equal(await points.count(), 1);

              if (await points.isEnabled()) {
                await points.fill("100");
              }

              await page.getByRole("button", {
                name: "Salvar questão",
                exact: true
              }).click();

              await page.waitForURL(
                url => url.pathname === "/avaliacoes/" + assessmentId
              );

              await page.getByText("Questao ficticia de teste E2E", {
                exact: true
              }).first().waitFor({state: "visible"});

              check(`Playwright ${device}: cadastro de questao`, true);

              await page.getByRole("button", {
                name: "Publicar",
                exact: true
              }).click();

              await page.getByText(
                "Nenhuma pendência. Revise o resumo e confirme.",
                {exact: true}
              ).waitFor({state: "visible"});

              await page.getByRole("checkbox", {
                name: /Revisei o resumo/
              }).check();

              await page.getByRole("button", {
                name: "Publicar agora",
                exact: true
              }).click();

              await page.waitForURL(
                url => url.pathname === "/avaliacoes/" + assessmentId
              );

              const live = await context.request.get(endpoint);
              assert.equal(live.status(), 200);

              const liveData = await live.json();
              assert.equal(liveData.situacao, "DISPONIVEL");

              check(`Playwright ${device}: publicacao efetiva`, true);

              const student = await browser.newContext({
                ...devices[device],
                baseURL: origin
              });

              try {
                await student.addCookies([{
                  name: "__Host-ebd_session",
                  value: tokens.aluno,
                  url: origin,
                  secure: true,
                  httpOnly: true,
                  sameSite: "Lax"
                }]);

                const visible = await student.request.get(endpoint);
                assert.equal(visible.status(), 200);

                const studentData = await visible.json();
                assert.equal(studentData.situacao, "DISPONIVEL");

                const forbidden = await student.request.get(
                  endpoint + "/previa?gabarito=1"
                );

                assert.equal(forbidden.status(), 403);

                const studentPage = await student.newPage();

                await studentPage.goto(`/avaliacoes/${assessmentId}`);

                await studentPage.getByRole("heading", {
                  name: updatedTitle,
                  exact: true
                }).waitFor({state: "visible"});

                check(`Playwright ${device}: acesso do aluno`, true);
                check(`Playwright ${device}: protecao do gabarito`, true);

              } finally {
                await student.close();
              }

              await page.getByRole("button", {
                name: "Encerrar",
                exact: true
              }).click();

              await page.getByRole("dialog").getByRole("button", {
                name: "Encerrar agora",
                exact: true
              }).click();

              await page.getByRole("dialog").waitFor({
                state: "hidden"
              });

              const closed = await context.request.get(endpoint);
              assert.equal(closed.status(), 200);
              assert.equal((await closed.json()).situacao, "ENCERRADA");

              check(`Playwright ${device}: encerramento efetivo`, true);

            } catch (error) {
              console.error("DIAGNOSTICO FORMULARIO:", device);
              console.error("Tipo:", error.name);
              console.error("Detalhes:", error.message);
              console.error("Pagina:", new URL(page.url()).pathname);
              check(`Playwright ${device}: formulario de avaliacao`, false);
            } finally {
              if (createdAssessmentId) {
                try {
                  const endpoint = `/api/avaliacoes/${createdAssessmentId}`;

                  const current = await context.request.get(endpoint);
                  assert.equal(current.status(), 200);

                  const record = await current.json();

                  const archived = await context.request.post(
                    endpoint + "/arquivar",
                    {
                      headers: {Origin: origin},
                      data: {versao: record.versao}
                    }
                  );

                  assert.equal(archived.status(), 200);

                  const result = await archived.json();
                  assert.equal(result.status, "ARQUIVADA");

                  check(`Playwright ${device}: arquivamento automatico`, true);
                } catch (error) {
                  console.error("Falha no arquivamento:", error.message);
                  check(`Playwright ${device}: arquivamento automatico`, false);
                }
              }
            }
          }

        } catch {
          check(`Playwright ${device} ${who}: menu e perfil`, false);
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
}
