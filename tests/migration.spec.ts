import { test, expect } from "@playwright/test";
const key = "souqak.demo.v1";
test("import legacy cart once and clear both stores", async ({ page }) => {
  await page.addInitScript((k) => {
    if (!sessionStorage.getItem("prepared")) {
      localStorage.setItem(
        k,
        JSON.stringify({
          items: { iphone: 3, hidden: 2 },
          saved: ["watch", "hidden"],
        }),
      );
      sessionStorage.setItem("prepared", "yes");
    }
  }, key);
  await page.goto("/");
  await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "3");
  await page.getByTestId("saved").click();
  await expect(page.locator("dialog article")).toHaveCount(1);
  await page.getByTestId("clear-device").click();
  await page.getByTestId("confirm-clear").click();
  await expect(page.getByTestId("cleared")).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBeNull();
  await page.reload();
  await page.getByTestId("saved").click();
  await expect(page.locator("dialog article")).toHaveCount(0);
  await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "0");
});
test("malformed legacy value cannot poison later persisted edits", async ({
  page,
}) => {
  await page.addInitScript((k) => {
    if (!sessionStorage.getItem("prepared")) {
      localStorage.setItem(k, "{broken");
      sessionStorage.setItem("prepared", "yes");
    }
  }, key);
  await page.goto("/?product=iphone");
  await expect(page.locator("main [role=alert]")).toBeVisible();
  await page.getByTestId("add-cart").click();
  await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "1");
  await page.reload();
  await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "1");
});
test("refused clearing reports failure without pretending removal", async ({
  page,
}) => {
  await page.addInitScript((k) => {
    const remove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (id) {
      if (id === k) throw Error("blocked");
      remove.call(this, id);
    };
  }, key);
  await page.goto("/?product=watch");
  await page.getByTestId("add-cart").click();
  await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "1");
  await page.getByTestId("cart").click();
  await page.getByTestId("clear-device").click();
  await page.getByTestId("confirm-clear").click();
  await expect(page.getByTestId("cleared")).toHaveCount(0);
  await expect(
    page.locator("dialog .devicePrivacy [role=alert]"),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "1");
});
