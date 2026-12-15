import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import type { DemoHome } from "../lib/demo-contract";

const copy = {
  ar: { master: "تحديد المنتجات الظاهرة", clear: "إلغاء تحديد الكل", newest: "الأحدث أولًا",
    totals: "المحدد", hidden: "المحدد خارج النتائج", prefix: "تحديد المنتج " },
  en: { master: "Select visible products", clear: "Clear selection", newest: "Newest first",
    totals: "Selected", hidden: "Hidden by filters", prefix: "Select product " },
};

async function visit(page: Page, lang: "ar" | "en") {
  await page.goto("/vendor/home?tab=products");
  const home = page.getByTestId("vendor-home");
  await expect(home).toHaveAttribute("data-tab", "products");
  if (await page.locator("html").getAttribute("lang") !== lang) {
    await page.getByTestId("language").click();
  }
  await expect(home).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
  return home;
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang} visible selection supports mixed state, local filters, sorting and row details`, async ({ page, hasTouch }, testInfo) => {
    const errors: string[] = [];
    const commands: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    page.on("request", request => {
      if (new URL(request.url()).pathname === "/api/dashboard" && request.method() === "POST") {
        commands.push(request.postDataJSON().action);
      }
    });

    const labels = copy[lang];
    const home = await visit(page, lang);
    const master = home.getByRole("checkbox", { name: labels.master });
    const counts = home.getByTestId("product-selection-count");
    const clear = home.getByRole("button", { name: labels.clear });
    const search = home.getByTestId("record-search");
    const rows = home.locator('[data-testid^="row-"]');
    await expect(rows.nth(1)).toBeVisible();
    const total = await rows.count();
    const first = home.getByTestId("row-p1");
    const title = await first.innerText();
    const rowCheck = home.getByRole("checkbox", { name: labels.prefix + title, exact: true });
    const expectCounts = (selected: number, hidden: number) => {
      const format = new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-GB");
      return expect(counts).toHaveText(`${labels.totals} · ${format.format(selected)} · ${labels.hidden} · ${format.format(hidden)}`);
    };

    await expect(clear).toBeDisabled();
    await expectCounts(0, 0);
    await rowCheck.focus();
    await expect(rowCheck).toBeFocused();
    await page.keyboard.press("Space");
    await expect(rowCheck).toBeChecked();
    await expect(master).toHaveJSProperty("indeterminate", true);
    await expect.poll(() => rowCheck.evaluate(input =>
      getComputedStyle(input.nextElementSibling!).outlineStyle)).toBe("solid");
    await expectCounts(1, 0);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    if (hasTouch) await master.tap();
    else await master.press("Space");
    await expect(master).toBeChecked();
    await expectCounts(total, 0);
    await home.getByRole("button", { name: labels.newest }).click();
    await expectCounts(total, 0);
    await expect(rowCheck).toBeChecked();

    await search.fill(title);
    await expect(rows).toHaveCount(1);
    await expectCounts(total, total - 1);
    await master.press("Space");
    await expectCounts(total - 1, total - 1);
    await expect(rowCheck).not.toBeChecked();
    await search.fill("synthetic-no-match-7836");
    await expect(rows).toHaveCount(0);
    await expect(master).toBeDisabled();
    await expectCounts(total - 1, total - 1);
    await clear.press("Enter");
    await expectCounts(0, 0);
    await expect(clear).toBeFocused();
    await search.fill("");

    const status = home.getByTestId("status-draft");
    await master.press("Space");
    await status.press("Enter");
    await expect(status).toHaveAttribute("aria-pressed", "true");
    await expectCounts(total, total - await rows.count());
    await expect(rowCheck).toBeChecked();
    await first.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator('a[href="/vendor"]')).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(first).toBeFocused();
    await expect(rowCheck).toBeChecked();

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    for (const control of [master, rowCheck, clear]) {
      const box = await control.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
    const accessibility = await new AxeBuilder({ page }).include('[data-testid="vendor-home"]').analyze();
    expect(accessibility.violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`products-${lang}.png`), fullPage: true });
    await page.getByTestId("nav-home").click();
    await expect(master).toHaveCount(0);
    await page.getByTestId("nav-products").click();
    await expectCounts(0, 0);
    expect(commands).toEqual(["vendor.home.read"]);
    expect(errors).toEqual([]);
  });
}

async function deferProductReads(page: Page) {
  type Outcome = "allowed" | "denied";
  type Reply = { outcome: Outcome; removedProduct?: string };
  const queue: Array<{
    started: PromiseWithResolvers<void>;
    reply: PromiseWithResolvers<Reply>;
    finished: PromiseWithResolvers<void>;
  }> = [];
  await page.route("**/api/dashboard", async route => {
    const read = route.request().postDataJSON().action === "vendor.home.read" && queue.shift();
    if (!read) return route.continue();
    const response = await route.fetch();
    read.started.resolve();
    const { outcome, removedProduct } = await read.reply.promise;
    if (outcome === "denied") {
      await route.fulfill({ status: 404, json: { error: "unavailable" } });
    } else if (removedProduct) {
      const data: DemoHome = await response.json();
      const products = data.tabs.find(tab => tab.id === "products")!;
      products.items = products.items.filter(row => row.id !== removedProduct);
      await route.fulfill({ status: response.status(), json: data });
    } else {
      await route.fulfill({ response });
    }
    read.finished.resolve();
  });
  return () => {
    const read = {
      started: Promise.withResolvers<void>(),
      reply: Promise.withResolvers<Reply>(),
      finished: Promise.withResolvers<void>(),
    };
    queue.push(read);
    return {
      started: read.started.promise,
      async finish(outcome: Outcome, removedProduct?: string) {
        read.reply.resolve({ outcome, removedProduct });
        await read.finished.promise;
      },
      release: () => read.reply.resolve({ outcome: "allowed" }),
    };
  };
}

function returnToTab(page: Page) {
  return page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
}

test("a pending replacement hides stale products and retains local filters after authorization", async ({ page }) => {
  const deferRead = await deferProductReads(page);
  const home = await visit(page, "en");
  const master = home.getByRole("checkbox", { name: copy.en.master });
  const counts = home.getByTestId("product-selection-count");
  const row = home.getByTestId("row-p1");
  const removed = home.getByTestId("row-product-tray");
  await expect(removed).toBeVisible();
  const name = await row.innerText();
  const search = home.getByTestId("record-search");
  const draft = home.getByTestId("status-draft");
  await search.fill(name);
  await draft.click();
  await home.getByRole("button", { name: copy.en.newest }).click();
  await master.press("Space");
  await expect(master).toBeChecked();

  const replacement = deferRead();
  try {
    await page.evaluate(() => {
      window.addEventListener("souqak-session-returned", () => {
        document.documentElement.dataset.staleProductAtReturn = String(Boolean(document.querySelector('[data-testid="row-p1"]')));
      }, { once: true });
    });
    await returnToTab(page);
    await replacement.started;
    await expect(row).toHaveCount(0);
    await expect(page.locator("html")).toHaveAttribute("data-stale-product-at-return", "false");
    await expect(master).toHaveCount(0);
    await expect(counts).toHaveCount(0);
    await expect(home.getByRole("status").filter({ hasText: "Refreshing products" })).toBeVisible();
    await replacement.finish("allowed", "product-tray");
    await expect(row).toBeVisible();
    await expect(master).not.toBeChecked();
    await expect(counts).toHaveText("Selected · 0 · Hidden by filters · 0");
    await expect(search).toHaveValue(name);
    await expect(draft).toHaveAttribute("aria-pressed", "true");
    await expect(home.getByRole("button", { name: "Oldest first" })).toBeVisible();
    await home.getByRole("group", { name: "Status" }).getByRole("button", { name: "All", exact: true }).click();
    await search.fill("");
    await expect(home.getByTestId("row-product-towel")).toBeVisible();
    await expect(removed).toHaveCount(0);
  } finally {
    replacement.release();
  }
});

test("a late success cannot restore product rows after a newer denial", async ({ page }) => {
  const deferRead = await deferProductReads(page);
  const home = await visit(page, "en");
  const master = home.getByRole("checkbox", { name: copy.en.master });
  const row = page.getByTestId("row-p1");
  const denial = page.getByRole("alert").filter({ hasText: "You can’t view this dashboard." });
  await master.press("Space");
  await expect(master).toBeChecked();

  const previous = deferRead();
  const latest = deferRead();
  try {
    await returnToTab(page);
    await previous.started;
    await expect(row).toHaveCount(0);
    await returnToTab(page);
    await latest.started;
    await expect(row).toHaveCount(0);
    await expect(master).toHaveCount(0);
    await latest.finish("denied");
    await expect(denial).toBeVisible();
    const lateResponse = page.waitForResponse(response =>
      response.url().endsWith("/api/dashboard") && response.status() === 200);
    await previous.finish("allowed");
    await (await lateResponse).finished();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(denial).toBeVisible();
    await expect(row).toHaveCount(0);
    await expect(master).toHaveCount(0);
    await expect(page.getByTestId("product-selection-count")).toHaveCount(0);
  } finally {
    previous.release();
    latest.release();
  }
});
