import { expect, test, type Page } from "@playwright/test";

const product = "?product=iphone";
const deviceKey = "souqak.demo.v1";

test.use({ serviceWorkers: "block" });

function readCommittedGuestRecord(page: Page) {
  return page.evaluate((key) => new Promise<string | null | undefined>((resolve, reject) => {
    const open = indexedDB.open(key);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction("guest", "readonly");
      const read = transaction.objectStore("guest").get(key);
      transaction.onabort = () => {
        db.close();
        reject(transaction.error);
      };
      transaction.oncomplete = () => {
        db.close();
        resolve(read.result);
      };
    };
  }), deviceKey);
}

async function waitForDeviceHydration(page: Page, ar: boolean) {
  await page.getByTestId("cart").click();
  const cart = page.getByRole("dialog");
  // An unchecked heart alone also matches the initial render before IndexedDB is read.
  await expect(cart.getByText(ar ? "السلة فارغة" : "Your cart is empty", {
    exact: true,
  })).toBeVisible();
  await cart.getByRole("button", { name: ar ? "إغلاق" : "Close", exact: true }).click();
}

for (const lang of ["ar", "en"] as const) {
  test(`WEB-021/040 focus recovery keeps the committed save announcement stable (${lang})`, async ({ page, baseURL }) => {
    const ar = lang === "ar";
    await page.context().addCookies([{ name: "souqak-lang", value: lang, url: new URL(baseURL!).origin }]);
    await page.goto("/");
    await page.getByTestId("category-electronics").click();
    const main = page.getByRole("main");
    const productLink = page.getByTestId("product-link").and(page.locator(`[href="${product}"]`));
    const save = main.locator("article").filter({ has: productLink }).locator("button.save");
    const warning = main.getByRole("alert");
    const success = main.getByRole("status").filter({ hasText: ar ? /^تم التعديل$/ : /^Updated$/ });
    const undo = main.getByRole("button", { name: ar ? "تراجع" : "Undo", exact: true });
    await waitForDeviceHydration(page, ar);
    await expect(save).toHaveAttribute("aria-pressed", "false");
    await save.click();
    await expect(success).toBeVisible();
    const committed = await readCommittedGuestRecord(page);
    expect(committed).toBeTruthy();

    await page.evaluate((key) => {
      const get = IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get = function (recordKey) {
        if (this.name === "guest" && recordKey === key) {
          throw new DOMException("Synthetic read failure", "UnknownError");
        }
        return get.call(this, recordKey);
      };
      window.addEventListener("restore-guest-read", () => {
        IDBObjectStore.prototype.get = get;
      }, { once: true });
      window.dispatchEvent(new Event("focus"));
    }, deviceKey);
    await expect(warning).toBeVisible();
    await expect(success).toBeVisible();

    await page.evaluate(() => {
      window.dispatchEvent(new Event("restore-guest-read"));
      window.dispatchEvent(new Event("focus"));
    });
    await expect(warning).toHaveCount(0);
    await expect(success).toBeVisible();
    expect(await readCommittedGuestRecord(page)).toBe(committed);

    await undo.click();
    await expect(save).toHaveAttribute("aria-pressed", "false");
    await expect(success).toHaveCount(0);
    const undone = await readCommittedGuestRecord(page);
    expect(undone).not.toBe(committed);
    expect(JSON.parse(undone!).saved).toEqual([]);
  });

  for (const surface of ["card", "detail"] as const) {
    test(`WEB-021/040 guest sees a refused ${surface} save-on (${lang})`, async ({ page, baseURL }) => {
      const ar = lang === "ar";
      const origin = new URL(baseURL!).origin;
      const writeAttempts: string[] = [];
      await page.route("**/*", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin === origin && !["GET", "HEAD", "OPTIONS"].includes(request.method())) {
          writeAttempts.push(`${request.method()} ${url.pathname}`);
          await route.abort();
          return;
        }
        await route.continue();
      });
      await page.context().addCookies([{ name: "souqak-lang", value: lang, url: origin }]);
      await page.goto("/");
      await page.getByTestId("category-electronics").click();
      await expect(page).toHaveURL(/\?category=electronics$/);
      const listingURL = page.url();
      const productLink = page.getByTestId("product-link").and(page.locator(`[href="${product}"]`));
      const card = page.locator("main article").filter({ has: productLink });
      const cardSave = card.locator("button.save");
      const detailSave = page.locator(".gallery button.save");
      const save = surface === "card" ? cardSave : detailSave;
      if (surface === "detail") await card.getByTestId("product-link").click();

      await waitForDeviceHydration(page, ar);
      await expect(save).toHaveAttribute("aria-pressed", "false");
      const before = await readCommittedGuestRecord(page);
      expect(before).toBeUndefined();
      const main = page.getByRole("main");
      const warning = main.getByRole("alert").filter({
        hasText: ar
          ? "تعذّر الوصول إلى الحفظ المحلي. قد تفقد تغييراتك عند إعادة التحميل."
          : "Device storage is unavailable. Reloading may lose changes.",
      });
      await expect(warning).toHaveCount(0);
      await page.evaluate((key) => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (value, recordKey) {
          if (this.name === "guest" && recordKey === key) {
            throw new DOMException("Synthetic write refusal", "QuotaExceededError");
          }
          return put.call(this, value, recordKey);
        };
      }, deviceKey);

      await save.click();
      await expect(warning).toBeVisible();
      const success = main.getByRole("status").filter({ hasText: ar ? /^تم التعديل$/ : /^Updated$/ });
      // Keep checking durable state even when the warning and success status appear together.
      expect.soft(await success.count(), "A refused save must not announce success").toBe(0);
      expect.soft(await readCommittedGuestRecord(page)).toBe(before);

      await page.reload();
      await waitForDeviceHydration(page, ar);
      await expect(save).toHaveAttribute("aria-pressed", "false");
      expect(await readCommittedGuestRecord(page)).toBe(before);

      await page.goto(listingURL);
      await waitForDeviceHydration(page, ar);
      await expect(cardSave).toHaveAttribute("aria-pressed", "false");
      expect(await readCommittedGuestRecord(page)).toBe(before);
      await page.getByTestId("saved").click();
      const saved = page.getByRole("dialog");
      await expect(saved.getByText(ar ? "لم تحفظ أي منتج بعد." : "You have no saved items yet.", {
        exact: true,
      })).toBeVisible();
      expect(writeAttempts).toEqual([]);
    });
  }
}
