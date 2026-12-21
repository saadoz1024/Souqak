import { expect, test, type Page } from "@playwright/test";

const copy = {
  en: {
    dir: "ltr",
    cart: "Shopping cart",
    checkout: "Checkout",
    preview: "Checkout preview",
    open: "Open checkout preview",
    gift: "Mark selected items as a gift",
    delivery: "Sample delivery option",
    review: "Review preview choices",
    edit: "Edit preview choices",
    error: "Choose a sample delivery option.",
    standard: "Sample standard delivery",
    express: "Sample express delivery",
    card: "Credit or debit card — unavailable",
    cash: "Cash on delivery — unavailable",
    cancel: "Back to basket",
    selected: "Selected items",
    watch: "Apple Watch",
    iphone: "Apple iPhone 17, 256 GB",
    empty: "Your cart is empty",
  },
  ar: {
    dir: "rtl",
    cart: "سلة التسوق",
    checkout: "إتمام الطلب",
    preview: "معاينة إتمام الطلب",
    open: "فتح معاينة إتمام الطلب",
    gift: "تحديد المنتجات المختارة كهدية",
    delivery: "خيار التوصيل التجريبي",
    review: "مراجعة خيارات المعاينة",
    edit: "تعديل خيارات المعاينة",
    error: "اختر خيار توصيل تجريبيًا.",
    standard: "توصيل عادي تجريبي",
    express: "توصيل سريع تجريبي",
    card: "بطاقة ائتمان أو خصم — غير متاحة",
    cash: "الدفع عند الاستلام — غير متاح",
    cancel: "العودة إلى السلة",
    selected: "المنتجات المختارة",
    watch: "ساعة آبل الذكية",
    iphone: "آيفون 17 مع معالج A19، سعة 256 جيجابايت",
    empty: "السلة فارغة",
  },
} as const;

async function storageSnapshot(page: Page) {
  return page.evaluate(async () => {
    const guestBasketKey = "souqak.demo.v1";
    const basket = await new Promise<unknown>((resolve, reject) => {
      const open = indexedDB.open(guestBasketKey);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const transaction = db.transaction("guest");
        const read = transaction.objectStore("guest").get(guestBasketKey);
        read.onerror = () => reject(read.error);
        transaction.onabort = () => reject(transaction.error);
        transaction.oncomplete = () => {
          db.close();
          resolve(read.result);
        };
      };
    });
    return {
      basket,
      databases: (await indexedDB.databases())
        .map((database) => database.name)
        .sort(),
      caches: (await caches.keys()).sort(),
      local: Object.entries(localStorage).sort(),
      session: Object.entries(sessionStorage).sort(),
      cookie: document.cookie,
    };
  });
}

test.use({ serviceWorkers: "block" });

const optedIn = process.env.SOUQAK_LOCAL_GUEST_CHECKOUT_PREVIEW === "1";

