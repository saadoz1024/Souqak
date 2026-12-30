import { expect, test, type Locator, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const copy = {
  ar: {
    dir: "rtl",
    store: "متجر آبل",
    watch: "ساعة آبل الذكية",
    increase: "زيادة الكمية",
    decrease: "تقليل الكمية",
    subtotal: "المجموع الفرعي",
    savings: "التوفير",
    remove: "إزالة ساعة آبل الذكية",
    undo: "تراجع",
    empty: "السلة فارغة",
    warning: "تعذّر الوصول إلى الحفظ المحلي",
    currency: "ر.س",
  },
  en: {
    dir: "ltr",
    store: "Apple Store",
    watch: "Apple Watch",
    increase: "Increase quantity",
    decrease: "Decrease quantity",
    subtotal: "Subtotal",
    savings: "Savings",
    remove: "Remove Apple Watch",
    undo: "Undo",
    empty: "Your cart is empty",
    warning: "Device storage is unavailable",
    currency: "SAR",
  },
};
type Lang = keyof typeof copy;
const basketKey = "souqak.demo.v1";

test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ context, baseURL }) => {
  if (!baseURL) throw new Error("Set a local synthetic Souqak preview URL.");
  const origin = new URL(baseURL);
  if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1")
    throw new Error("These tests require a local synthetic Souqak preview.");
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin.origin
      ? route.continue()
      : route.abort(),
  );
});

async function open(page: Page, path: string, lang: Lang) {
  await page.goto(path);
  if (lang === "en") await page.getByTestId("language").click();
  await expect(page.locator("html")).toHaveAttribute("lang", lang);
  await expect(page.locator("html")).toHaveAttribute("dir", copy[lang].dir);
}

async function guardWrites(page: Page) {
  const writes: string[] = [];
  await page.route("**/*", (route) => {
    const request = route.request();
    const method = request.method();
    if (["GET", "HEAD", "OPTIONS"].includes(method)) return route.fallback();
    writes.push(method + " " + new URL(request.url()).pathname);
    return route.abort();
  });
  return writes;
}

async function seedWatch(page: Page, quantity: number) {
  await page.addInitScript(
    ({ key, quantity }) => {
      const marker = key + ".quantity-fixture";
      if (sessionStorage.getItem(marker)) return;
      localStorage.setItem(
        key,
        JSON.stringify({ items: { watch: quantity }, saved: [] }),
      );
      sessionStorage.setItem(marker, "1");
    },
    { key: basketKey, quantity },
  );
}

function storedBasket(page: Page) {
  return page.evaluate(
    (key) =>
      new Promise<string>((resolve, reject) => {
        const open = indexedDB.open(key, 1);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const read = db.transaction("guest").objectStore("guest").get(key);
          read.onsuccess = () => {
            db.close();
            resolve(read.result);
          };
          read.onerror = () => {
            db.close();
            reject(read.error);
          };
        };
      }),
    basketKey,
  );
}

