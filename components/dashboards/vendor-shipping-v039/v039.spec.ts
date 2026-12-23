import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const sizes = {
  source: [1440, 1115],
  computer: [1366, 900],
  phone: [390, 844],
} as const;

for (const lang of ["ar", "en"] as const) {
  for (const [name, [width, height]] of Object.entries(sizes)) {
    test(`${lang} ${name}: layout, direction, axe and no requests off the fixture`, async ({
      page,
      baseURL,
    }) => {
      const problems: string[] = [];
      page.on(
        "console",
        (message) =>
          message.type() === "error" && problems.push(message.text()),
      );
      page.on("pageerror", (error) => problems.push(error.message));
      page.on(
        "request",
        (request) =>
          !request.url().startsWith(baseURL!) &&
          !request.url().startsWith("data:") &&
          problems.push(request.url()),
      );
      await page.setViewportSize({ width, height });
      await page.goto("/?lang=" + lang);
      const frame = page.getByTestId("v039");
      await expect(frame).toHaveCSS("direction", lang === "ar" ? "rtl" : "ltr");
      await page.evaluate(() => document.fonts.ready);

      const overflow = await page.evaluate(() => ({
        sideways: document.documentElement.scrollWidth - innerWidth,
        clipped: [
          ...document.querySelectorAll<HTMLElement>("h1,h2,p,label,li,button"),
        ]
          .filter(
            (element) =>
              element.scrollWidth > element.clientWidth + 1 &&
              element.clientWidth > 0 &&
              !element.querySelector("b"),
          )
          .map((element) => element.textContent),
      }));
      expect(overflow).toEqual({ sideways: 0, clipped: [] });
      if (name === "source")
        expect(
          await page.evaluate(() => document.documentElement.scrollHeight),
        ).toBe(height);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await page.screenshot({
        path: `test-results/v039-captures/${lang}-${name}.png`,
        fullPage: name !== "source",
      });
      expect(problems).toEqual([]);
    });
  }

  test(`${lang}: keyboard order, visible focus, reveal and unavailable controls`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/?lang=" + lang);
    const inputs = page.locator('input:not([type="search"])');
    await expect(inputs).toHaveCount(4);
    // Only the language switch, the four fields and three reveal buttons are operable.
    await expect(page.locator("button:enabled")).toHaveCount(4);

    const order: string[] = [];
    for (let step = 0; step < 8; step++) {
      await page.keyboard.press("Tab");
      const focused = page.locator(":focus");
      await expect(focused).toHaveCSS("outline-style", "solid");
      await expect(focused).toBeInViewport();
      order.push(await focused.evaluate((element) => element.tagName));
      const box = (await focused.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    expect(order).toEqual([
      "BUTTON",
      "INPUT",
      "INPUT",
      "BUTTON",
      "INPUT",
      "BUTTON",
      "INPUT",
      "BUTTON",
    ]);

    const secret = inputs.nth(1);
    await secret.fill("synthetic-value");
    await expect(secret).toHaveAttribute("type", "password");
    const eye = page.locator(
      `[aria-controls="${await secret.getAttribute("id")}"]`,
    );
    await eye.focus();
    await page.keyboard.press("Enter");
    await expect(secret).toHaveAttribute("type", "text");
    await page.keyboard.press("Space");
    await expect(secret).toHaveAttribute("type", "password");

    await secret.press("Enter");
    await expect(page).toHaveURL(new RegExp("lang=" + lang + "$"));
    await expect(secret).toHaveValue("synthetic-value");
    const stored = await page.evaluate(
      () =>
        localStorage.length + sessionStorage.length + document.cookie.length,
    );
    expect(stored).toBe(0);

    for (const name of lang === "ar"
      ? ["اختبار الاتصال", "إلغاء", "إعدادات الشحن"]
      : ["Test connection", "Cancel", "Shipping settings"]) {
      await expect(
        page.getByRole("button", { name, exact: true }),
      ).toBeDisabled();
    }
  });

  test(`${lang}: Cancel works only with a safe previous screen`, async ({
    page,
  }) => {
    await page.goto(`/?lang=${lang}&back=1`);
    await page
      .getByRole("button", {
        name: lang === "ar" ? "إلغاء" : "Cancel",
        exact: true,
      })
      .press("Enter");
    await page.getByRole("button", { name: "Return to draft" }).press("Enter");
    await expect(page.getByTestId("v039")).toBeVisible();
    await expect(
      page.locator('input:not([type="search"])').first(),
    ).toHaveValue("");
  });
}

for (const lang of ["ar", "en"] as const) {
  test(`${lang}: the sticky action bar never covers a focused control on a computer`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto("/?lang=" + lang);
    for (let step = 0; step < 8; step++) {
      await page.keyboard.press("Tab");
      const covered = await page.evaluate(() => {
        const box = document.activeElement!.getBoundingClientRect();
        const top = document.elementFromPoint(
          box.x + box.width / 2,
          box.y + box.height - 2,
        );
        return !document.activeElement!.contains(top);
      });
      expect(covered, "tab stop " + step).toBe(false);
    }
  });
}
