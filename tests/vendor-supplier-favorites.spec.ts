import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function reopenDirectory(page: Page) {
  await page.evaluate(() =>
    window.dispatchEvent(new Event("souqak-session-returned")),
  );
}

for (const lang of ["en", "ar"] as const) {
  test(`Vendor supplier favorites stay in the authorized directory (${lang})`, async ({
    page,
  }, info) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/vendor/home?tab=suppliers");
    const home = page.getByTestId("vendor-home");
    await expect(home).toBeVisible();
    if ((await page.locator("html").getAttribute("lang")) !== lang) {
      await page.getByTestId("language").click();
    }
    await expect(home).toHaveAttribute("lang", lang);
    const favoriteLabel = lang === "ar" ? /^المفضلة · / : /^Favorite · /;
    const favorites = home.getByRole("button", { name: favoriteLabel });
    const card = home.getByRole("article").first();
    const favorite = card.getByRole("button", { name: favoriteLabel });
    await expect(favorite).toHaveAttribute("aria-pressed", "false");
    const writes: string[] = [];
    page.on("request", (request) => {
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method()))
        writes.push(request.url());
    });
    const storage = () =>
      page.evaluate(() => [
        Object.entries(localStorage),
        Object.entries(sessionStorage),
      ]);
    const before = await storage();
    await favorite.press("Space");
    await expect(favorite).toBeFocused();
    await expect(favorite).toHaveAttribute("aria-pressed", "true");
    await expect(favorites.nth(1)).toHaveAttribute("aria-pressed", "false");
    const search = page.getByTestId("supplier-search");
    await search.fill("no-synthetic-supplier-matches");
    await expect(favorites).toHaveCount(0);
    await search.clear();
    await expect(favorite).toHaveAttribute("aria-pressed", "true");
    const profile = card.getByTestId("view-profile");
    await profile.press("Enter");
    const dialog = page.getByRole("dialog");
    const profileFavorite = dialog.getByRole("button", { name: favoriteLabel });
    await expect(profileFavorite).toHaveAttribute("aria-pressed", "true");
    await profileFavorite.press("Space");
    await expect(profileFavorite).toHaveAttribute("aria-pressed", "false");
    expect(
      await profileFavorite.evaluate(
        (button) => button.getBoundingClientRect().height,
      ),
    ).toBeGreaterThanOrEqual(44);
    await page.keyboard.press("Escape");
    await expect(profile).toBeFocused();
    await expect(favorite).toHaveAttribute("aria-pressed", "false");
    await favorite.click();
    expect(await storage()).toEqual(before);
    expect(writes).toEqual([]);
    expect(
      await new AxeBuilder({ page })
        .include('[data-testid="vendor-home"]')
        .analyze()
        .then((result) => result.violations),
    ).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({ path: info.outputPath("favorites.png") });

    await reopenDirectory(page);
    await expect(favorite).toHaveAttribute("aria-pressed", "true");
    const replies: Array<(status: number) => void> = [];
    await page.route("**/api/dashboard", async (route) => {
      if (route.request().postDataJSON().action !== "vendor.suppliers.read")
        return route.continue();
      const response = await route.fetch();
      const status = await new Promise<number>((resolve) =>
        replies.push(resolve),
      );
      if (status === 200) return route.fulfill({ response });
      await route.fulfill({ status, json: { error: "unavailable" } });
    });
    await reopenDirectory(page);
    await expect.poll(() => replies.length).toBe(1);
    await expect(favorites).toHaveCount(0);
    await reopenDirectory(page);
    await expect.poll(() => replies.length).toBe(2);
    replies[1](404);
    await expect(home.getByRole("alert")).toBeVisible();
    replies[0](200);
    await expect(favorites).toHaveCount(0);
    await page.unrouteAll({ behavior: "wait" });
    await expect(home.getByRole("alert")).toBeVisible();
    await home
      .getByRole("button", {
        name: lang === "ar" ? "إعادة المحاولة" : "Try again",
      })
      .click();
    await expect(favorite).toHaveAttribute("aria-pressed", "false");
    await favorite.click();
    await page.reload();
    await expect(favorites.first()).toHaveAttribute("aria-pressed", "false");
    expect(errors).toEqual([]);
  });
}
