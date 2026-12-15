import { expect, test, type Locator, type Page } from "@playwright/test";

const order = { action: "supplier.order.read", id: "o1" };
const documentRead = { action: "supplier.document.read", id: "d1", parentId: "o1" };

const copy = {
  ar: {
    title: "حالة الطلب", status: "قيد الانتظار", show: "عرض رقم المستند",
    list: "طلبات المورّد", open: "عرض حالة الطلب", retry: "إعادة المحاولة",
    denied: "هذا المحتوى غير متاح.", linked: "المستند المرتبط", checking: "جارٍ التحقق من المستند…",
  },
  en: {
    title: "Order status", status: "Pending", show: "Show document ID",
    list: "Supplier orders", open: "View order status", retry: "Try again",
    denied: "This content is unavailable.", linked: "Linked document", checking: "Checking document…",
  },
};

async function visit(page: Page, lang: keyof typeof copy) {
  await page.goto("/supplier");
  const drawer = page.getByRole("dialog");
  await expect(drawer).toBeVisible();
  if (lang === "en") await drawer.getByTestId("drawer-language").click();
  await expect(drawer.locator("h1")).toHaveText(copy[lang].title);
  await expect(drawer.locator("h1")).toHaveCSS("direction", lang === "ar" ? "rtl" : "ltr");
  return drawer;
}

async function checkLongReferences(page: Page, surface: Locator) {
  const references = surface.locator("bdi");
  const sample = "W".repeat(36);
  await references.evaluateAll((nodes, value) => {
    for (const node of nodes) node.textContent = value;
  }, sample);
  for (const width of [320, 390, 768, 1024, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => surface.evaluate((root, value) => {
      const ids = Array.from(root.querySelectorAll("bdi"));
      return ids.length > 0 && document.documentElement.scrollWidth <= innerWidth
        && root.scrollWidth <= root.clientWidth
        && ids.every(id => id.textContent === value && id.scrollWidth <= id.clientWidth
          && id.scrollHeight <= id.clientHeight && id.getBoundingClientRect().right <= innerWidth
          && id.getBoundingClientRect().left >= 0);
    }, sample), { message: `Full references at ${width}px` }).toBe(true);
  }
}

for (const lang of ["ar", "en"] as const) {
  test(`supplier ${lang} wraps 36-character references in the drawer and list`, async ({ page }) => {
    const drawer = await visit(page, lang);
    await drawer.getByRole("button", { name: copy[lang].show }).click();
    await expect(drawer.locator("bdi")).toHaveCount(2);
    await checkLongReferences(page, drawer);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("open-record")).toBeFocused();
    const list = page.getByRole("main");
    await expect(list.locator("tbody bdi")).toHaveCount(1);
    await checkLongReferences(page, list.locator("table"));
  });
}

