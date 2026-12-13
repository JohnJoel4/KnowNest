import { expect, test } from "@playwright/test";

/**
 * Full user journey against a running app started with ENABLE_MOCK_PROVIDER=1:
 * register → workspace → connect provider → knowledge base → upload → indexed → cited answer → not-found.
 */
test("a business owner builds a knowledge base and gets cited answers", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel(/name/i).first().fill("Maria Rossi");
  await page.getByLabel(/email/i).fill(`e2e${Date.now()}@example.com`);
  await page.getByLabel(/password/i).fill("Password123");
  await page.getByRole("button", { name: /create|sign up|register/i }).click();
  await page.waitForURL("**/app");

  await page.getByRole("button", { name: /new workspace|create/i }).first().click();
  await page.getByLabel(/business name|name/i).first().fill("Bella Pizza");
  await page.getByLabel(/category/i).first().selectOption("restaurant");
  await page.getByRole("button", { name: /^create/i }).last().click();
  await page.waitForURL("**/kb?welcome=1");
  const ws = page.url().split("/w/")[1].split("/")[0];

  await page.goto(`/w/${ws}/settings/providers`);
  await page.getByTestId("key-input-mock").fill("mock-1234567890");
  await page.getByTestId("key-save-mock").click();
  await expect(page.getByTestId("provider-mock")).toContainText("Connected");

  await page.goto(`/w/${ws}/kb`);
  await page.getByRole("button", { name: /new knowledge base|create your first/i }).first().click();
  await page.getByLabel("Name").fill("Handbook");
  await page.getByLabel("Semantic search").selectOption("mock");
  await page.getByRole("button", { name: /^create$/i }).click();
  await page.waitForURL(/\/kb\/[0-9a-f-]{36}$/);

  await page.setInputFiles("input[type=file][multiple]", {
    name: "policies.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Delivery\nWe deliver within 5 km. Delivery costs $3 and is free for orders over $30.\n\n# Hours\nOpen Tuesday to Sunday, 11am to 10pm."),
  });
  await expect(page.locator("li").getByText("Ready", { exact: true })).toBeVisible({ timeout: 30_000 });

  await page.goto(`/w/${ws}/chat`);
  await page.getByTestId("composer").fill("How much does delivery cost?");
  await page.getByTestId("send").click();
  const answer = page.getByTestId("assistant-message").last();
  await expect(answer).toContainText("We deliver within 5 km", { timeout: 20_000 });
  await answer.getByTestId("citation").first().click();
  await expect(page.getByRole("complementary", { name: "Sources" })).toContainText("policies");

  await page.getByTestId("composer").fill("What is the wifi password?");
  await page.getByTestId("send").click();
  await expect(page.getByTestId("assistant-message").last()).toContainText(/couldn't find|Not found/i, { timeout: 20_000 });
});
