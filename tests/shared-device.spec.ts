import { test, expect, type Locator, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
const key = "souqak.demo.v1";
// Count only the real Web Lock requests made synchronously by this control.
// Mount, pageshow, focus and cross-tab refreshes queue reads under the same key.
async function observeEdit(button: Locator) {
  return button.evaluateHandle((element, key) => {
    const locks = navigator.locks;
    const original = locks.request;
    const counts = { requested: 0, granted: 0 };
    let click: Event | undefined;
    const record = (event: Event) => {
      click = event;
    };
    element.addEventListener("click", record, true);
    locks.request = new Proxy(original, {
      apply(target, receiver, args) {
        if (args[0] === key && click && click.eventPhase !== Event.NONE) {
          counts.requested++;
          const callback = args[args.length - 1];
          args[args.length - 1] = (...values: unknown[]) => {
            counts.granted++;
            return callback(...values);
          };
        }
        return Reflect.apply(target, receiver, args);
      },
    });
    return {
      counts,
      restore() {
        element.removeEventListener("click", record, true);
        locks.request = original;
      },
    };
  }, key);
}

// Hold the same device lock until both tabs have actually requested their changes.
async function concurrent(page: Page, a: Locator, b: Locator) {
  expect(a.page() === b.page()).toBe(false);
  const edits = await Promise.all([observeEdit(a), observeEdit(b)]);
  const counts = () =>
    Promise.all(edits.map((edit) => edit.evaluate((probe) => probe.counts)));
  await page.evaluate(
    (k) =>
      new Promise<void>((ready) => {
        void navigator.locks.request(
          k,
          () =>
            new Promise<void>((unlock) => {
              window.addEventListener("release-lock", () => unlock(), {
                once: true,
              });
              ready();
            }),
        );
      }),
    key,
  );
  try {
    try {
      await Promise.all([a.click(), b.click()]);
      // Add competing reads deliberately. Exactly one edit per tab must still be waiting.
      await Promise.all(
        [a.page(), b.page()].map((tab) =>
          tab.evaluate(() => window.dispatchEvent(new Event("focus"))),
        ),
      );
      expect(await counts()).toEqual([
        { requested: 1, granted: 0 },
        { requested: 1, granted: 0 },
      ]);
    } finally {
      await page.evaluate(() =>
        window.dispatchEvent(new Event("release-lock")),
      );
    }
    await expect.poll(counts).toEqual([
      { requested: 1, granted: 1 },
      { requested: 1, granted: 1 },
    ]);
  } finally {
    await Promise.all(
      edits.map(async (edit) => {
        await edit.evaluate((probe) => probe.restore());
        await edit.dispose();
      }),
    );
  }
}
test("simultaneous same-item increments and independent edits survive both tabs", async ({
  page,
  context,
}) => {
  const other = await context.newPage();
  await Promise.all([
    page.goto("/?product=iphone"),
    other.goto("/?product=iphone"),
  ]);
  const first = page.getByTestId("add-cart"),
    second = other.getByTestId("add-cart");
  await concurrent(page, first, second);
  for (const tab of [page, other])
    await expect(tab.getByTestId("cart")).toHaveAttribute("data-count", "2");
  await other.goto("/?product=watch");
  await concurrent(page, first, second);
  for (const tab of [page, other])
    await expect(tab.getByTestId("cart")).toHaveAttribute("data-count", "4");
  await concurrent(page, page.locator(".gallery .save"), second);
  await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "5");
  await other.reload();
  await expect(other.getByTestId("cart")).toHaveAttribute("data-count", "5");
  await other.getByTestId("saved").click();
  await expect(other.locator("dialog article")).toHaveCount(1);
  await other.keyboard.press("Escape");
  await other.getByTestId("cart").click();
  for (const [id, n] of [
    ["iphone", "3"],
    ["watch", "2"],
  ]) {
    await expect(
      other.locator(
        '[data-testid=cart-item]:has(a[href="?product=' + id + '"]) .stepper b',
      ),
    ).toHaveText(n);
  }
});
for (const lang of ["ar", "en"]) {
  test(
    "clear only demo data with confirmation, protect other tabs " + lang,
    async ({ page, context }, info) => {
      const other = await context.newPage();
      await page.goto("/?product=iphone");
      if (lang === "en") await page.getByTestId("language").click();
      await page.evaluate(() => localStorage.setItem("unrelated", "keep"));
      await other.goto("/?product=watch");
      await page.getByTestId("add-cart").click();
      await expect(other.getByTestId("cart")).toHaveAttribute(
        "data-count",
        "1",
      );
      await other.locator(".gallery .save").click();
      await expect(other.locator("main .feedback button")).toBeVisible();
      await page.getByTestId("saved").click();
      await expect(page.locator("dialog article")).toHaveCount(1);
      await expect(page.getByTestId("notice")).toContainText(
        lang === "ar" ? "المتصفح" : "browser",
      );
      const clear = page.getByTestId("clear-device");
      await clear.press("Enter");
      await expect(page.getByTestId("cancel-clear")).toBeFocused();
      // A quick second press does not count.
      await page.waitForTimeout(900);
      await page.getByTestId("cancel-clear").press("Enter");
      await expect(clear).toBeFocused();
      await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "1");
      await page.keyboard.press("Escape");
      await page.getByTestId("cart").click();
      await clear.click();
      await page.screenshot({ path: info.outputPath("confirm.png") });
      expect(
        (await new AxeBuilder({ page }).analyze()).violations.map((x) => x.id),
      ).toEqual([]);
      await page.getByTestId("confirm-clear").press("Enter");
      await expect(page.getByTestId("cleared")).toBeVisible();
      await expect(other.getByTestId("cart")).toHaveAttribute(
        "data-count",
        "0",
      );
      await expect(other.locator(".feedback button")).toHaveCount(0);
      await expect(other.locator(".gallery .save")).toHaveAttribute(
        "aria-pressed",
        "false",
      );
      expect(
        await page.evaluate(
          (k) => [localStorage.getItem(k), localStorage.getItem("unrelated")],
          key,
        ),
      ).toEqual([null, "keep"]);
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("cart")).toBeFocused();
      await page.reload();
      await expect(page.getByTestId("cart")).toHaveAttribute("data-count", "0");
      await page.getByTestId("saved").click();
      await expect(page.locator("dialog article")).toHaveCount(0);
    },
  );
}
