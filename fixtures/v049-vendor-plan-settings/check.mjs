import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "@playwright/test";

const out = process.argv[2];
assert.ok(out, "Pass a capture folder outside Git");
const origin = "http://127.0.0.1:3149";
// Space on a read-only field scrolls the page; an animated scroll races the next click.
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--disable-smooth-scrolling"],
});
const sizes = [
  [1440, 2011],
  [1366, 900],
  [390, 844],
];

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
      const pictures = [];
      page.on(
        "request",
        (r) => r.resourceType() === "image" && pictures.push(r.url()),
      );
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      page.on("request", (r) => {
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
      if (lang === "ar" && width === 1440) assert.equal(tall, 2011);

      // Long values must wrap or clip inside their box, never widen the page.
      await page.evaluate(() => {
        for (const el of document.querySelectorAll("main input, textarea"))
          el.value = "قيمةطويلةجدا".repeat(20);
        for (const el of document.querySelectorAll(
          "h2, h3, .fields label > span:first-child, .add, .soft",
        ))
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

      // No artwork: no picture elements, image requests or CSS images.
      assert.equal(
        await page.locator("img, image, picture, video, canvas").count(),
        0,
      );
      assert.deepEqual(
        await page.evaluate(() =>
          [...document.querySelectorAll("*")]
            .flatMap((el) =>
              [null, "::before", "::after"].map((pseudo) => {
                const s = getComputedStyle(el, pseudo);
                return `${s.backgroundImage} ${s.content} ${s.maskImage}`;
              }),
            )
            .filter((value) => value.includes("url(")),
        ),
        [],
      );
      assert.deepEqual(
        pictures.filter((url) => url !== "data:,"),
        [],
        `${where}: image requests`,
      );

      // 16 inert controls, none of which may change the page or leave it.
      const state = () =>
        page.evaluate(() =>
          document
            .querySelector("main")
            .innerHTML.concat(
              [...document.querySelectorAll("main input")]
                .map((el) => el.value)
                .join("|"),
            ),
        );
      const before = await state();
      const controls = await page.locator('main [aria-disabled="true"]').all();
      assert.equal(controls.length, 16);
      assert.equal(await page.locator("main :is(button, input)").count(), 16);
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
      assert.equal(await state(), before, `${where}: a control changed`);
      assert.equal(await page.getByRole("dialog").count(), 0);
      assert.equal(await page.getByRole("menu").count(), 0);
      assert.equal(new URL(page.url()).pathname, `/${lang}`);
      assert.equal(await page.locator("main a, nav a, form").count(), 0);
      const header = page.locator(".account button, .search input");
      assert.equal(await header.count(), 4);
      for (const el of await header.all()) assert.ok(await el.isDisabled());

      // One money format, no brand names, only masked numbers.
      const text = await page.locator("main").innerText();
      const money = lang === "ar" ? /[\d,.]+ ر\.س/g : /SAR [\d,.]+/g;
      for (const value of text.match(money))
        assert.ok(!value.includes("." + "0"), `${where}: ${value}`);
      assert.equal(text.match(money).length, 7, `${where}: amounts`);
      assert.doesNotMatch(text, /visa|mastercard|vodafone|فودافون|ماستركارد/i);
      assert.doesNotMatch(text, /\d{9,}/);
      assert.equal(await page.getByRole("table").count(), 1);
      assert.equal(await page.getByRole("cell").count(), 20);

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
      assert.equal(expected.length, 16);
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
        await page.evaluate(() => document.activeElement.getAttribute("role")),
        "switch",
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
          [...document.querySelectorAll("button, a:not(.skip), input")]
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

      const faint = await page.evaluate(() => {
        const rgb = (v) => v.match(/[\d.]+/g).map(Number);
        const lum = ([r, g, b]) =>
          [r, g, b]
            .map((n) => n / 255)
            .map((n) =>
              n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4,
            )
            .reduce((sum, n, i) => sum + n * [0.2126, 0.7152, 0.0722][i], 0);
        const back = (el) => {
          for (; el; el = el.parentElement) {
            const c = rgb(getComputedStyle(el).backgroundColor);
            if (c[3] !== 0) return c;
          }
          return [255, 255, 255];
        };
        let lowest = 21;
        const bad = [];
        for (const el of document.querySelectorAll("body *")) {
          const own = [...el.childNodes].some(
            (n) => n.nodeType === 3 && n.textContent.trim(),
          );
          if ((!own && el.tagName !== "INPUT") || !el.offsetParent) continue;
          if (el.closest(".skip, :disabled")) continue;
          const [a, b] = [rgb(getComputedStyle(el).color), back(el)].map(lum);
          const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          lowest = Math.min(lowest, ratio);
          if (ratio < 4.5) bad.push(`${el.tagName}.${el.className} ${ratio}`);
        }
        return { lowest, bad };
      });
      assert.deepEqual(faint.bad, [], `${where}: contrast`);

      const axe = await new AxeBuilder({ page }).analyze();
      for (const v of axe.violations)
        console.log(
          v.id,
          v.nodes.map((n) => n.html.slice(0, 90)),
        );
      assert.equal(axe.violations.length, 0, `${where}: axe`);
      assert.deepEqual(errors, [], `${where}: console errors`);
      assert.deepEqual(outside, [], `${where}: writes or outside requests`);
      console.log(
        where,
        "height",
        tall,
        "axe 0, lowest text contrast",
        faint.lowest.toFixed(2),
      );
      await context.close();
    }
  }
  console.log("PASS");
} finally {
  await browser.close();
}