for (const lang of ["ar", "en"] as const) {
  const text = copy[lang];

  test(
    "WEB-047/048 guest quantity limit and last-line Undo commit once " + lang,
    async ({ page }) => {
      const writes = await guardWrites(page);
      await seedWatch(page, 98);
      await open(page, "/?product=watch", lang);
      const cart = page.getByTestId("cart");
      const dialog = page.getByRole("dialog");
      const line = dialog.getByTestId("cart-item");
      const increase = line.getByRole("button", { name: text.increase });
      const undo = dialog.getByRole("button", { name: text.undo, exact: true });
      await expect(cart).toHaveAttribute("data-count", "98");
      await cart.press("Enter");
      const initial = await storedBasket(page);

      await increase.press("Enter");
      await expect(cart).toHaveAttribute("data-count", "99");
      await expect(increase).toBeDisabled();
      const capped = await storedBasket(page);
      expect(capped).not.toBe(initial);
      expect(JSON.parse(capped).items).toEqual({ watch: 99 });
      await increase.press("Space");
      expect(await storedBasket(page)).toBe(capped);

      await line.getByRole("button", { name: text.remove }).press("Enter");
      await expect(dialog.getByText(text.empty, { exact: true })).toBeVisible();
      await expect(undo).toBeFocused();
      const removed = await storedBasket(page);
      expect(removed).not.toBe(capped);
      expect(JSON.parse(removed).items).toEqual({});

      await undo.press("Enter");
      await expect(cart).toHaveAttribute("data-count", "99");
      await expect(undo).toHaveCount(0);
      const restored = await storedBasket(page);
      expect(restored).not.toBe(capped);
      expect(JSON.parse(restored).items).toEqual({ watch: 99 });
      await page.reload();
      await expect(cart).toHaveAttribute("data-count", "99");
      await cart.press("Enter");
      await expect(line.locator(".stepper b")).toHaveText("99");
      await expect(undo).toHaveCount(0);
      expect(await storedBasket(page)).toBe(restored);
      expect(writes).toEqual([]);
    },
  );

  test(
    "WEB-047 guest quantity edit warns when the device write aborts " + lang,
    async ({ page }) => {
      const writes = await guardWrites(page);
      await seedWatch(page, 1);
      await open(page, "/?product=watch", lang);
      const cart = page.getByTestId("cart");
      const dialog = page.getByRole("dialog");
      const line = dialog.getByTestId("cart-item");
      await expect(cart).toHaveAttribute("data-count", "1");
      await cart.press("Enter");
      const committed = await storedBasket(page);
      const decrease = line.getByRole("button", { name: text.decrease });
      await expect(decrease).toBeDisabled();
      await decrease.click({ force: true });
      expect(await storedBasket(page)).toBe(committed);

      await page.evaluate((key) => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (value, itemKey) {
          const request = put.call(this, value, itemKey);
          if (this.name === "guest" && itemKey === key)
            this.transaction.abort();
          return request;
        };
      }, basketKey);
      await line.getByRole("button", { name: text.increase }).press("Enter");
      await expect(dialog.getByRole("alert")).toContainText(text.warning);
      await expect(line.locator(".stepper b")).toHaveText("2");
      expect(await storedBasket(page)).toBe(committed);

      await page.reload();
      await expect(cart).toHaveAttribute("data-count", "1");
      await cart.press("Enter");
      await expect(dialog.getByRole("alert")).toHaveCount(0);
      await expect(line.locator(".stepper b")).toHaveText("1");
      expect(await storedBasket(page)).toBe(committed);
      expect(writes).toEqual([]);
    },
  );

  test(
    "WEB-010/013 open the editorial store and scope its public catalog " + lang,
    async ({ page, request }, info) => {
      const tile = page
        .locator("#stores")
        .getByRole("link", { name: new RegExp(text.store) });
      const products = page.locator("main").getByTestId("product-link");
      const expected = ["airpods", "charger", "ipad", "iphone", "watch"];

      await test.step("Open the homepage store with the keyboard", async () => {
        await open(page, "/", lang);
        await tile.focus();
        await expect(tile).toBeFocused();
        await page.screenshot({ path: info.outputPath("store-discovery.png") });
        await tile.press("Enter");
        await expect(page).toHaveURL(/\?store=apple$/);
      });

      await test.step("Only the public fixtures for that store appear", async () => {
        await expect(products).toHaveCount(expected.length);
        const slugs = await products.evaluateAll((links) =>
          links
            .map((link) =>
              new URL((link as HTMLAnchorElement).href).searchParams.get(
                "product",
              ),
            )
            .sort(),
        );
        expect(slugs).toEqual(expected);
        for (const product of await products.all())
          await expect(product).toContainText(text.store);
        const response = await request.get("/api/catalog?store=apple");
        expect(response.status()).toBe(200);
        const body = await response.json();
        expect(body.count).toBe(expected.length);
        expect(
          body.items.map((item: { slug: string }) => item.slug).sort(),
        ).toEqual(expected);
        expect(body.items.map((item: { store: string }) => item.store)).toEqual(
          expected.map(() => "apple"),
        );
        expect(JSON.stringify(body)).not.toMatch(
          /restricted-fixture-marker|draft-demo|inactive-demo|internalCost/i,
        );
        await page.screenshot({ path: info.outputPath("store-catalog.png") });
      });

      await test.step("Follow the seller link and check browser Back", async () => {
        await products.getByText(text.watch, { exact: true }).click();
        await expect(page.getByTestId("product-title")).toHaveText(text.watch);
        await page.locator("#product-store").press("Enter");
        await expect(page).toHaveURL(/\?store=apple$/);
        await expect(products).toHaveCount(expected.length);
        await page.goBack();
        await expect(page.getByTestId("product-title")).toHaveText(text.watch);
      });

      await test.step("Unknown stores and restricted products provide no private results", async () => {
        for (const query of [
          "?store=missing-demo-store",
          "?store=apple&q=restricted-fixture-marker",
        ]) {
          const response = await request.get("/api/catalog" + query);
          expect(response.status()).toBe(200);
          expect(await response.json()).toEqual({ count: 0, items: [] });
          await page.goto("/" + query);
          await expect(page.getByTestId("result-status")).toBeVisible();
          await expect(products).toHaveCount(0);
        }
        for (const slug of ["draft-demo", "inactive-demo"]) {
          const response = await request.get("/api/catalog?product=" + slug);
          expect(response.status()).toBe(404);
          expect(await response.json()).toEqual({ count: 0, items: [] });
          await page.goto("/?product=" + slug);
          await expect(page.getByTestId("unavailable")).toBeVisible();
          await expect(page.getByTestId("add-cart")).toHaveCount(0);
        }
      });
    },
  );

  test(
    `WEB-022/039 adds one from a card and the chosen quantity from detail · ${lang}`,
    async ({ page }, info) => {
      const writes: string[] = [];
      await page.route("**/*", async (route) => {
        const request = route.request();
        const method = request.method();
        if (method === "GET" || method === "HEAD") {
          await route.fallback();
          return;
        }
        writes.push(`${method} ${new URL(request.url()).pathname}`);
        await route.abort();
      });

      const activate = (control: Locator) =>
        info.project.name === "phone" ? control.tap() : control.press("Enter");
      await open(page, "/?store=apple", lang);
      const link = page.locator("#item-watch");
      const card = page.locator("article").filter({ has: link });
      const addLabel = lang === "ar" ? "أضف إلى السلة" : "Add to cart";
      const cardAdd = card.getByRole("button", {
        name: `${addLabel} ${text.watch}`,
        exact: true,
      });
      const cart = page.getByTestId("cart");
      await expect(cart).toHaveAttribute("data-count", "0");
      await activate(cardAdd);
      await expect(cart).toHaveAttribute("data-count", "1");
      await expect(cardAdd).toHaveAccessibleDescription(
        lang === "ar" ? "في السلة: 1" : "In cart: 1",
      );
      await expect(page).toHaveURL(/\?store=apple$/);

      await activate(link);
      await expect(page.getByTestId("product-title")).toHaveText(text.watch);
      const detailQuantity = page.locator("main .detail .stepper");
      const increase = detailQuantity.getByRole("button", { name: text.increase });
      await expect(detailQuantity.locator("b")).toHaveText("1");
      await activate(increase);
      await activate(increase);
      await expect(detailQuantity.locator("b")).toHaveText("3");
      await expect(cart).toHaveAttribute("data-count", "1");
      await activate(page.getByTestId("add-cart"));
      await expect(cart).toHaveAttribute("data-count", "4");

      await page.reload();
      await expect(cart).toHaveAttribute("data-count", "4");
      await activate(cart);
      const line = page.getByRole("dialog").getByTestId("cart-item");
      await expect(line).toHaveCount(1);
      await expect(line.getByRole("link", { name: text.watch, exact: true }))
        .toHaveAttribute("href", "?product=watch");
      await expect(line.locator(".stepper b")).toHaveText("4");
      expect(writes).toEqual([]);
    },
  );

  test(
    "WEB-039/047/048 add, edit, remove, undo and persist a guest basket line " +
      lang,
    async ({ page, request }, info) => {
      const mutations: string[] = [];
      const browserErrors: string[] = [];
      page.on("pageerror", (error) => browserErrors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error") browserErrors.push(message.text());
      });
      page.on("request", (sent) => {
        const path = new URL(sent.url()).pathname;
        if (
          path.startsWith("/api/") &&
          /^(POST|PUT|PATCH|DELETE)$/.test(sent.method())
        )
          mutations.push(sent.method() + " " + path);
      });
      const cart = page.getByTestId("cart");
      const dialog = page.getByRole("dialog");
      const line = dialog.getByTestId("cart-item");
      const empty = dialog.getByText(text.empty, { exact: true });
      const undo = dialog.getByRole("button", { name: text.undo, exact: true });
      const increase = line.getByRole("button", { name: text.increase });
      const decrease = line.getByRole("button", { name: text.decrease });
      const estimate = (label: string) =>
        dialog
          .locator("dl > div")
          .filter({
            has: page.getByText(label, { exact: true }),
          })
          .locator("dd");

      async function expectLine(
        count: number,
        amount: string,
        savings: string,
      ) {
        await expect(cart).toHaveAttribute("data-count", String(count));
        await expect(line).toHaveCount(1);
        await expect(
          line.getByRole("link", { name: text.watch }),
        ).toBeVisible();
        await expect(line.locator(".stepper b")).toHaveText(String(count));
        await expect(
          line.getByText(amount + " " + text.currency, { exact: true }),
        ).toBeVisible();
        await expect(estimate(text.subtotal)).toHaveText(
          amount + " " + text.currency,
        );
        await expect(estimate(text.savings)).toHaveText(
          savings + " " + text.currency,
        );
      }

      await test.step("Add two and verify the immediate prompt identifies product and quantity", async () => {
        await open(page, "/?product=watch", lang);
        await cart.press("Enter");
        await expect(empty).toBeVisible();
        await expect(dialog.getByRole("alert")).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("product-title")).toHaveText(text.watch);
        const detail = page.locator("main .stepper");
        const lower = detail.getByRole("button", { name: text.decrease });
        await expect(lower).toBeDisabled();
        // A native disabled button cannot take keyboard focus.
        await lower.click({ force: true });
        await expect(detail.locator("b")).toHaveText("1");
        await expect(cart).toHaveAttribute("data-count", "0");
        await detail
          .getByRole("button", { name: text.increase })
          .press("Enter");
        await expect(detail.locator("b")).toHaveText("2");
        await page.getByTestId("add-cart").press("Enter");
        await expect(cart).toHaveAttribute("data-count", "2");
        const prompt = page.locator("main .feedback").getByRole("status");
        await expect(prompt).toBeVisible();
        const feedback = page.locator("main .feedback");
        await expect(feedback).toBeInViewport({ ratio: 1 });
        await page.screenshot({
          path: info.outputPath("add-confirmation.png"),
        });
        await expect.soft(prompt).toContainText(text.watch, { timeout: 1000 });
        await expect.soft(prompt).toContainText(/\b2\b|٢/, { timeout: 1000 });
        const add = page.getByTestId("add-cart");
        await expect(add).toBeFocused();
        await expect(add).toHaveCSS("outline-style", "solid");
        const addUndo = feedback.getByRole("button", { name: text.undo });
        await expect(addUndo).toBeInViewport({ ratio: 1 });
        const bounds = await addUndo.boundingBox();
        expect(bounds?.width).toBeGreaterThanOrEqual(44);
        expect(bounds?.height).toBeGreaterThanOrEqual(44);
        for (const control of [add, addUndo]) {
          await expect(control).toBeInViewport({ ratio: 1 });
          const receivesPointer = await control.evaluate((button) => {
            const { x, y, width, height } = button.getBoundingClientRect();
            return button.contains(
              document.elementFromPoint(x + width / 2, y + height / 2),
            );
          });
          expect.soft(receivesPointer).toBe(true);
        }
        await page.keyboard.press("Tab");
        await expect(addUndo).toBeFocused();
        await expect(addUndo).toHaveCSS("outline-style", "solid");
        await page.screenshot({ path: info.outputPath("add-undo-focus.png") });
        const audit = await new AxeBuilder({ page })
          .include("main .feedback")
          .analyze();
        expect.soft(audit.violations).toEqual([]);
      });

      await test.step("Edit with the keyboard and check the line and estimate", async () => {
        await cart.press("Enter");
        await expectLine(2, "2,998.00", "400.00");
        await decrease.press("Enter");
        await expectLine(1, "1,499.00", "200.00");
        await expect(decrease).toBeDisabled();
        await expect(decrease).toBeFocused();
        await decrease.press("Space");
        await expectLine(1, "1,499.00", "200.00");
        await increase.press("Enter");
        await expectLine(2, "2,998.00", "400.00");
        await increase.press("Enter");
        await expectLine(3, "4,497.00", "600.00");
        await page.screenshot({ path: info.outputPath("basket-edited.png") });
      });

      await test.step("Remove the last line, undo once and reload the restored basket", async () => {
        await line.getByRole("button", { name: text.remove }).press("Enter");
        await expect(cart).toHaveAttribute("data-count", "0");
        await expect(empty).toBeVisible();
        await expect(line).toHaveCount(0);
        await expect(undo).toBeFocused();
        await expect(undo).toHaveCSS("outline-style", "solid");
        await page.screenshot({
          path: info.outputPath("basket-empty-with-undo.png"),
        });
        await undo.press("Enter");
        await expectLine(3, "4,497.00", "600.00");
        await expect(undo).toHaveCount(0);
        await expect(dialog.locator(":focus")).toHaveCount(1);
        await page.keyboard.press("Escape");
        await expect(cart).toBeFocused();
        await page.reload();
        await expect(page.locator("html")).toHaveAttribute("dir", text.dir);
        await expect(cart).toHaveAttribute("data-count", "3");
        await cart.press("Enter");
        await expectLine(3, "4,497.00", "600.00");
        await expect(undo).toHaveCount(0);
      });

      await test.step("An unreadable saved basket does not appear genuinely empty", async () => {
        await page.addInitScript(() => {
          const read = Storage.prototype.getItem;
          Storage.prototype.getItem = function (key: string) {
            if (key === "souqak.demo.v1")
              throw new Error("Synthetic storage read denial");
            return read.call(this, key);
          };
        });
        await page.reload();
        await expect(page.locator("main").getByRole("alert")).toContainText(
          text.warning,
        );
        await cart.press("Enter");
        await expect(dialog.getByRole("alert")).toContainText(text.warning);
        await page.screenshot({
          path: info.outputPath("basket-storage-unreadable.png"),
        });
        await expect.soft(empty).not.toBeVisible({ timeout: 1000 });
        const audit = await new AxeBuilder({ page })
          .include("dialog[open]")
          .analyze();
        expect.soft(audit.violations).toEqual([]);
      });

      await test.step("Guest operations stay device-only and the catalog rejects writes", async () => {
        expect(browserErrors).toEqual([]);
        expect(mutations).toEqual([]);
        for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
          const response = await request.fetch("/api/catalog", { method });
          expect(response.status()).toBe(405);
        }
      });
    },
  );

  test(
    "WEB-048 malformed saved basket stays unreadable until a successful retry " +
      lang,
    async ({ page }, info) => {
      const key = "souqak.demo.v1";
      await page.addInitScript(
        (key) => localStorage.setItem(key, "{broken"),
        key,
      );
      await open(page, "/?product=watch", lang);
      const cart = page.getByTestId("cart");
      await cart.press("Enter");
      const dialog = page.getByRole("dialog");
      const empty = dialog.getByText(text.empty, { exact: true });
      await expect(dialog.getByRole("alert")).toContainText(text.warning);
      await expect.soft(empty).not.toBeVisible({ timeout: 1000 });
      await page.screenshot({
        path: info.outputPath("basket-storage-malformed.png"),
      });
      expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe(
        "{broken",
      );

      await page.evaluate((key) => {
        localStorage.setItem(key, JSON.stringify({ items: {}, saved: [] }));
        window.dispatchEvent(new Event("focus"));
      }, key);
      await expect(dialog.getByRole("alert")).toHaveCount(0);
      await expect(empty).toBeVisible();
      await page.screenshot({
        path: info.outputPath("basket-empty-after-retry.png"),
      });
    },
  );

  test(
    "WEB-039 announces the committed increase when the basket fills during an add " +
      lang,
    async ({ page }) => {
      const key = "souqak.demo.v1";
      await page.addInitScript((key) => {
        localStorage.setItem(
          key,
          JSON.stringify({ items: { watch: 97 }, saved: [] }),
        );
      }, key);
      await open(page, "/?product=watch", lang);
      const cart = page.getByTestId("cart");
      await expect(cart).toHaveAttribute("data-count", "97");
      const detail = page.locator("main .stepper");
      await detail.getByRole("button", { name: text.increase }).press("Enter");
      await expect(detail.locator("b")).toHaveText("2");

      // Simulate an edit that holds the guest lock and commits before the queued add.
      await page.evaluate(async (key) => {
        await new Promise<void>((held) => {
          void navigator.locks.request(key, async () => {
            const release = new Promise<void>((done) => {
              document.addEventListener(
                "release-basket-fixture",
                () => done(),
                { once: true },
              );
            });
            held();
            await release;
            await new Promise<void>((done, fail) => {
              const open = indexedDB.open(key, 1);
              open.onerror = () => fail(open.error);
              open.onsuccess = () => {
                const db = open.result;
                const tx = db.transaction("guest", "readwrite");
                tx.objectStore("guest").put(
                  JSON.stringify({ items: { watch: 98 }, saved: [] }),
                  key,
                );
                tx.oncomplete = () => {
                  db.close();
                  done();
                };
                tx.onabort = () => {
                  db.close();
                  fail(tx.error);
                };
              };
            });
          });
        });
      }, key);
      const add = page.getByTestId("add-cart");
      await add.press("Enter");
      await page.evaluate(() =>
        document.dispatchEvent(new Event("release-basket-fixture")),
      );
      await expect(cart).toHaveAttribute("data-count", "99");
      const feedback = page.locator("main .feedback");
      const message = feedback.getByRole("status");
      await expect.soft(message).toContainText(text.watch, { timeout: 1000 });
      await expect.soft(message).toContainText(/\b1\b|١/, { timeout: 1000 });
      await feedback.getByRole("button", { name: text.undo }).press("Enter");
      await expect(cart).toHaveAttribute("data-count", "98");
      await expect(add).toBeFocused();
    },
  );
}
