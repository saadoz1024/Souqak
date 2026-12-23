import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "@playwright/test";

const out = process.argv[2];
assert.ok(out, "Pass a capture folder outside Git");
const origin = "http://127.0.0.1:3157";
const browser = await chromium.launch({ channel: "chrome" });
const sizes = [
  [1440, 1243],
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
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      page.on("requestfailed", (r) => errors.push(`failed ${r.url()}`));
      page.on("response", (r) => r.status() >= 400 && errors.push(r.url()));
      page.on("request", (r) => {
        if (r.resourceType() === "image") outside.push(`image ${r.url()}`);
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
      // Only Lucide icons and CSS geometry are drawn: no image of any kind.
      const artwork = await page.evaluate(() => {
        const found = [
          ...document.querySelectorAll(
            "img, picture, video, canvas, object, embed, image, svg:not(.lucide)",
          ),
        ].map((el) => el.outerHTML.slice(0, 90));
        for (const el of document.querySelectorAll("*"))
          for (const pseudo of [null, "::before", "::after"]) {
            const s = getComputedStyle(el, pseudo);
            for (const value of [
              s.backgroundImage,
              s.borderImageSource,
              s.maskImage,
              s.listStyleImage,
              s.content,
            ])
              if (value?.includes("url(")) found.push(value.slice(0, 90));
          }
        return found;
      });
      assert.deepEqual(artwork, [], `${where}: artwork`);
      const tall = await page.evaluate(
        () => document.documentElement.scrollHeight,
      );
      if (lang === "ar" && width === 1440) assert.equal(tall, 1243);
      await page.screenshot({ path: `${out}/${lang}-${width}x${height}.png` });
      await page.screenshot({
        path: `${out}/${lang}-${width}-full.png`,
        fullPage: true,
      });

      // Unavailable actions: drop area, delete, download, delete, back, send.
      const actions = page.locator("main button");
      assert.equal(await actions.count(), 6);
      const before = await page.locator("main").innerHTML();
      for (const control of await actions.all()) {
        assert.equal(await control.getAttribute("aria-disabled"), "true");
        assert.equal(
          await control.getAttribute("aria-describedby"),
          "review-note",
        );
        await control.click({ force: true });
        await control.press("Space");
        await control.press("Enter");
      }
      assert.equal(await page.locator("main").innerHTML(), before, where);
      assert.equal(new URL(page.url()).pathname, `/${lang}`);
      assert.equal(context.pages().length, 1);
      assert.equal(await page.locator("main a, nav a, form").count(), 0);
      // No file picker exists, and a dropped file is refused, not opened.
      assert.equal(await page.locator("input[type=file]").count(), 0);
      const refused = await page.evaluate(() =>
        ["dragenter", "dragover", "drop"].map((type) => {
          const dataTransfer = new DataTransfer();
          dataTransfer.items.add(new File(["x"], "sample.pdf"));
          const event = new DragEvent(type, {
            dataTransfer,
            bubbles: true,
            cancelable: true,
          });
          document.querySelector(".drop").dispatchEvent(event);
          return event.defaultPrevented;
        }),
      );
      assert.deepEqual(refused, [true, true, true], `${where}: drop`);
      assert.equal(await page.locator("main").innerHTML(), before, where);
      const header = page.locator(".account button, .search input");
      assert.equal(await header.count(), 4);
      for (const el of await header.all()) assert.ok(await el.isDisabled());
      // Nothing animates, and nothing is stored in the browser.
      assert.equal(
        await page.evaluate(
          async () =>
            (await indexedDB.databases()).length +
            (await caches.keys()).length +
            document.getAnimations().length +
            localStorage.length +
            sessionStorage.length +
            document.cookie.length,
        ),
        0,
        where,
      );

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
        "verification",
      );
      const expected = await page.evaluate(() =>
        [...document.querySelectorAll("main button")].map(
          (el) => el.getAttribute("aria-label") ?? el.textContent,
        ),
      );
      assert.equal(expected.length, 6);
      const visited = [];
      for (let i = 0; i < expected.length; i++) {
        await page.keyboard.press("Tab");
        const [name, outline, seen] = await page.evaluate(() => {
          const el = document.activeElement;
          const r = el.getBoundingClientRect();
          return [
            el.getAttribute("aria-label") ?? el.textContent,
            getComputedStyle(el).outlineStyle,
            r.top >= 0 && r.bottom <= innerHeight,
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
        await page.evaluate(() => {
          const el = document.activeElement;
          return el.getAttribute("aria-label") ?? el.textContent;
        }),
        expected.at(-2),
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
