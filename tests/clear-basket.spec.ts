import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

for (const lang of ["ar", "en"]) {
  test(
    "cancel and clear only the confirmed basket " + lang,
    async ({ page }) => {
      const ar = lang === "ar";
      await page.addInitScript(() => {
        localStorage.setItem(
          "souqak.demo.v1",
          JSON.stringify({ items: { iphone: 1 }, saved: ["watch"] }),
        );
        localStorage.setItem("unrelated", "preserve");
      });
      await page.goto("/?product=iphone");
      if (!ar) await page.getByTestId("language").click();
      const cart = page.getByTestId("cart");
      await expect(cart).toHaveAttribute("data-count", "1");
      await cart.press("Enter");
      const modal = page.getByRole("dialog");
      const clear = modal.getByRole("button", {
        name: ar ? "مسح السلة" : "Clear basket",
        exact: true,
      });
      const cancel = modal.getByRole("button", {
        name: ar ? "إلغاء" : "Cancel",
        exact: true,
      });
      await clear.press("Enter");
      await expect(cancel).toBeFocused();
      await expect(modal.getByTestId("cart-item")).toHaveCount(1);
      expect(
        (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
      ).toEqual([]);
      await cancel.press("Escape");
      await expect(clear).toBeFocused();
      await expect(modal.getByTestId("cart-item")).toHaveCount(1);
      // Quick second presses do not count.
      const read = () => page.waitForTimeout(900);
      await read();
      await clear.press("Enter");
      await read();
      await cancel.press("Enter");
      await expect(clear).toBeFocused();
      await read();
      await clear.press("Enter");
      await read();
      await modal
        .getByRole("button", {
          name: ar ? "تأكيد مسح السلة" : "Confirm clear basket",
        })
        .press("Enter");
      const status = modal
        .getByRole("status")
        .filter({
          hasText: ar ? "تم مسح السلة التجريبية." : "Demo basket cleared.",
        });
      await expect(status).toBeFocused();
      await expect(modal.getByTestId("cart-item")).toHaveCount(0);
      await expect(cart).toHaveAttribute("data-count", "0");
      await page.keyboard.press("Escape");
      await expect(cart).toBeFocused();
      await page.getByTestId("saved").press("Enter");
      await expect(
        page.getByRole("dialog").locator('a[href="?product=watch"]'),
      ).toHaveCount(1);
      expect(await page.evaluate(() => localStorage.getItem("unrelated"))).toBe(
        "preserve",
      );
      await page.reload();
      await expect(cart).toHaveAttribute("data-count", "0");
    },
  );
}

test("a stale confirmation cannot clear an item added in another tab", async ({
  page,
  context,
}) => {
  await page.goto("/?product=iphone");
  await page.getByTestId("language").click();
  await page.getByTestId("add-cart").click();
  const cart = page.getByTestId("cart");
  await expect(cart).toHaveAttribute("data-count", "1");
  await cart.click();
  const modal = page.getByRole("dialog");
  await modal
    .getByRole("button", { name: "Clear basket", exact: true })
    .click();
  const other = await context.newPage();
  await other.goto("/?product=watch");
  await other.getByTestId("add-cart").click();
  await expect(other.getByTestId("cart")).toHaveAttribute("data-count", "2");
  await modal.getByRole("button", { name: "Confirm clear basket" }).click();
  await expect(
    modal.getByText("The basket changed. Review its items before clearing it."),
  ).toBeFocused();
  await expect(modal.getByTestId("cart-item")).toHaveCount(2);
  await expect(other.getByTestId("cart")).toHaveAttribute("data-count", "2");
});

test("a double click on Clear basket does not confirm it", async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("souqak.demo.v1"))
      localStorage.setItem(
        "souqak.demo.v1",
        JSON.stringify({ items: { iphone: 1 }, saved: [] }),
      );
  });
  await page.goto("/?product=iphone");
  await page.getByTestId("language").click();
  await page.getByTestId("cart").click();
  const modal = page.getByRole("dialog");
  const clear = modal.getByRole("button", { name: "Clear basket", exact: true });
  const confirm = modal.getByRole("button", { name: "Confirm clear basket" });
  const cancel = modal.getByRole("button", { name: "Cancel", exact: true });
  // Where both lie on top of each other.
  await clear.click();
  await confirm.click({ trial: true });
  const answer = (await confirm.boundingBox())!;
  await cancel.click();
  await clear.click({ trial: true });
  const start = (await clear.boundingBox())!;
  const x = Math.min(start.x + start.width, answer.x + answer.width) - 8;
  const y = Math.max(start.y, answer.y) + 8;
  for (const gap of [60, 300]) {
    await page.waitForTimeout(900);
    await page.mouse.click(x, y);
    await page.waitForTimeout(gap);
    await page.mouse.click(x, y);
    await page.waitForTimeout(400);
    await expect(modal.getByTestId("cart-item")).toHaveCount(1);
    await expect(confirm).toBeVisible();
    await cancel.click();
  }
  await clear.click();
  await confirm.click();
  await expect(modal.getByTestId("cart-item")).toHaveCount(0);
});

test("a double click on Clear demo data does not confirm it", async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("souqak.demo.v1"))
      localStorage.setItem(
        "souqak.demo.v1",
        JSON.stringify({ items: { iphone: 1 }, saved: ["watch"] }),
      );
  });
  await page.goto("/");
  await page.getByTestId("cart").click();
  const start = page.getByTestId("clear-device");
  const confirm = page.getByTestId("confirm-clear");
  await start.click();
  await confirm.click({ trial: true });
  const answer = (await confirm.boundingBox())!;
  await page.getByTestId("cancel-clear").click();
  await start.click({ trial: true });
  await page.waitForTimeout(900);
  await start.click();
  await page.waitForTimeout(150);
  await page.mouse.click(answer.x + answer.width / 2, answer.y + answer.height / 2);
  await page.waitForTimeout(500);
  await expect(confirm).toBeVisible();
  await page.waitForTimeout(500);
  await confirm.click();
  await expect(page.getByTestId("cleared")).toBeVisible();
});