for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 900 }]) {
  for (const lang of ["ar", "en"] as const) {
    test.describe(`supplier ${lang} ${viewport.width}×${viewport.height}`, () => {
      test.use({ viewport });
      const text = copy[lang];

      test("reads the selected order, reveals its reference on demand and reopens cleanly", async ({ page }) => {
        const calls: unknown[] = [];
        const errors: string[] = [];
        page.on("pageerror", error => errors.push(error.message));
        page.on("request", request => {
          if (new URL(request.url()).pathname === "/api/dashboard") calls.push(request.postDataJSON());
        });
        const drawer = await visit(page, lang);
        await expect(drawer.getByText(text.status, { exact: true })).toBeVisible();
        await expect(drawer.getByText("o1", { exact: true })).toBeVisible();
        await expect(drawer.getByText("d1", { exact: true })).toHaveCount(0);
        expect(calls).toEqual([order]);
        const reveal = drawer.getByRole("button", { name: text.show });
        await reveal.focus();
        await page.keyboard.press("Enter");
        const result = drawer.getByRole("group", { name: lang === "ar" ? "رقم المستند" : "Document ID" });
        await expect(result).toBeFocused();
        await expect(result).toContainText("d1");
        expect(calls).toEqual([order, documentRead]);
        await expect(drawer.locator("a[download], iframe, form")).toHaveCount(0);
        await drawer.getByTestId("drawer-language").click();
        await expect(drawer.getByText("d1", { exact: true })).toBeVisible();
        await drawer.getByTestId("drawer-language").click();
        await drawer.getByTestId("drawer-close").click();
        await expect(drawer).toHaveCount(0);
        const list = page.getByRole("main");
        await expect(list.getByRole("heading", { level: 1 })).toHaveText(text.list);
        const open = list.getByTestId("open-record");
        await expect(open).toHaveAccessibleName(text.open);
        await expect(open).toBeFocused();
        const size = await open.boundingBox();
        expect(size?.width).toBeGreaterThanOrEqual(44);
        expect(size?.height).toBeGreaterThanOrEqual(44);
        const rows = list.locator("tbody tr");
        await expect(rows).toHaveCount(1);
        await expect(rows).toContainText("o1");
        await expect(rows).toContainText(text.status);
        await expect(list).not.toContainText("d1");
        await expect(list.locator("a[download], iframe, form")).toHaveCount(0);
        await open.press("Enter");
        await expect(reveal).toBeVisible();
        await expect(drawer).not.toContainText("d1");
        expect(calls).toEqual([order, documentRead, order]);
        expect(await drawer.getByRole("button").evaluateAll(buttons =>
          buttons.every(button => {
            const { height, width } = button.getBoundingClientRect();
            return height >= 44 && width >= 44;
          })
        )).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        expect(errors).toEqual([]);
      });

      test("an order retry that returns a denial does not disclose data", async ({ page }) => {
        let attempt = 0;
        await page.route("**/api/dashboard", route => {
          expect(route.request().postDataJSON()).toEqual(order);
          return route.fulfill({ status: ++attempt === 1 ? 503 : 404, json: null });
        });
        const drawer = await visit(page, lang);
        await drawer.getByRole("button", { name: text.retry }).click();
        await expect(drawer.getByText(text.denied)).toBeVisible();
        await expect(drawer).not.toContainText(/o1|d1/);
        await expect(drawer.getByText(text.linked)).toHaveCount(0);
        await expect(page.locator("main")).not.toContainText(/o1|d1/);
        await expect(drawer.getByRole("alert")).toBeFocused();
      });

      test("a temporary document failure can retry, then denial leaves only an authorized order", async ({ page }) => {
        let orders = 0;
        let documents = 0;
        await page.route("**/api/dashboard", route => {
          const command = route.request().postDataJSON();
          if (command.action === order.action) {
            orders++;
            return route.continue();
          }
          expect(command).toEqual(documentRead);
          return route.fulfill({ status: ++documents === 1 ? 503 : 404, json: null });
        });
        const drawer = await visit(page, lang);
        await drawer.getByRole("button", { name: text.show }).press("Enter");
        await expect(drawer.getByRole("button", { name: text.retry })).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(drawer.getByText(text.linked)).toHaveCount(0);
        await expect(drawer.getByText(text.status, { exact: true })).toBeVisible();
        await expect(drawer.getByText("o1", { exact: true })).toBeVisible();
        await expect(drawer).not.toContainText("d1");
        expect(documents).toBe(2);
        expect(orders).toBe(3);
        await expect(drawer.getByRole("heading", { name: text.title })).toBeVisible();
        await expect(drawer.getByRole("heading", { level: 2 })).toBeFocused();
      });

      for (const status of [404, 503]) {
        test(`document ${status} followed by session loss clears both surfaces`, async ({ page }) => {
          const calls: unknown[] = [];
          let release!: () => void;
          const pending = new Promise<void>(resolve => { release = resolve; });
          await page.route("**/api/dashboard", async route => {
            calls.push(route.request().postDataJSON());
            if (calls.length === 1) return route.continue();
            if (calls.length === 2) return route.fulfill({ status, json: null });
            await pending;
            await route.fulfill({ status: 404, json: null });
          });
          const drawer = await visit(page, lang);
          await drawer.getByRole("button", { name: text.show }).click();
          try {
            await expect.poll(() => calls).toEqual([order, documentRead, order]);
            await expect(drawer.getByRole("status")).toBeVisible();
            await expect(page.locator("main")).not.toContainText(/o1|d1/);
            await expect(drawer).not.toContainText(/o1|d1/);
          } finally {
            release();
          }
          await expect(drawer.getByText(text.denied)).toBeVisible();
          await expect(page.locator("main")).not.toContainText(/o1|d1/);
          await expect(drawer).not.toContainText(/o1|d1/);
          await expect(drawer.getByText(text.linked)).toHaveCount(0);
          await expect(drawer.getByRole("alert")).toBeFocused();
          await page.keyboard.press("Escape");
          await expect(page.getByTestId("open-record")).toBeFocused();
          await expect(page.locator("tbody tr")).toHaveCount(0);
        });
      }

      test("a late successful reference cannot restore a denied reopened order", async ({ page }) => {
        const calls: unknown[] = [];
        let release!: () => void;
        const pending = new Promise<void>(resolve => { release = resolve; });
        await page.route("**/api/dashboard", async route => {
          calls.push(route.request().postDataJSON());
          if (calls.length === 1) return route.continue();
          if (calls.length === 2) {
            await pending;
            return route.fulfill({ json: { id: "d1" } });
          }
          return route.fulfill({ status: 404, json: null });
        });
        const drawer = await visit(page, lang);
        await drawer.getByRole("button", { name: text.show }).click();
        await expect.poll(() => calls).toEqual([order, documentRead]);
        await drawer.getByTestId("drawer-close").click();
        await page.getByTestId("open-record").press("Enter");
        await expect(drawer.getByText(text.denied)).toBeVisible();
        expect(calls).toEqual([order, documentRead, order]);
        const late = page.waitForResponse(res => res.url().endsWith("/api/dashboard") && res.status() === 200);
        release();
        await (await late).finished();
        await expect(drawer.getByText(text.denied)).toBeVisible();
        await expect(page.locator("main")).not.toContainText(/o1|d1/);
        await expect(drawer).not.toContainText(/o1|d1/);
        await expect(drawer.getByText(text.linked)).toHaveCount(0);
      });

      test("Back discards a late document result", async ({ page }) => {
        let release!: () => void;
        const pending = new Promise<void>(resolve => { release = resolve; });
        await page.route("**/api/dashboard", async route => {
          if (route.request().postDataJSON().action === order.action) return route.continue();
          await pending;
          await route.fulfill({ json: { id: "d1" } });
        });
        const drawer = await visit(page, lang);
        await drawer.getByRole("button", { name: text.show }).click();
        await expect(drawer.getByText(text.checking)).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(drawer).toHaveCount(0);
        await expect(page.getByTestId("open-record")).toBeFocused();
        const response = page.waitForResponse(res => res.url().endsWith("/api/dashboard"));
        release();
        await (await response).finished();
        await expect(page.locator("main")).not.toContainText("d1");
        await page.getByTestId("open-record").press("Enter");
        await expect(drawer.getByRole("button", { name: text.show })).toBeVisible();
        await expect(drawer).not.toContainText("d1");
      });
    });
  }
}
