import { test, expect, type Page } from "@playwright/test";
async function failNextWrite(page: Page) {
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === "guest") {
        IDBObjectStore.prototype.put = put;
        throw new Error("Simulated quota failure");
      }
      return put.call(this, value, key);
    };
  });
}
async function blockReads(page: Page, blocked: boolean) {
  await page.evaluate((block) => {
    if (!block) {
      Reflect.get(window, "restoreReads")();
      return;
    }
    const read = Storage.prototype.getItem;
    Object.defineProperty(Storage.prototype, "getItem", {
      configurable: true,
      value: function (key: string) {
        if (key === "souqak.demo.v1") throw Error("Read refused");
        return read.call(this, key);
      },
    });
    Object.defineProperty(window, "restoreReads", {
      configurable: true,
      value: () =>
        Object.defineProperty(Storage.prototype, "getItem", {
          configurable: true,
          writable: true,
          value: read,
        }),
    });
  }, blocked);
}
async function addPhone(page: Page) {
  await page.goto("/?product=iphone");
  await page.getByTestId("add-cart").click();
  await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "1");
}
async function failedFavorite(page: Page) {
  await failNextWrite(page);
  await page.locator(".gallery .save").click();
  await expect(page.locator("main [role=alert]")).toBeVisible();
  await expect(page.locator(".gallery .save")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
}
async function refocus(page: Page) {
  await page.evaluate(async () => {
    window.dispatchEvent(new Event("focus"));
    await navigator.locks.request("souqak.demo.v1", () => {});
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
}
test.use({ reducedMotion: "reduce" });
test("an unreadable clear from a second tab cannot restore prior guest data", async ({
  page,
  context,
}) => {
  await addPhone(page);
  await page.goto("/?product=watch");
  await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "1");
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.getByTestId("cart")).toHaveAttribute("data-count", "1");
  await failedFavorite(page);
  await blockReads(page, true);
  await other.getByTestId("cart").click();
  await other.getByTestId("clear-device").click();
  await other.getByTestId("confirm-clear").click();
  await expect(other.getByTestId("cleared")).toBeVisible();
  await refocus(page);
  await blockReads(page, false);
  await page
    .getByTestId("add-cart")
    .evaluate((el) => (el as HTMLButtonElement).click());
  await expect(other.getByTestId("cart")).not.toHaveAttribute(
    "data-count",
    "0",
  );
  for (const tab of [page, other]) {
    await tab.reload();
    await tab.getByTestId("cart").click();
    await expect(tab.locator("dialog a[href='?product=watch']")).toBeVisible();
    await expect.soft(tab.getByTestId("cart-item")).toHaveCount(1);
    await tab.keyboard.press("Escape");
    await tab.getByTestId("saved").click();
    await expect.soft(tab.locator("dialog article")).toHaveCount(0);
  }
});
test("pending edits and the warning survive a focus read of the same revision", async ({
  page,
}) => {
  await addPhone(page);
  await failedFavorite(page);
  await refocus(page);
  await expect(page.locator(".gallery .save")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("main [role=alert]")).toBeVisible();
});
test("Undo after a refused write removes the pending item and keeps the prior cart", async ({
  page,
}) => {
  await addPhone(page);
  await failedFavorite(page);
  await page.locator("main .feedback button").click();
  await expect(page.locator(".gallery .save")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(page.locator("main [role=alert]")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "1");
  await expect(page.locator(".gallery .save")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});
test("denied lock before callback keeps a single edit in memory and warns", async ({
  page,
}) => {
  await page.goto("/?product=watch");
  await page.evaluate(() =>
    Object.defineProperty(navigator.locks, "request", {
      value: () => Promise.reject(Error("refused")),
    }),
  );
  await page.getByTestId("add-cart").click();
  await expect(page.locator("main [role=alert]")).toBeVisible();
  await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "1");
  await page.getByTestId("cart").click();
  await page.getByTestId("clear-device").click();
  await page.getByTestId("confirm-clear").click();
  await expect(page.locator(".devicePrivacy [role=alert]")).toBeVisible();
  await expect(page.getByTestId("cleared")).toHaveCount(0);
});
test("storage warning recovers on an empty successful read", async ({
  page,
}) => {
  await page.goto("/");
  await blockReads(page, true);
  await refocus(page);
  await expect(page.locator("main [role=alert]")).toBeVisible();
  await blockReads(page, false);
  await refocus(page);
  await expect(page.locator("main [role=alert]")).toHaveCount(0);
});
test("malformed catalog rows recover through Retry without dropping filters", async ({
  page,
}) => {
  await page.goto("/");
  await page.route(
    "**/api/catalog?*",
    (route) => route.fulfill({ json: { count: 1, items: [null] } }),
    { times: 1 },
  );
  await page.getByTestId("category-electronics").click();
  await expect(page.getByTestId("retry")).toBeVisible();
  await page.getByTestId("retry").press("Enter");
  await expect(page.getByTestId("product-link")).toHaveCount(6);
  await expect(page.locator("aside select[name=category]")).toHaveValue(
    "electronics",
  );
});