for (const locale of ["en", "ar"] as const) {
  test.describe(locale, () => {
    const labels = copy[locale];

    test.beforeEach(async ({ context, baseURL }) => {
      if (!baseURL) throw new Error("Set the local synthetic preview URL.");
      const origin = new URL(baseURL);
      if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1")
        throw new Error(
          "The checkout preview specs require the synthetic loopback app.",
        );
      await context.route("**/*", (route) =>
        new URL(route.request().url()).origin === origin.origin
          ? route.continue()
          : route.abort(),
      );
      await context.addCookies([
        { name: "souqak-lang", value: locale, url: origin.origin },
      ]);
    });

    test("WEB-051/052/054 validates choices and keeps preview state isolated", async ({
      page,
      context,
    }) => {
      test.skip(!optedIn, "Requires the explicitly enabled local preview.");
      test.setTimeout(95000);
      const cart = page.getByTestId("cart");
      const basket = page.getByRole("dialog", {
        name: labels.cart,
        exact: true,
      });
      const preview = page.getByRole("dialog", {
        name: labels.preview,
        exact: true,
      });
      const entry = basket.getByRole("button", {
        name: labels.open,
        exact: true,
      });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));

      await test.step(
        "Wait for the localized app and synthetic basket to hydrate",
        async () => {
          await page.addInitScript(() => {
            if (sessionStorage.getItem("preview-spec-seeded")) return;
            localStorage.setItem(
              "souqak.demo.v1",
              JSON.stringify({ items: { iphone: 1, watch: 1 }, saved: [] }),
            );
            sessionStorage.setItem("preview-spec-seeded", "yes");
          });
          await page.goto("/", {
            waitUntil: "domcontentloaded",
            timeout: 25000,
          });
          await expect(page.locator("html")).toHaveAttribute("lang", locale);
          await expect(page.locator("html")).toHaveAttribute("dir", labels.dir);
          await expect(cart).toHaveAttribute("data-count", "2", {
            timeout: 15000,
          });
        },
        { timeout: 45000 },
      );

      await test.step("Exclude the second item from preview", async () => {
        await cart.press("Enter");
        await expect(
          basket.getByRole("button", { name: labels.checkout, exact: true }),
        ).toBeDisabled();
        const line = basket
          .getByTestId("cart-item")
          .filter({ hasText: labels.watch });
        const selection = line.getByRole("checkbox");
        await selection.press("Space");
        await expect(selection).not.toBeChecked();
        await expect(entry).toBeEnabled();
      });

      const before = await storageSnapshot(page);
      const requests: string[] = [];
      const track = (request: import("@playwright/test").Request) => {
        if (
          request.method() !== "GET" ||
          ["fetch", "xhr", "ping"].includes(request.resourceType())
        )
          requests.push(
            request.method() + " " + new URL(request.url()).pathname,
          );
      };
      page.on("request", track);

      await test.step("Use the keyboard to validate delivery, review, and cancel", async () => {
        await entry.press("Enter");
        await expect(preview).toBeVisible();
        await expect(preview).toHaveAttribute("dir", labels.dir);
        await expect(
          preview.getByRole("heading", { name: labels.preview, exact: true }),
        ).toBeFocused();
        const items = preview.getByRole("list", {
          name: labels.selected,
          exact: true,
        });
        await expect(items.getByRole("listitem")).toHaveCount(1);
        await expect(items).toContainText(labels.iphone);
        await expect(items).not.toContainText(labels.watch);
        await expect(preview.getByRole("textbox")).toHaveCount(0);
        expect(
          await preview.evaluate(
            (element) => element.scrollWidth <= element.clientWidth,
          ),
        ).toBe(true);
        const gift = preview.getByRole("checkbox", {
          name: labels.gift,
          exact: true,
        });
        await expect(gift).not.toBeChecked();
        await test.info().attach("checkout-choices", {
          body: await page.screenshot(),
          contentType: "image/png",
        });
        await page.keyboard.press("Tab");
        await expect(gift).toBeFocused();
        await gift.press("Space");
        const delivery = preview.getByRole("combobox", {
          name: labels.delivery,
          exact: true,
        });
        const review = preview.getByRole("button", {
          name: labels.review,
          exact: true,
        });
        await review.press("Enter");
        await expect(delivery).toBeFocused();
        await expect(delivery).toHaveAttribute("aria-invalid", "true");
        await expect(preview.getByRole("alert")).toHaveText(labels.error);
        await delivery.selectOption({ label: labels.standard });
        await expect(delivery).toHaveValue("standard");
        await delivery.selectOption({ label: labels.express });
        await expect(preview.getByRole("alert")).toHaveCount(0);
        await review.press("Enter");
        await expect(
          preview.getByText(labels.express, { exact: true }),
        ).toBeVisible();
        for (const method of [labels.card, labels.cash]) {
          await expect(
            preview.getByRole("button", { name: method, exact: true }),
          ).toBeDisabled();
        }
        await test.info().attach("checkout-payment", {
          body: await page.screenshot(),
          contentType: "image/png",
        });
        await preview
          .getByRole("button", { name: labels.edit, exact: true })
          .press("Enter");
        await expect(gift).toBeChecked();
        await expect(delivery).toHaveValue("express");
        await page.keyboard.press("Escape");
        await expect(preview).toHaveCount(0);
        await expect(entry).toBeFocused();
        await entry.press("Enter");
        await expect(gift).not.toBeChecked();
        await expect(delivery).toHaveValue("");
        await preview
          .getByRole("button", { name: labels.cancel, exact: true })
          .press("Enter");
        await expect(entry).toBeFocused();
      });

      page.off("request", track);
      expect(requests).toEqual([]);
      expect(await storageSnapshot(page)).toEqual(before);
      expect(errors).toEqual([]);

      await test.step("Another tab and a reload get fresh preview preferences", async () => {
        const other = await context.newPage();
        await other.goto("/", { waitUntil: "domcontentloaded" });
        await expect(other.getByTestId("cart")).toHaveAttribute(
          "data-count",
          "2",
        );
        await other.getByTestId("cart").press("Enter");
        const otherBasket = other.getByRole("dialog", {
          name: labels.cart,
          exact: true,
        });
        await otherBasket
          .getByRole("button", { name: labels.open, exact: true })
          .press("Enter");
        const otherPreview = other.getByRole("dialog", {
          name: labels.preview,
          exact: true,
        });
        await expect(
          otherPreview.getByRole("checkbox", {
            name: labels.gift,
            exact: true,
          }),
        ).not.toBeChecked();
        await expect(
          otherPreview.getByRole("combobox", {
            name: labels.delivery,
            exact: true,
          }),
        ).toHaveValue("");
        await other.close();
        await page.reload({ waitUntil: "domcontentloaded" });
        await expect(cart).toHaveAttribute("data-count", "2");
        await expect(preview).toHaveCount(0);
        await cart.press("Enter");
        await entry.press("Enter");
        await expect(
          preview.getByRole("checkbox", { name: labels.gift, exact: true }),
        ).not.toBeChecked();
        await expect(
          preview.getByRole("combobox", { name: labels.delivery, exact: true }),
        ).toHaveValue("");
      });
    });

    test("a direct query and an empty or unselected basket cannot open the preview", async ({
      page,
    }) => {
      test.setTimeout(65000);
      const cart = page.getByTestId("cart");
      const basket = page.getByRole("dialog", {
        name: labels.cart,
        exact: true,
      });
      const preview = page.getByRole("dialog", {
        name: labels.preview,
        exact: true,
      });
      const entry = basket.getByRole("button", {
        name: labels.open,
        exact: true,
      });
      const add = page.getByTestId("add-cart");
      await test.step(
        "Wait for the localized product before opening the basket",
        async () => {
          await page.goto("/?product=iphone&checkout=preview", {
            waitUntil: "domcontentloaded",
            timeout: 25000,
          });
          await expect(add).toBeEnabled({ timeout: 15000 });
          await expect(page.locator("html")).toHaveAttribute("lang", locale);
        },
        { timeout: 45000 },
      );
      await expect(preview).toHaveCount(0);
      await cart.press("Enter");
      await expect(basket).toBeVisible();
      await expect(
        basket.getByText(labels.empty, { exact: true }),
      ).toBeVisible();
      await expect(entry).toHaveCount(0);
      await page.keyboard.press("Escape");
      await add.click();
      await expect(cart).toHaveAttribute("data-count", "1");
      await cart.press("Enter");
      if (optedIn) await expect(entry).toBeEnabled();
      else await expect(entry).toHaveCount(0);
      const selection = basket.getByTestId("cart-item").getByRole("checkbox");
      await selection.press("Space");
      await expect(selection).not.toBeChecked();
      await expect(entry).toHaveCount(0);
      await expect(
        basket.getByRole("button", { name: labels.checkout, exact: true }),
      ).toBeDisabled();
      await expect(preview).toHaveCount(0);
    });
  });
}
