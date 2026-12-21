import { expect, test } from "@playwright/test";

const demo = process.env.SOUQAK_LOCAL_INVESTOR_DEMO === "1";
const directory = "/investor/demo/directory?lang=en";

test.beforeEach(async ({ page, baseURL }) => {
  const session = await page.request.post("/api/dashboard/session", {
    headers: { Origin: new URL(baseURL!).origin },
  });
  expect(session.status()).toBe(204);
});

if (demo) {
  test("Investor demo Back restores the previous Directory search and category", async ({ page }) => {
    await page.goto(directory);
    const search = page.getByRole("searchbox");
    const perfume = page.getByRole("button", { name: "Perfume", exact: true });
    await search.fill("no-match-fixture");
    await perfume.click();
    await page.getByRole("link", { name: "Compare stores", exact: true }).click();
    await expect(page).toHaveURL(/\/investor\/demo\/comparison\?lang=en$/);
    await page.getByRole("link", { name: "Explore stores", exact: true }).click();
    await expect(search).toHaveValue("");
    await page.goBack();
    await expect(page).toHaveURL(/\/investor\/demo\/comparison\?lang=en$/);
    await page.goBack();
    await expect(search).toHaveValue("no-match-fixture");
    await expect(perfume).toHaveAttribute("aria-pressed", "true");
    expect(page.url()).not.toContain("no-match-fixture");
  });

  test("Investor demo updates document language and direction across navigation", async ({ page }) => {
    await page.goto("/investor/demo/chat?lang=en");
    const root = page.locator("html");
    await expect(root).toHaveAttribute("lang", "en");
    await expect(root).toHaveAttribute("dir", "ltr");
    await page.getByRole("link", { name: "العربية" }).click();
    await expect(root).toHaveAttribute("lang", "ar");
    await expect(root).toHaveAttribute("dir", "rtl");
    await page.goBack();
    await expect(root).toHaveAttribute("lang", "en");
    await expect(root).toHaveAttribute("dir", "ltr");
  });
} else {
  test("Investor demo returns 404 for a fixture session without the local opt-in", async ({ page }) => {
    expect((await page.request.get(directory)).status()).toBe(404);
  });
}
