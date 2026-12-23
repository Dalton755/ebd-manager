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
