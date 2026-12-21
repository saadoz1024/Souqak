import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const lang of ["ar", "en"] as const) {
  const ar = lang === "ar";
  const title = ar ? "اختر اللغة" : "Choose language";
  const searchLabel = ar ? "ابحث عن اللغة" : "Search languages";
  const current = ar ? "العربية (AR)" : "English (EN)";
  const alternative = ar ? "الإنجليزية (EN)" : "Arabic (AR)";
  const next = ar ? "en" : "ar";

  test(`Home language selector ${lang}`, async ({
    page,
    context,
    baseURL,
  }, info) => {
    await context.addCookies([
      { name: "souqak-lang", value: lang, url: baseURL! },
    ]);
    const errors: string[] = [];
    const writes: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("request", (request) => {
      if (!["GET", "HEAD"].includes(request.method()))
        writes.push(request.url());
    });
    expect((await page.goto("/"))?.status()).toBe(200);
    const html = page.locator("html");
    const trigger = page.getByRole("button", { name: title, exact: true });
    const panel = page.getByRole("region", { name: title });
    const search = panel.getByRole("searchbox", { name: searchLabel });
    const active = panel.getByRole("button", { name: current });
    const option = panel.getByRole("button", { name: alternative });

    await expect(html).toHaveAttribute("dir", ar ? "rtl" : "ltr");
    await trigger.press("Enter");
    await expect(search).toBeFocused();
    await expect(active).toHaveAttribute("aria-pressed", "true");
    await expect(option).toHaveAttribute("aria-pressed", "false");
    await expect(panel).toBeInViewport({ ratio: 1 });
    expect(
      await panel.evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
    expect(
      await html.evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
    for (const control of [
      trigger,
      search,
      active,
      option,
      page.getByTestId("language"),
    ]) {
      const box = (await control.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }
    expect(
      (
        await new AxeBuilder({ page })
          .include("[popover]:popover-open")
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.screenshot({
      path: info.outputPath(`home-language-${lang}.png`),
    });

    await search.fill("xyz");
    await expect(panel.getByRole("status")).toHaveText(
      ar ? "لا توجد لغات مطابقة." : "No languages found.",
    );
    await expect(panel.getByRole("button")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();

    await trigger.press("Space");
    await expect(search).toHaveValue("");

    await search.fill("xyz");
    await expect(panel.getByRole("button")).toHaveCount(0);
    // The browser can coalesce both toggle events when they occur in one task.
    await panel.evaluate((node: HTMLElement) => {
      node.hidePopover();
      node.showPopover();
    });
    await expect(search).toHaveValue("");
    await expect(search).toBeFocused();
    await expect(panel.getByRole("button")).toHaveCount(2);

    await search.fill(ar ? "الانجليزية" : "Arabic");
    await expect(panel.getByRole("button")).toHaveCount(1);
    await page.keyboard.press("Tab");
    await expect(option).toBeFocused();
    await option.press("Enter");

    await expect(panel).toBeHidden();
    await expect(html).toHaveAttribute("lang", next);
    await expect(html).toHaveAttribute("dir", ar ? "ltr" : "rtl");
    await expect(
      page.getByRole("button", { name: ar ? "Choose language" : "اختر اللغة" }),
    ).toBeFocused();
    await expect(page).toHaveURL(new URL("/", baseURL).href);
    await page.reload();
    await expect(html).toHaveAttribute("lang", next);
    expect(
      (await context.cookies()).find(({ name }) => name === "souqak-lang")
        ?.value,
    ).toBe(next);
    expect(writes).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test("shared storefront header and protected shopper routes", async ({
  page,
  request,
}) => {
  for (const route of [
    "/search?q=iphone",
    "/?product=iphone",
    "/product/iphone",
  ]) {
    expect((await page.goto(route))?.status()).toBe(200);
    const picker = page.getByRole("button", {
      name: "اختر اللغة",
      exact: true,
    });
    const popup = page.getByRole("region", { name: "اختر اللغة" });
    await picker.click();
    await expect(popup).toBeVisible();
    await page.locator(".stripe").click({ position: { x: 1, y: 1 } });
    await expect(popup).toBeHidden();
  }

  for (const route of [
    "/demo/registration",
    "/demo/sign-in",
    "/demo/recovery",
    "/local-cart",
  ]) {
    expect((await request.get(route)).status()).toBe(404);
  }
  expect((await request.post("/api/local-cart/estimate")).status()).toBe(404);
});
