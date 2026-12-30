import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function expectAccessibleNotice(page: Page) {
  const result = await new AxeBuilder({page}).analyze();
  expect(result.violations.map(v => v.id)).toEqual([]);
  await expect(page.getByRole("dialog").getByRole("alert").getByRole("heading", {level:2})).toBeVisible();
}

const read = { action: "vendor.catalog.read", id: "p1" };
const publish = { action: "vendor.catalog.publish", id: "p1" };
const draft = { id: "p1", slug: "cup", published: false };
const endpoint = "**/api/dashboard";
const review = /^(مراجعة النشر|Review publication)$/;
const confirm = /^(تأكيد النشر|Confirm publication)$/;
const refresh = /^(تحديث الحالة|Refresh status)$/;

function button(page: Page, name: RegExp) {
  return page.getByRole("dialog").getByRole("button", { name });
}

async function openVendor(page: Page, lang: "ar" | "en") {
  await page.goto("/vendor");
  const drawer = page.getByRole("dialog");
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("heading", { level: 1 })).toHaveCount(1);
  if ((await page.locator("html").getAttribute("lang")) !== lang) {
    await drawer.getByTestId("drawer-language").click();
  }
  await expect(drawer.getByRole("heading", { level: 1 })).toHaveText(
    lang === "ar" ? "تفاصيل المنتج" : "Product details",
  );
  await expect(page.locator("main")).toHaveCSS("direction", lang === "ar" ? "rtl" : "ltr");
  await expect(drawer).toHaveCSS("direction", lang === "ar" ? "rtl" : "ltr");
}

