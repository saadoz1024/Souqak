import { expect, test, type Page } from "@playwright/test";

const command = { action: "investor.metrics.read" };
const languages = {
  ar: {
    heading: "طلبات منشأتك", refresh: "تحديث العدد", empty: "لا توجد طلبات بعد",
    label: "إجمالي الطلبات", scope: "يشمل العدد جميع حالات الطلبات.",
    retry: "إعادة المحاولة", denied: "لا يمكنك عرض عدد الطلبات.", exit: "العودة إلى المتجر",
    failed: "تعذّر تحميل عدد الطلبات.", loading: "جارٍ تحميل عدد الطلبات…",
    two: "٢", zero: "٠", large: "١٢٣٬٤٥٦",
  },
  en: {
    heading: "Your business’s orders", refresh: "Refresh count", empty: "No orders yet",
    label: "Total orders", scope: "Includes all order statuses.",
    retry: "Retry", denied: "You can’t view the order count.", exit: "Back to storefront",
    failed: "Couldn’t load the order count.", loading: "Loading order count…",
    two: "2", zero: "0", large: "123,456",
  },
};

async function openInvestor(page: Page, lang: keyof typeof languages) {
  await page.goto("/investor");
  const main = page.locator("main");
  const count = main.getByTestId("order-count");
  await expect(count).toBeVisible();
  if (await page.locator("html").getAttribute("lang") !== lang) {
    await page.getByTestId("language").click();
  }
  await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(languages[lang].heading);
  await expect(main.getByText(languages[lang].scope, { exact: true })).toBeVisible();
  await expect(main.getByText(languages[lang].label, { exact: true })).toBeVisible();
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(main.locator("nav, select")).toHaveCount(0);
  await expect(count).toHaveText(languages[lang].two);
  return count;
}

for (const lang of ["ar", "en"] as const) {
  const copy = languages[lang];

  test(`investor ${lang} reads only its order count and refreshes by keyboard`, async ({ page }) => {
    const reads: unknown[] = [];
    page.on("request", request => {
      if (new URL(request.url()).pathname === "/api/dashboard") {
        expect(request.method()).toBe("POST");
        reads.push(request.postDataJSON());
      }
    });
    const count = await openInvestor(page, lang);
    const refresh = page.locator("main").getByRole("button", { name: copy.refresh });
    await expect(refresh).toBeEnabled();
    expect((await refresh.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const before = reads.length;
    expect(before).toBeGreaterThan(0);
    const response = page.waitForResponse("**/api/dashboard");
    await refresh.press("Enter");
    expect(await (await response).json()).toEqual({ orderCount: 2 });
    await expect(count).toHaveText(copy.two);
    await expect(refresh).toBeFocused();
    expect(reads).toHaveLength(before + 1);
    for (const read of reads) expect(read).toEqual(command);
  });

  test(`investor ${lang} clears stale counts and distinguishes failure, zero and refusal`, async ({ page }) => {
    const count = await openInvestor(page, lang);
    const main = page.locator("main");
    const refresh = main.getByRole("button", { name: copy.refresh });
    let release!: () => void;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/dashboard", async route => {
      await blocked;
      await route.fulfill({ status: 503, json: {} });
    }, { times: 1 });
    await refresh.click();
    try {
      await expect(page.getByText(copy.loading, { exact: true })).toBeVisible();
      await expect(count).toHaveCount(0);
      await expect(refresh).toBeDisabled();
    } finally {
      release();
    }
    await expect(page.getByText(copy.failed, { exact: true })).toBeVisible();
    await expect(count).toHaveCount(0);

    await page.route("**/api/dashboard", route => route.fulfill({ json: { orderCount: 0 } }), { times: 1 });
    await main.getByRole("button", { name: copy.retry }).click();
    await expect(count).toHaveText(copy.zero);
    await expect(page.getByText(copy.empty, { exact: true })).toBeVisible();

    await page.route("**/api/dashboard", route => route.fulfill({ status: 404, json: null }), { times: 1 });
    await refresh.click();
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(copy.denied);
    await expect(main.getByText(copy.label, { exact: true })).toHaveCount(0);
    await expect(main.getByText(copy.scope, { exact: true })).toHaveCount(0);
    await expect(count).toHaveCount(0);
    await expect(refresh).toHaveCount(0);
    await expect(main.getByRole("link", { name: copy.exit })).toHaveAttribute("href", "/");
  });

  test(`investor ${lang} displays all six digits without overlap`, async ({ page }) => {
    const count = await openInvestor(page, lang);
    await page.route("**/api/dashboard", route => route.fulfill({ json: { orderCount: 123456 } }));
    await page.locator("main").getByRole("button", { name: copy.refresh }).click();
    await expect(count).toHaveText(copy.large);
    const fits = await count.evaluate(node => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const digits = range.getBoundingClientRect();
      const art = document.querySelector('[data-testid="order-art"]')!.getBoundingClientRect();
      const action = node.closest("main")!.querySelector("button")!.getBoundingClientRect();
      const singleLine = digits.height <= Math.ceil(parseFloat(getComputedStyle(node).lineHeight));
      return singleLine && digits.left >= 0 && digits.right <= innerWidth &&
        document.documentElement.scrollWidth <= innerWidth &&
        [art, action].every(box => digits.right <= box.left || digits.left >= box.right ||
          digits.bottom <= box.top || digits.top >= box.bottom);
    });
    expect(fits).toBe(true);
  });

  test(`investor ${lang} wraps long labels without clipping the count`, async ({ page }) => {
    const count = await openInvestor(page, lang);
    const main = page.locator("main");
    const longText = (lang === "ar" ? "م" : "W").repeat(36);
    for (const target of [main.locator("h1"), main.getByText(copy.label, { exact: true })]) {
      await target.evaluate((element, text) => { element.textContent = text; }, longText);
    }
    for (const width of [320, 390, 768, 1024, 1366]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(count).toHaveText(copy.two);
      await expect(main.getByText(longText, { exact: true })).toHaveCount(2);
      const fits = await main.evaluate(element => {
        const targets = element.querySelectorAll("h1, p, button, bdi");
        return document.documentElement.scrollWidth <= innerWidth &&
          Array.from(targets).every(node => node.scrollWidth <= node.clientWidth + 1 &&
            node.scrollHeight <= node.clientHeight + 1);
      });
      expect(fits, `Unclipped content at ${width}px`).toBe(true);
    }
  });
}
