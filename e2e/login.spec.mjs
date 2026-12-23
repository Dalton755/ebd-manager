import { test, expect } from "@playwright/test";

test("Tela de login disponivel", async ({ page }) => {
  await page.goto("/login");
  await expect(
    page.getByRole("heading", { name: "EBD Manager" })
  ).toBeVisible();

  await expect(
    page.getByRole("button", { name: /Continuar com Google/ })
  ).toBeVisible();
});

test("Formulario de login por senha", async ({ page }) => {
  await page.goto("/login");

  await page.getByRole("button", {
    name: /Entrar com e-mail e senha/
  }).click();

  await expect(page.locator('input[type="email"]')).toBeVisible();
  await expect(page.locator('input[type="password"]')).toBeVisible();

  await page.getByRole("button", {
    name: "Mostrar senha", exact: true
  }).click();

  await expect(page.getByPlaceholder("********")).toHaveAttribute("type", "text");
});

test("Avaliacoes protegidas sem sessao", async ({ page }) => {
  await page.goto("/avaliacoes");
  await expect(page).toHaveURL(/\/login(?:[?#].*)?$/);
});

test("Login sem rolagem horizontal", async ({ page }) => {
  await page.goto("/login");

  await expect(
    page.getByRole("heading", { name: "EBD Manager" })
  ).toBeVisible();

  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth > window.innerWidth + 1
  );

  expect(overflow).toBe(false);
});