async function checkLayout(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const targets = page.locator("main button:visible, main a:visible, dialog button:visible, dialog a:visible");
  for (const panel of await page.locator("dialog:visible, main table:visible").all()) {
    expect(await panel.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  }
  for (const target of await targets.all()) {
    const box = await target.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
}

async function expectPrivateDetailsHidden(page: Page) {
  await expect(page.locator("main")).not.toContainText(/350 ml|12 units|٣٥٠ مل|١٢ قطعة/);
  await expect(page.locator("main")).not.toContainText(/cup|Blue ceramic mug|كوب خزفي|45\.00|٤٥٫٠٠/i);
  await expect(page.locator("main article, main a[href*='search']")).toHaveCount(0);
  await expect(page.locator("main tbody tr")).toHaveCount(0);
  await expect(page.getByRole("dialog")).not.toContainText(/cup|Blue ceramic mug|كوب خزفي|45\.00|٤٥٫٠٠/i);
  await expect(page.getByRole("dialog").locator("article, a[href*='search']")).toHaveCount(0);
  await expect(button(page, review)).toHaveCount(0);
  await expect(button(page, confirm)).toHaveCount(0);
}

for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 900 }]) {
  for (const lang of ["ar", "en"] as const) {
    test.describe(`Vendor ${lang} at ${viewport.width}`, () => {
      test.use({ viewport });

      test("review and cancel are read-only, then one confirmation publishes the owned draft", async ({ page }) => {
        const commands: { action: string }[] = [];
        await page.route(endpoint, route => {
          commands.push(route.request().postDataJSON());
          return route.continue();
        });
        const bootstrap = page.waitForResponse(response =>
          response.url().endsWith("/api/dashboard/session") && response.request().method() === "POST",
        );
        await openVendor(page, lang);
        const observedInstance = (await bootstrap).headers()["x-session-instance"];
        expect(observedInstance).toMatch(/^[a-f0-9]{32}$/);
        const start = button(page, review);
        await expect(start).toBeVisible();
        const details = page.getByRole("dialog").locator("dl");
        await expect(details).toContainText(lang === "ar" ? "٣٥٠ مل" : "350 ml");
        await expect(details).toContainText(lang === "ar" ? "١٢ قطعة" : "12 units");
        await expect(page.getByRole("dialog")).toContainText(lang === "ar" ? "بيانات تجريبية" : "Sample data");
        await expect(page.getByRole("dialog").locator("bdi")).toHaveText("cup");
        await expect(page.locator("main tbody tr")).toHaveCount(1);
        expect(commands).toEqual([read]);
        await checkLayout(page);
        await start.press("Enter");
        await expect(page.getByRole("heading", { name: /هل تريد نشر هذا المنتج|Publish this product/ })).toBeFocused();
        await checkLayout(page);
        await page.keyboard.press("Escape");
        await expect(start).toBeFocused();
        await start.click();
        await button(page, /^(إلغاء|Cancel)$/).click();
        await expect(start).toBeFocused();
        expect(commands.length).toBeGreaterThan(0);
        for (const command of commands) expect(command).toEqual(read);

        await start.click();
        const publication = page.waitForResponse(response =>
          response.url().endsWith("/api/dashboard") && response.request().postDataJSON().action === publish.action,
        );
        await button(page, confirm).click();
        const response = await publication;
        expect(response.status()).toBe(200);
        expect(response.request().headers()["x-session-instance"]).toBe(observedInstance);
        const link = page.getByRole("dialog").locator('a[href="/search?q=cup"]');
        await expect(link).toHaveText(lang === "ar" ? "البحث في المتجر" : "Search storefront");
        await expect(start).toHaveCount(0);
        await checkLayout(page);
        expect(commands.filter(command => command.action !== read.action)).toEqual([publish]);
        const catalog = await page.request.get("/api/catalog?q=cup");
        expect(catalog.ok()).toBe(true);
        const result = await catalog.json();
        expect(result.count).toBe(1);
        expect(result.items).toContainEqual(expect.objectContaining({ slug: "cup" }));
        for (const field of ["capacity", "stock", "volume", "units"]) {
          expect(result.items[0]).not.toHaveProperty(field);
        }
        expect(JSON.stringify(result.items)).not.toMatch(/350 ml|12 units|٣٥٠ مل|١٢ قطعة/);
        await page.reload();
        await expect(link).toBeVisible();
        await expect(button(page, confirm)).toHaveCount(0);
        await link.click();
        await expect(page.locator("#item-cup")).toHaveCount(1);
        await expect(page.locator("#item-cup")).toContainText(
          lang === "ar" ? "كوب خزفي أزرق" : "Blue ceramic mug",
        );
        await page.goto("/vendor/home?tab=products");
        const home = page.getByTestId("vendor-home");
        const row = home.getByRole("row").filter({ has: page.getByTestId("row-p1") });
        const publishedStatus = row.getByRole("cell", {
          name: /^(?:(?:الحالة )?منشور|(?:Status )?Published)$/,
        });
        await expect(publishedStatus).toBeVisible();
        await page.reload();
        await expect(publishedStatus).toBeVisible();
        expect(commands.filter(command => command.action === publish.action)).toEqual([publish]);
      });

      test("read and publication denials leave no private detail or conflicting address", async ({ page }) => {
        let allowRead = false;
        await page.route(endpoint, route => {
          const command = route.request().postDataJSON();
          if (allowRead && command.action === read.action) return route.fulfill({ json: draft });
          return route.fulfill({ status: 404, json: { error: "Not found" } });
        });
        await openVendor(page, lang);
        await expect(page.getByText(/المنتج غير متاح|Product unavailable/)).toBeVisible();
        await expectAccessibleNotice(page);
        await expectPrivateDetailsHidden(page);
        allowRead = true;
        await button(page, refresh).click();
        await button(page, review).click();
        await button(page, confirm).click();
        await expect(page.getByText(/تعذّر نشر المنتج|Couldn’t publish this product/)).toBeVisible();
        await expectAccessibleNotice(page);
        await expectPrivateDetailsHidden(page);
        await button(page, refresh).click();
        await expect(button(page, review)).toBeVisible();
      });

      test("an interrupted publication locks submission and recovers with a read only", async ({ page }) => {
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const commands: { action: string }[] = [];
        await page.route(endpoint, async route => {
          const command = route.request().postDataJSON();
          commands.push(command);
          if (command.action === publish.action) {
            await gate;
            return route.abort();
          }
          const published = commands.some(item => item.action === publish.action);
          return route.fulfill({ json: { ...draft, published } });
        });
        await openVendor(page, lang);
        await button(page, review).click();
        commands.length = 0;
        await button(page, confirm).click();
        try {
          await expect(button(page, /جارٍ النشر|Publishing/)).toBeDisabled();
          await page.keyboard.press("Escape");
          await expect(button(page, review)).toHaveCount(0);
        } finally {
          release();
        }
        await expect(page.getByText(/تعذّر تأكيد النشر|Couldn’t confirm publication/)).toBeVisible();
        await expectAccessibleNotice(page);
        await button(page, refresh).click();
        await expect(page.getByRole("dialog").locator('a[href="/search?q=cup"]')).toBeVisible();
        expect(commands).toEqual([publish, read]);
      });

      test("closing preserves the row, reopening rechecks ownership and strips expired data", async ({ page }) => {
        const commands: unknown[] = [];
        let expired = false;
        await page.route(endpoint, route => {
          commands.push(route.request().postDataJSON());
          return expired ? route.fulfill({ status: 403, json: {} }) : route.fulfill({ json: draft });
        });
        await openVendor(page, lang);
        const drawer = page.getByRole("dialog");
        const trigger = page.getByTestId("open-record");
        await expect(button(page, review)).toBeVisible();
        await drawer.getByTestId("drawer-close").click();
        await expect(drawer).toHaveCount(0);
        await expect(trigger).toBeFocused();
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(lang === "ar" ? "المنتجات" : "Products");
        await expect(page.locator("main tbody tr")).toHaveCount(1);
        await expect(page.locator("main tbody bdi")).toHaveText("cup");
        await checkLayout(page);
        expect(commands).toEqual([read]);
        await trigger.press("Enter");
        await expect(button(page, review)).toBeVisible();
        expect(commands).toEqual([read, read]);
        await page.keyboard.press("Escape");
        await expect(trigger).toBeFocused();
        expired = true;
        await trigger.press("Enter");
        await expect(drawer.getByRole("alert")).toBeVisible();
        await expectPrivateDetailsHidden(page);
        expect(commands).toEqual([read, read, read]);
      });

      test("an old publication reply cannot restore an expired record after closing", async ({ page }) => {
        const commands: unknown[] = [];
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        await page.route(endpoint, async route => {
          const command = route.request().postDataJSON();
          commands.push(command);
          if (command.action === publish.action) {
            await gate;
            return route.fulfill({ json: { id: "p1", published: true } });
          }
          return commands.length === 1 ? route.fulfill({ json: draft }) : route.fulfill({ status: 403, json: {} });
        });
        await openVendor(page, lang);
        await button(page, review).click();
        await button(page, confirm).click();
        const drawer = page.getByRole("dialog");
        const trigger = page.getByTestId("open-record");
        const lateReply = page.waitForResponse(response =>
          response.url().endsWith("/api/dashboard") && response.request().postDataJSON().action === publish.action,
        );
        try {
          await expect(button(page, /جارٍ النشر|Publishing/)).toBeDisabled();
          await drawer.getByTestId("drawer-close").click();
          await expect(trigger).toBeFocused();
          await page.keyboard.press("Enter");
          await expect(drawer.getByRole("alert")).toBeVisible();
          await expectPrivateDetailsHidden(page);
        } finally {
          release();
        }
        await (await lateReply).finished();
        await drawer.getByTestId("drawer-language").click();
        await expect(drawer.getByRole("alert")).toBeVisible();
        await expectPrivateDetailsHidden(page);
        expect(commands).toEqual([read, publish, read]);
      });

      test("only an acknowledgement for p1 with published true can show success", async ({ page }) => {
        const replies = [{ id: "p2", published: true }, { id: "p1", published: false }];
        let attempts = 0;
        await page.route(endpoint, route => {
          const command = route.request().postDataJSON();
          if (command.action === read.action) return route.fulfill({ json: draft });
          expect(command).toEqual(publish);
          return route.fulfill({ json: replies[attempts++] });
        });
        await openVendor(page, lang);
        for (let index = 0; index < replies.length; index++) {
          await button(page, review).click();
          await button(page, confirm).click();
          await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
            /تعذّر تأكيد النشر|Couldn’t confirm publication/,
          );
          await expectPrivateDetailsHidden(page);
          await button(page, refresh).click();
          await expect(button(page, review)).toBeVisible();
        }
        expect(attempts).toBe(2);
      });

      for (const failure of ["offline", "503"]) test("a failed read offers a read-only retry " + failure, async ({ page }) => {
        const commands: unknown[] = [];
        let offline = true;
        await page.route(endpoint, route => {
          commands.push(route.request().postDataJSON());
          if (!offline) return route.fulfill({ json: draft });
          return failure === "offline" ? route.abort() : route.fulfill({ status:503, json:null });
        });
        await openVendor(page, lang);
        await expect(page.getByText(/تعذّر تحميل تفاصيل المنتج|Couldn’t load product details/)).toBeVisible();
        await expectAccessibleNotice(page);
        await expectPrivateDetailsHidden(page);
        offline = false;
        await button(page, refresh).click();
        await expect(button(page, review)).toBeFocused();
        for (const command of commands) expect(command).toEqual(read);
      });
    });
  }
}

for (const lang of ["ar", "en"] as const) {
  test(`Vendor long name and address fit in both list and drawer ${lang}`, async ({ page }) => {
    await page.route(endpoint, route => route.fulfill({ json: draft }));
    await openVendor(page, lang);
    await expect(button(page, review)).toBeVisible();
    const drawer = page.getByRole("dialog");
    const longText = (lang === "ar" ? "خ" : "W").repeat(36);
    // Stress the rendered layout without changing the server fixture or command.
    for (const field of [
      drawer.locator("article h2"), drawer.locator("article bdi"),
      page.locator("main tbody strong"), page.locator("main tbody bdi"),
    ]) {
      await field.evaluate((node, value) => { node.textContent = value; }, longText);
      await expect(field).toHaveText(longText);
    }
    for (const width of [320, 390, 768, 1024, 1366]) {
      await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
      await checkLayout(page);
    }
    await drawer.getByTestId("drawer-close").click();
    await expect(page.getByTestId("open-record")).toBeFocused();
    for (const width of [1366, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
      await checkLayout(page);
    }
  });
}
