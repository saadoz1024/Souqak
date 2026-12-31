import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "@playwright/test";

const out = process.argv[2];
assert.ok(out, "Pass a capture folder outside Git");
const origin = "http://127.0.0.1:3148";
const browser = await chromium.launch({ channel: "chrome" });
const sizes = [
  [1440, 1243],
  [1366, 900],
  [390, 844],
];

// Everything a person could try to change, as one comparable string.
const snapshot = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main input, main textarea, main select")]
      .map((el) => el.value)
      .concat(
        [...document.querySelectorAll("main .preview")].map(
          (el) => el.outerHTML + getComputedStyle(el).backgroundImage,
        ),
      )
      .join("|"),
  );
const sideways = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth);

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
      const outside = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      page.on("request", (r) => {
        if (r.resourceType() === "image" && !r.url().startsWith("data:"))
          outside.push(`image ${r.url()}`);
        if (
          r.method() !== "GET" ||
          (!r.url().startsWith(origin) && !r.url().startsWith("data:"))
        )
          outside.push(`${r.method()} ${r.url()}`);
      });
      await page.goto(`${origin}/${lang}`, { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      assert.equal(
        await page.locator("html").getAttribute("dir"),
        lang === "ar" ? "rtl" : "ltr",
      );
      assert.ok(
        await page.evaluate(
          (sample) =>
            document.fonts.check('14px "Alexandria Variable"', sample),
          lang === "ar" ? "س" : "a",
        ),
        `${where}: font not loaded`,
      );
      assert.ok((await sideways(page)) <= width, `${where}: sideways scroll`);
      const tall = await page.evaluate(
        () => document.documentElement.scrollHeight,
      );
      if (lang === "ar" && width === 1440) assert.equal(tall, 1243);
      assert.equal(await page.locator("img").count(), 0);

      // Long values must wrap or clip inside their box, never widen the page.
      await page.evaluate(() => {
        for (const el of document.querySelectorAll("main input, textarea"))
          el.value = "قيمةطويلةجدا".repeat(20);
        for (const el of document.querySelectorAll("h2, .group label, .upload"))
          el.append(" Averylongunbrokenlabel".repeat(3));
      });
      await page.screenshot({
        path: `${out}/${lang}-${width}-long.png`,
        fullPage: true,
      });
      assert.ok((await sideways(page)) <= width, `${where}: long overflow`);
      await page.reload({ waitUntil: "networkidle" });
      await page.screenshot({ path: `${out}/${lang}-${width}x${height}.png` });
      await page.screenshot({
        path: `${out}/${lang}-${width}-full.png`,
        fullPage: true,
      });

      // Inert controls: 3 read-only inputs, 2 text areas, 3 actions, 2 selects.
      assert.equal(await page.locator("main input[readonly]").count(), 3);
      assert.equal(await page.locator("main textarea[readonly]").count(), 2);
      const selects = page.getByRole("combobox");
      assert.equal(await selects.count(), 2);
      for (const el of await selects.all()) assert.ok(await el.isDisabled());
      const before = await snapshot(page);
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.evaluate(() => navigator.clipboard.writeText("untouched"));
      let choosers = 0;
      page.on("filechooser", () => choosers++);
      const controls = await page.locator('main [aria-disabled="true"]').all();
      assert.equal(controls.length, 8);
      for (const control of controls) {
        assert.equal(
          await control.getAttribute("aria-describedby"),
          "review-note",
        );
        await control.click({ force: true });
        await control.press("x");
        await control.press("Space");
        await control.press("Enter");
      }
      for (const el of await selects.all()) await el.click({ force: true });
      assert.equal(await page.getByRole("listbox").count(), 0);
      assert.equal(await snapshot(page), before, `${where}: a control changed`);
      assert.equal(
        await page.evaluate(() => navigator.clipboard.readText()),
        "untouched",
      );
      assert.equal(choosers, 0);
      assert.equal(new URL(page.url()).pathname, `/${lang}`);
      assert.equal(await page.locator("main a, nav a, form").count(), 0);
      const header = page.locator(".account button, .search input");
      assert.equal(await header.count(), 4);
      for (const el of await header.all()) assert.ok(await el.isDisabled());

      // The skip link is first; then every control in reading order, ringed.
      await page.reload({ waitUntil: "networkidle" });
      await page.keyboard.press("Tab");
      assert.equal(
        await page.evaluate(() => document.activeElement.className),
        "skip",
      );
      await page.keyboard.press("Enter");
      assert.equal(
        await page.evaluate(() => document.activeElement.id),
        "settings",
      );
      const controlsInOrder =
        "main :is(input, textarea, button:not([disabled]))";
      const expected = await page.evaluate(
        (selector) =>
          [...document.querySelectorAll(selector)].map(
            (el) =>
              el.id ||
              el.getAttribute("aria-label") ||
              el.textContent ||
              el.value ||
              el.placeholder,
          ),
        controlsInOrder,
      );
      assert.equal(expected.length, 8);
      const visited = [];
      for (let i = 0; i < expected.length; i++) {
        await page.keyboard.press("Tab");
        const [name, outline, seen] = await page.evaluate(() => {
          const el = document.activeElement;
          const r = el.getBoundingClientRect();
          return [
            el.id ||
              el.getAttribute("aria-label") ||
              el.textContent ||
              el.value ||
              el.placeholder,
            getComputedStyle(el).outlineStyle,
            // Chrome scrolls a tall text area only as far as its caret line.
            r.top >= 0 && r.top + Math.min(r.height, 44) <= innerHeight,
          ];
        });
        assert.notEqual(outline, "none", `${where}: no focus ring on ${name}`);
        assert.ok(seen, `${where}: focus off screen on ${name}`);
        visited.push(name);
      }
      assert.deepEqual(visited, expected, `${where}: tab order`);
      await page.screenshot({ path: `${out}/${lang}-${width}-focus.png` });
      await page.keyboard.press("Shift+Tab");
      assert.equal(
        await page.evaluate(() => document.activeElement.textContent.trim()),
        await page.locator(".logoSlot .upload").innerText(),
      );

      if (width < 900) {
        const menu = page.locator(".menuToggle");
        assert.equal(await menu.getAttribute("aria-expanded"), "false");
        assert.ok(await page.locator("#side-menu").isHidden());
        await menu.press("Enter");
        assert.ok(await page.locator("#side-menu").isVisible());
        assert.ok((await sideways(page)) <= width);
        await page.screenshot({ path: `${out}/${lang}-${width}-menu.png` });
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
              el.className || el.ariaLabel,
              el.getBoundingClientRect(),
            ])
            .filter(([, r]) => r.height < 44 || r.width < 44)
            .map(([name, r]) => `${name} ${r.width}x${r.height}`),
        );
        assert.deepEqual(small, [], `${where}: targets under 44px`);
      }

      const axe = await new AxeBuilder({ page }).analyze();
      for (const v of axe.violations)
        console.log(
          v.id,
          v.nodes.map((n) => n.html.slice(0, 90)),
        );
      assert.equal(axe.violations.length, 0, `${where}: axe`);
      assert.deepEqual(errors, [], `${where}: console errors`);
      assert.deepEqual(outside, [], `${where}: writes or outside requests`);
      console.log(where, "height", tall, "axe 0");
      await context.close();
    }
  }
  console.log("PASS");
} finally {
  await browser.close();
}
