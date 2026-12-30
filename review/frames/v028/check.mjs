import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "@playwright/test";

const out = process.argv[2];
assert.ok(out, "Pass a capture folder outside Git");
const origin = "http://127.0.0.1:3128";
// launch() uses a fresh temporary profile that is removed on close.
const browser = await chromium.launch({ channel: "chrome" });
const sizes = [
  [1440, 1068],
  [1366, 900],
  [390, 844],
];

try {
  for (const lang of ["ar", "en"]) {
    for (const [width, height] of sizes) {
      const where = `${lang} ${width}x${height}`;
      const context = await browser.newContext({
        viewport: { width, height },
        hasTouch: width < 500,
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      const errors = [];
      const writes = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      page.on("request", (r) => {
        if (r.method() !== "GET") writes.push(r.url());
        if (!r.url().startsWith(origin) && !r.url().startsWith("data:"))
          writes.push(r.url());
      });
      await page.goto(`${origin}/${lang}`, { waitUntil: "networkidle" });
      await page.locator('button[role="combobox"]').first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      assert.equal(
        await page.locator("html").getAttribute("dir"),
        lang === "ar" ? "rtl" : "ltr",
      );
      const size = await page.evaluate(() => [
        document.documentElement.scrollWidth,
        document.documentElement.scrollHeight,
      ]);
      assert.ok(size[0] <= width, `${where}: sideways scroll ${size[0]}`);
      await page.screenshot({ path: `${out}/${lang}-${width}x${height}.png` });
      await page.screenshot({
        path: `${out}/${lang}-${width}-full.png`,
        fullPage: true,
      });

      if (width === 1440 && lang === "ar") {
        const boxes = await page.evaluate(() =>
          Object.fromEntries(
            [
              "header",
              "nav",
              ".publish",
              ".card",
              ".upload:first-child",
              ".upload:last-child",
              "[name=name]",
              "[name=slug]",
              "[name=website]",
              "#option-type:not([hidden])",
              "textarea",
              ".actions",
              ".primary",
              ".actions .secondary",
            ].map((selector) => {
              const r = document
                .querySelector(selector)
                .getBoundingClientRect();
              return [
                selector,
                [r.x, r.y, r.width, r.height].map(Math.round).join(" "),
              ];
            }),
          ),
        );
        console.log("boxes x y w h", boxes, "document height", size[1]);
      }

      const unavailable = page.locator(".upload, .publish, .actions button");
      assert.equal(await unavailable.count(), 5);
      for (const button of await unavailable.all())
        assert.ok(await button.isDisabled(), `${where}: enabled action`);
      assert.equal(await page.locator("main a, nav a").count(), 0);
      assert.equal(await page.locator("input[type=file]").count(), 0);
      assert.ok(
        await page.evaluate(
          (sample) =>
            document.fonts.check('14px "Alexandria Variable"', sample),
          lang === "ar" ? "س" : "a",
        ),
        `${where}: font not loaded`,
      );

      // Very long values stay inside their fields.
      const fields = ["name", "slug", "website", "description"];
      for (const name of fields)
        await page.locator(`[name=${name}]`).fill("x".repeat(200));
      assert.ok(
        (await page.evaluate(() => document.documentElement.scrollWidth)) <=
          width,
        `${where}: long values scroll sideways`,
      );
      assert.equal(
        await page
          .locator("[name=slug]")
          .evaluate((el) => getComputedStyle(el).direction),
        "ltr",
      );
      for (const name of fields) await page.locator(`[name=${name}]`).fill("");

      const menu = page.locator(".menuToggle");
      if (width < 900) {
        assert.equal(await menu.getAttribute("aria-expanded"), "false");
        await menu.press("Enter");
        assert.ok(
          await page
            .getByText(lang === "ar" ? "العملاء" : "Customers")
            .isVisible(),
        );
        await page.screenshot({ path: `${out}/${lang}-${width}-menu.png` });
        await menu.press("Enter");
      }

      // The skip link is the first stop and moves to the form.
      await page.reload({ waitUntil: "networkidle" });
      await page.locator('button[role="combobox"]').waitFor();
      await page.keyboard.press("Tab");
      assert.equal(
        await page.evaluate(() => document.activeElement.className),
        "skip",
      );
      await page.keyboard.press("Enter");
      assert.equal(
        await page.evaluate(() => document.activeElement.id),
        "brand",
      );

      // Keyboard order through the form, with a visible focus ring on each stop.
      await page.locator("[name=name]").focus();
      await page.keyboard.type("Synthetic");
      const stops = [];
      for (const key of ["slug", "option-type", "website", "description"]) {
        await page.keyboard.press("Tab");
        const stop = await page.evaluate(() => {
          const el = document.activeElement;
          return [
            el.getAttribute("name") || el.id,
            getComputedStyle(el).outlineStyle,
          ];
        });
        assert.equal(stop[0], key, `${where}: tab order`);
        assert.notEqual(stop[1], "none", `${where}: no focus ring on ${key}`);
        stops.push(stop[0]);
      }
      await page.locator("[name=name]").press("Enter");
      assert.equal(await page.locator("[name=name]").inputValue(), "Synthetic");
      assert.equal(
        new URL(page.url()).pathname + new URL(page.url()).search,
        `/${lang}`,
        `${where}: Enter must not submit`,
      );

      await page.locator("[name=description]").focus();
      await page.keyboard.press("Shift+Tab");
      assert.equal(
        await page.evaluate(() => document.activeElement.getAttribute("name")),
        "website",
      );

      for (const id of ["option-type"]) {
        const trigger = page.locator(`button#${id}`);
        await trigger.focus();
        await page.keyboard.press("Enter");
        const list = page.getByRole("listbox");
        await list.waitFor();
        const box = await list.boundingBox();
        assert.ok(
          box.x >= 0 && box.x + box.width <= width,
          `${where}: menu clipped`,
        );
        await page.screenshot({ path: `${out}/${lang}-${width}-open.png` });
        await page.keyboard.press("Escape");
        assert.equal(await list.count(), 0);
        await page.keyboard.press("Enter");
        await page.keyboard.press("End");
        await page.keyboard.press("Enter");
        assert.equal(await page.locator("select[name=type]").inputValue(), "2");
      }

      const group = page.locator(".group");
      if (width >= 900) {
        await group.press("Enter");
        assert.equal(await group.getAttribute("aria-expanded"), "false");
        assert.ok(await page.locator("#taxonomy-menu").isHidden());
        await group.press("Enter");
      }

      if (width < 500) {
        const small = await page.evaluate(() =>
          [
            ...document.querySelectorAll(
              "button, a:not(.skip), input, textarea",
            ),
          ]
            .filter((el) => el.offsetParent)
            .map((el) => [
              el.className || el.name || el.ariaLabel,
              el.getBoundingClientRect(),
            ])
            .filter(([, r]) => r.height < 44)
            .map(([name, r]) => `${name} ${Math.round(r.height)}`),
        );
        assert.deepEqual(small, [], `${where}: targets under 44px`);
      }

      const axe = await new AxeBuilder({ page }).analyze();
      for (const v of axe.violations)
        console.log(
          v.id,
          v.nodes.map((n) => n.html.slice(0, 90)),
        );
      console.log(
        where,
        "height",
        size[1],
        "axe",
        axe.violations.map((v) => `${v.id}(${v.nodes.length})`).join(",") ||
          "0",
      );
      assert.equal(axe.violations.length, 0, `${where}: axe violations`);
      assert.deepEqual(errors, [], `${where}: console errors`);
      assert.deepEqual(writes, [], `${where}: writes or outside requests`);
      await context.close();
    }
  }
  console.log("PASS");
} finally {
  await browser.close();
}
