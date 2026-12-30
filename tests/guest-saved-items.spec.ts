import { expect, test, type Page } from "@playwright/test";

const product = "?product=iphone";
const deviceKey = "souqak.demo.v1";

function readCommittedSaves(page: Page) {
  return page.evaluate((key) => new Promise<{ revision: string; saved: string[] }>((resolve, reject) => {
    const open = indexedDB.open(key);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains("guest")) {
        db.close();
        reject(new Error("Guest storage has no committed records"));
        return;
      }
      const transaction = db.transaction("guest", "readonly");
      const read = transaction.objectStore("guest").get(key);
      transaction.onabort = () => {
        db.close();
        reject(transaction.error);
      };
      transaction.oncomplete = () => {
        db.close();
        try {
          resolve(JSON.parse(read.result));
        } catch (error) {
          reject(error);
        }
      };
    };
  }), deviceKey);
}

async function openGuestCatalog(page: Page, lang: "ar" | "en", baseURL: string) {
  const writeAttempts: string[] = [];
  const origin = new URL(baseURL).origin;
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin && !["GET", "HEAD", "OPTIONS"].includes(request.method())) {
      writeAttempts.push(request.method() + " " + url.pathname);
      await route.abort();
      return;
    }
    await route.continue();
  });
  await page.context().addCookies([{ name: "souqak-lang", value: lang, url: origin }]);
  await page.goto("/");
  await page.getByTestId("category-electronics").click();
  await expect(page).toHaveURL(/\?category=electronics$/);
  return writeAttempts;
}

function catalogCard(page: Page) {
  return page.locator("main article").filter({
    has: page.getByTestId("product-link").and(page.locator(`[href="${product}"]`)),
  });
}

async function checkSavedDrawer(page: Page, lang: "ar" | "en", saved: boolean) {
  await page.getByTestId("saved").click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toBeVisible();
  const items = drawer.getByTestId("product-link");
  await expect(items).toHaveCount(saved ? 1 : 0);
  if (saved) await expect(items).toHaveAttribute("href", product);
  await drawer.getByRole("button", { name: lang === "ar" ? "إغلاق" : "Close", exact: true }).click();
  await expect(drawer).toBeHidden();
}

for (const lang of ["ar", "en"] as const) {
  test(`WEB-021/040 guest saves and removes the same item from card and detail (${lang})`, async ({
    page, baseURL,
  }) => {
    const writeAttempts = await openGuestCatalog(page, lang, baseURL!);
    const listingURL = page.url();
    const card = catalogCard(page);
    const cardSave = card.locator("button.save");
    const detailSave = page.locator(".gallery button.save");

    await expect(cardSave).toHaveAttribute("aria-pressed", "false");
    await cardSave.click();
    await expect(cardSave).toHaveAttribute("aria-pressed", "true");
    await checkSavedDrawer(page, lang, true);

    await card.getByTestId("product-link").click();
    await expect(detailSave).toHaveAttribute("aria-pressed", "true");
    await detailSave.click();
    await expect(detailSave).toHaveAttribute("aria-pressed", "false");
    await checkSavedDrawer(page, lang, false);

    await detailSave.click();
    await expect(detailSave).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(detailSave).toHaveAttribute("aria-pressed", "true");
    await checkSavedDrawer(page, lang, true);

    await page.goto(listingURL);
    await expect(cardSave).toHaveAttribute("aria-pressed", "true");
    const beforeRemoval = await readCommittedSaves(page);
    expect(beforeRemoval.revision).toMatch(/\S/);
    expect(beforeRemoval.saved).toContain("iphone");
    await cardSave.click();
    await expect(cardSave).toHaveAttribute("aria-pressed", "false");

    const removed = await readCommittedSaves(page);
    expect(removed.revision).toMatch(/\S/);
    expect(removed.revision).not.toBe(beforeRemoval.revision);
    expect(removed.saved).toEqual([]);

    await page.reload();
    // The cart's empty message is rendered only after successful device hydration.
    await page.getByTestId("cart").click();
    const cart = page.getByRole("dialog");
    await expect(cart.getByText(lang === "ar" ? "السلة فارغة" : "Your cart is empty", {
      exact: true,
    })).toBeVisible();
    await cart.getByRole("button", { name: lang === "ar" ? "إغلاق" : "Close", exact: true }).click();
    expect(await readCommittedSaves(page)).toEqual(removed);
    await checkSavedDrawer(page, lang, false);
    await expect(cardSave).toHaveAttribute("aria-pressed", "false");
    expect(writeAttempts).toEqual([]);
  });

  test(`WEB-021/040 a failed device write warns and preserves the committed save (${lang})`, async ({
    page, baseURL,
  }) => {
    const writeAttempts = await openGuestCatalog(page, lang, baseURL!);
    const card = catalogCard(page);
    await card.locator("button.save").click();
    await expect(card.locator("button.save")).toHaveAttribute("aria-pressed", "true");
    await card.getByTestId("product-link").click();

    const detailSave = page.locator(".gallery button.save");
    await expect(detailSave).toHaveAttribute("aria-pressed", "true");
    const warning = page.getByRole("alert").filter({
      hasText: lang === "ar"
        ? "تعذّر الوصول إلى الحفظ المحلي. قد تفقد تغييراتك عند إعادة التحميل."
        : "Device storage is unavailable. Reloading may lose changes.",
    });
    await expect(warning).toHaveCount(0);
    // Refuse writes to the guest record while leaving device reads available.
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, key) {
        if (this.name === "guest" && key === "souqak.demo.v1") {
          throw new DOMException("Synthetic write refusal", "QuotaExceededError");
        }
        return put.call(this, value, key);
      };
    });

    await detailSave.click();
    await expect(warning).toBeVisible();
    await expect(detailSave).toHaveAttribute("aria-pressed", "false");
    await checkSavedDrawer(page, lang, false);

    await page.reload();
    await expect(detailSave).toHaveAttribute("aria-pressed", "true");
    await expect(warning).toHaveCount(0);
    await checkSavedDrawer(page, lang, true);
    expect(writeAttempts).toEqual([]);
  });
}
