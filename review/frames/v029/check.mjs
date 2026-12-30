// Usage: node fixtures/v029-vendor-tag-creation/check.mjs <folder outside Git>
// Needs the fixture dev server on port 3129.
import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "@playwright/test";

const out = process.argv[2];
assert.ok(out, "Pass a capture folder outside Git");
const origin = "http://127.0.0.1:3129";
// launch() uses a fresh temporary profile that is removed on close.
const browser = await chromium.launch({ channel: "chrome" });
const sizes = [
  [1440, 1068, 2],
  [1366, 900, 1],
  [390, 844, 1],
];

try {
  for (const lang of ["ar", "en"]) {
    for (const [width, height, scale] of sizes) {
      const where = `${lang} ${width}x${height}`;
      const context = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: scale,
        hasTouch: width < 500,
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      const errors = [];
      const outside = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      page.on("request", (r) => {
        const url = r.url();
        if (r.method() !== "GET") outside.push(`${r.method()} ${url}`);
        else if (!url.startsWith(origin) && !url.startsWith("data:"))
          outside.push(url);
      });
      const overflow = async (state) => {
        const scrollWidth = await page.evaluate(
          () => document.documentElement.scrollWidth,
        );
        assert.ok(
          scrollWidth <= width,
          `${where} ${state}: sideways scroll ${scrollWidth}`,
        );
      };
      await page.goto(`${origin}/${lang}`, { waitUntil: "networkidle" });
      await page.locator('button[role="combobox"]').first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      assert.equal(
        await page.locator("html").getAttribute("dir"),
        lang === "ar" ? "rtl" : "ltr",
      );
      assert.ok(
        await page.evaluate(() =>
          [...document.fonts].some(
            (f) => f.family.includes("Alexandria") && f.status === "loaded",
          ),
        ),
        `${where}: project font did not load`,
      );
      assert.deepEqual(
        await page.evaluate(() =>
          [...document.images]
            .filter((i) => !i.complete || !i.naturalWidth)
            .map((i) => i.src),
        ),
        [],
        `${where}: broken images`,
      );
      await overflow("first view");
      await page.screenshot({ path: `${out}/${lang}-${width}x${height}.png` });
      await page.screenshot({
        path: `${out}/${lang}-${width}-full.png`,
        fullPage: true,
      });
      const documentHeight = await page.evaluate(
        () => document.documentElement.scrollHeight,
      );

      if (width === 1440 && lang === "ar") {
        const boxes = await page.evaluate(() =>
          Object.fromEntries(
            [
              "header",
              ".search",
              "nav",
              ".group",
              "h1",
              ".publish",
              ".card",
              ".upload",
              "[name=name]",
              "[name=slug]",
              "button#category",
              "textarea",
              ".actions",
              ".primary",
              ".actions .secondary",
              ".item.logout",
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
        console.log("boxes x y w h", boxes);
      }

      // Publish, Save, Cancel, upload, search and account controls are off.
      for (const selector of [
        ".publish",
        ".primary",
        ".actions .secondary",
        ".upload",
        ".search input",
        ".account button >> nth=0",
        ".account button >> nth=1",
        ".account button >> nth=2",
      ])
        assert.ok(
          await page.locator(selector).isDisabled(),
          `${where}: ${selector} is enabled`,
        );
      assert.equal(await page.locator("input[type=file]").count(), 0);
      assert.equal(await page.locator("main a, nav a").count(), 0);
      assert.deepEqual(
        await page
          .locator("a")
          .evaluateAll((links) => links.map((a) => a.getAttribute("href"))),
        ["#tag", lang === "ar" ? "/en" : "/ar"],
      );

      const menu = page.locator(".menuToggle");
      if (width < 900) {
        assert.equal(await menu.getAttribute("aria-expanded"), "false");
        await menu.press("Enter");
        assert.equal(await menu.getAttribute("aria-expanded"), "true");
        await overflow("phone menu");
        await page.screenshot({
          path: `${out}/${lang}-${width}-menu.png`,
          fullPage: true,
        });
        await menu.press("Enter");
      }

      // Tab order from the top of the page, with a visible ring on every stop.
      await page.reload({ waitUntil: "networkidle" });
      await page.locator('button[role="combobox"]').first().waitFor();
      const stops = [];
      for (let i = 0; i < 9; i++) {
        await page.keyboard.press("Tab");
        const stop = await page.evaluate(() => {
          const el = document.activeElement;
          if (el === document.body) return null;
          const name =
            el.getAttribute("name") ||
            el.id ||
            el.classList[el.classList.length - 1] ||
            el.tagName;
          return [name, getComputedStyle(el).outlineStyle];
        });
        if (!stop) break;
        assert.notEqual(stop[1], "none", `${where}: no ring on ${stop[0]}`);
        stops.push(stop[0]);
      }
      assert.deepEqual(
        stops,
        [
          "skip",
          "language",
          width < 900 ? "menuToggle" : "group",
          "name",
          "slug",
          "option-type",
          "category",
          "description",
        ],
        `${where}: tab order`,
      );

      await page.locator(".skip").focus();
      await page.keyboard.press("Enter");
      assert.equal(await page.evaluate(() => document.activeElement.id), "tag");

      const long = "Synthetic-long-unbroken-value-".repeat(6);
      for (const name of ["name", "slug", "description"])
        await page.locator(`[name=${name}]`).fill(long);
      await overflow("long values");
      await page.locator("[name=name]").press("Enter");
      await page.locator("[name=slug]").press("Enter");
      assert.equal(await page.locator("[name=name]").inputValue(), long);
      assert.ok(page.url().startsWith(`${origin}/${lang}`));
      assert.ok(!page.url().includes("?"), `${where}: Enter submitted`);

      for (const id of ["option-type", "category"]) {
        const trigger = page.locator(`button#${id}`);
        const before = await trigger.getAttribute("aria-label");
        await trigger.focus();
        await page.keyboard.press("Enter");
        const list = page.getByRole("listbox");
        await list.waitFor();
        const box = await list.boundingBox();
        assert.ok(
          box.x >= 0 && box.x + box.width <= width,
          `${where}: menu clipped`,
        );
        if (id === "category")
          await page.screenshot({ path: `${out}/${lang}-${width}-open.png` });
        await page.keyboard.press("Escape");
        assert.equal(await list.count(), 0);
        await page.keyboard.press("Enter");
        await page.keyboard.press("End");
        await page.keyboard.press("Enter");
        assert.equal(
          await page.locator(`select[name=${id}]`).inputValue(),
          "2",
        );
        const after = await trigger.getAttribute("aria-label");
        assert.notEqual(after, before);
        assert.ok(after.endsWith(await trigger.innerText()));
      }

      if (width >= 900) {
        const group = page.locator(".group");
        await group.press("Enter");
        assert.equal(await group.getAttribute("aria-expanded"), "false");
        assert.ok(await page.locator("#taxonomy").isHidden());
        await group.press("Enter");
        assert.ok(await page.locator("#taxonomy").isVisible());
      }

      // Long labels must wrap rather than push the page sideways.
      await page.evaluate(() => {
        for (const el of document.querySelectorAll(
          "h1, .field label, .field > span, .item span, .subnav li",
        ))
          el.textContent = "Syntheticunbrokenlongreviewlabel ".repeat(3);
      });
      if (width < 900) await menu.press("Enter");
      await overflow("long labels");
      for (const selector of [".item b", ".language"]) {
        const box = await page.locator(selector).boundingBox();
        if (box)
          assert.ok(
            box.width >= 20 && box.x >= 0 && box.x + box.width <= width,
            `${where}: ${selector} is squashed or clipped`,
          );
      }
      await page.screenshot({
        path: `${out}/${lang}-${width}-long.png`,
        fullPage: true,
      });

      await page.reload({ waitUntil: "networkidle" });
      await page.locator('button[role="combobox"]').first().waitFor();
      if (width < 500) {
        const small = await page.evaluate(() =>
          [
            ...document.querySelectorAll(
              "button, a:not(.skip), input, textarea",
            ),
          ]
            .filter((el) => el.offsetParent)
            .map((el) => [
              el.className || el.getAttribute("name"),
              el.getBoundingClientRect(),
            ])
            .filter(([, r]) => r.height < 44 || r.width < 44)
            .map(([name, r]) => `${name} ${r.width}x${r.height}`),
        );
        assert.deepEqual(small, [], `${where}: targets under 44px`);
      }

      const axe = await new AxeBuilder({ page }).analyze();
      console.log(
        where,
        "height",
        documentHeight,
        "axe",
        axe.violations.map((v) => `${v.id}(${v.nodes.length})`).join(",") ||
          "0",
      );
      assert.equal(axe.violations.length, 0, `${where}: axe violations`);
      assert.deepEqual(errors, [], `${where}: console errors`);
      assert.deepEqual(outside, [], `${where}: writes or outside requests`);
      await context.close();
    }
  }
  console.log("PASS");
} finally {
  await browser.close();
}
