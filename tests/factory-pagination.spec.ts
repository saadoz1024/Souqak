import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const labels = {
  ar: { pagination: "صفحات طلبات التصنيع", previous: "السابق", next: "التالي",
    page: "الصفحة", size: "طلبات لكل صفحة", range: "عرض 5–8 من 10", oldest: "الأقدم أولاً" },
  en: { pagination: "Manufacturing request pages", previous: "Previous", next: "Next",
    page: "Page", size: "Requests per page", range: "Showing 5–8 of 10", oldest: "Oldest first" },
};

for (const width of [320, 390, 1366]) {
  for (const lang of ["ar", "en"] as const) {
    test(`factory paginates authorized requests · ${lang} · ${width}`, async ({ page }, info) => {
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("console", message => {
        if (message.type() === "error") errors.push(message.text());
      });
      await page.setViewportSize({ width, height: width === 1366 ? 900 : 844 });
      await page.goto("/factory/home?tab=requests&period=all");
      const home = page.getByTestId("factory-home");
      await expect(home).toBeVisible();
      if (lang === "en") await page.getByTestId("language").click();
      await expect(home).toHaveCSS("direction", lang === "ar" ? "rtl" : "ltr");
      const text = labels[lang];
      const pagination = home.getByRole("navigation", { name: text.pagination });
      const previous = pagination.getByRole("button", { name: text.previous });
      const next = pagination.getByRole("button", { name: text.next });
      const size = home.getByRole("combobox", { name: text.size });
      const rows = home.locator('[data-testid^="row-"]');
      const rowIds = () => rows.evaluateAll(nodes => nodes.map(node => node.getAttribute("data-testid")));
      await expect(rows).toHaveCount(4);
      const first = await rowIds();
      await expect(previous).toBeDisabled();
      await next.press("Enter");
      await expect(page).toHaveURL(/tab=requests&period=all&page=2$/);
      await expect(home.getByRole("status")).toHaveText(text.range);
      await expect(pagination.getByRole("button", { name: `${text.page} 2` })).toHaveAttribute("aria-current", "page");
      await expect(page.getByTestId("nav-requests")).toHaveAttribute("aria-current", "page");
      const second = await rowIds();
      expect(second).toHaveLength(4);
      expect(second.some(id => first.includes(id))).toBe(false);

      const trigger = rows.first();
      const id = second[0]!.slice(4);
      await trigger.press("Enter");
      await expect(page.getByRole("dialog").getByText(id, { exact: true })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
      await expect(page).toHaveURL(/page=2$/);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      for (const control of [previous, next, size]) {
        const box = await control.boundingBox();
        expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
      }
      const accessibility = await new AxeBuilder({ page }).include('[data-testid="factory-home"] footer').analyze();
      expect(accessibility.violations).toEqual([]);
      if (process.env.SOUQAK_FACTORY_SCREENSHOTS) {
        await page.screenshot({ path: info.outputPath(`factory-requests-${lang}-${width}.png`), fullPage: true });
      }

      await page.goBack();
      await expect.poll(rowIds).toEqual(first);
      await page.goForward();
      await expect.poll(rowIds).toEqual(second);
      await pagination.getByRole("button", { name: `${text.page} 3` }).press("Space");
      await expect(rows).toHaveCount(2);
      await expect(next).toBeDisabled();
      await size.selectOption("10");
      await expect(rows).toHaveCount(10);
      await expect(previous).toBeDisabled();
      await expect(next).toBeDisabled();
      await page.goBack();
      await expect(rows).toHaveCount(2);
      await expect(size).toHaveValue("4");

      const sort = home.getByRole("button", { name: lang === "ar" ? "الأحدث أولاً" : "Newest first" });
      await sort.press("Enter");
      const oldest = home.getByRole("button", { name: text.oldest });
      await expect(oldest).toBeVisible();
      await expect(rows.first()).toHaveAttribute("data-testid", "row-request-sleeves");
      const search = home.getByRole("searchbox");
      await search.fill("request-");
      await next.press("Enter");
      await expect(oldest).toBeVisible();
      await expect(search).toHaveValue("request-");
      await expect(home.getByTestId("row-r1")).toHaveCount(0);
      await search.fill("request-hooks");
      await expect(rows).toHaveCount(1);
      await expect(rows.first()).toHaveAttribute("data-testid", "row-request-hooks");
      await expect(next).toBeDisabled();
      await expect(previous).toBeDisabled();
      expect(errors).toEqual([]);
    });
  }
}

test("factory request bounds respect the current status and period, including empty results", async ({ page }) => {
  await page.goto("/factory/home?tab=requests&status=completed&period=all&page=999");
  const home = page.getByTestId("factory-home");
  await expect(home.getByRole("status")).toHaveText("عرض 1–4 من 4");
  const rows = home.locator('[data-testid^="row-"]');
  await expect(rows).toHaveCount(4);
  await expect(home.getByTestId("row-request-sleeves")).toBeVisible();
  await page.getByTestId("period-7d").click();
  await expect(page).toHaveURL(/tab=requests&status=completed&period=7d$/);
  await expect(home.getByRole("status")).toHaveText("عرض 1–1 من 1");
  await expect(home.getByTestId("row-request-sleeves")).toHaveCount(0);
  await expect(home.getByTestId("row-request-box")).toBeVisible();
  await home.getByRole("searchbox").fill("no-synthetic-match");
  await expect(home.getByRole("status")).toHaveText("عرض 0–0 من 0");
  await expect(rows).toHaveCount(0);
  await page.getByTestId("nav-quotes").click();
  await expect(home.getByRole("navigation", { name: labels.ar.pagination })).toHaveCount(0);
});

test("factory hides previously returned rows during a period change and after access is refused", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/dashboard", async route => {
    const command = route.request().postDataJSON();
    if (command.action !== "factory.home.read" || command.period !== "7d") return route.continue();
    await held;
    return route.fulfill({ status: 404, json: {} });
  });
  try {
    await page.goto("/factory/home?tab=requests&page=2");
    const home = page.getByTestId("factory-home");
    await expect(home.getByTestId("row-request-hooks")).toBeVisible();
    await page.getByTestId("period-7d").click();
    await expect(page.getByText("جارٍ تحميل البيانات…")).toBeVisible();
    await expect(home).toHaveCount(0);
    release();
    await expect(page.getByRole("alert").getByText("لا يمكنك عرض هذه اللوحة.")).toBeVisible();
    await expect(home).toHaveCount(0);
  } finally {
    release();
  }
});
