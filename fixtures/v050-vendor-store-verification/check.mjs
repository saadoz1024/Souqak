import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "@playwright/test";

const out = process.argv[2];
assert.ok(out, "Pass a capture folder outside Git");
const origin = "http://127.0.0.1:3150";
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
      let choosers = 0;
      page.on("filechooser", () => choosers++);
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      page.on("request", (r) => {
        if (
          r.method() !== "GET" ||
          (r.resourceType() === "image" && r.url() !== "data:,") ||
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
      const clipped = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            "h1, label, .hint p, .drop, .drop span, .item, .next, .field",
          ),
        ]
          .filter(
            (el) => el.offsetParent && el.scrollWidth > el.clientWidth + 1,
          )
          .map((el) => el.outerHTML.slice(0, 80)),
      );
      assert.deepEqual(clipped, [], `${where}: clipped text`);
      const tall = await page.evaluate(
        () => document.documentElement.scrollHeight,
      );
      if (lang === "ar" && width === 1440) assert.equal(tall, 1243);
      await page.screenshot({ path: `${out}/${lang}-${width}x${height}.png` });
      await page.screenshot({
        path: `${out}/${lang}-${width}-full.png`,
        fullPage: true,
      });
      if (width === 1440)
        console.log(
          await page.evaluate(() =>
            [
              ...document.querySelectorAll(
                ".logo, .search, h1, .card, label, .field, .hint, .drop, .next, .item",
              ),
            ]
              .map((el) => {
                const r = el.getBoundingClientRect();
                return `${el.className || el.tagName} ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
              })
              .join("; "),
          ),
        );

      // Inert: nothing types, picks, submits, takes a drop or moves.
      assert.equal(await page.locator("input[type=file], form").count(), 0);
      assert.equal(await page.locator("main a, nav a").count(), 0);
      const fields = page.locator("main input, main textarea");
      assert.equal(await fields.count(), 3);
      for (const field of await fields.all()) {
        assert.ok(await field.evaluate((el) => el.readOnly));
        await field.click({ force: true });
        await page.keyboard.type("x");
        assert.equal(await field.inputValue(), "");
      }
      const buttons = page.locator("main button");
      assert.equal(await buttons.count(), 3);
      for (const button of await buttons.all()) {
        assert.equal(await button.getAttribute("aria-disabled"), "true");
        await button.click({ force: true });
        await button.press("Space");
        await button.press("Enter");
      }
      for (const target of [".drop", "#store-name", "body"]) {
        const prevented = await page
          .locator(target)
          .first()
          .evaluate((el) => {
            const dataTransfer = new DataTransfer();
            dataTransfer.items.add(new File(["x"], "synthetic.png"));
            return ["dragover", "drop"].map(
              (type) =>
                !el.dispatchEvent(
                  new DragEvent(type, {
                    dataTransfer,
                    bubbles: true,
                    cancelable: true,
                  }),
                ),
            );
          });
        assert.deepEqual(
          prevented,
          [true, true],
          `${where}: drop on ${target}`,
        );
      }
      assert.equal(choosers, 0, `${where}: a file chooser opened`);
      assert.equal(new URL(page.url()).pathname, `/${lang}`);
      // Original-free: no image of any kind, and every drawing is a Lucide icon.
      const art = await page.evaluate(() => ({
        elements: document.querySelectorAll(
          "img, picture, image, canvas, video, object, embed, iframe",
        ).length,
        drawings: document.querySelectorAll("svg:not(.lucide)").length,
        styled: [...document.querySelectorAll("*")]
          .flatMap((el) =>
            [null, "::before", "::after"].map((pseudo) => {
              const s = getComputedStyle(el, pseudo);
              return [
                s.backgroundImage,
                s.maskImage,
                s.borderImageSource,
                s.content,
              ];
            }),
          )
          .flat()
          .filter((v) => v.includes("url(")),
      }));
      assert.deepEqual(
        art,
        { elements: 0, drawings: 0, styled: [] },
        `${where}: artwork`,
      );
      const header = page.locator(".account button, .search input");
      assert.equal(await header.count(), 4);
      for (const el of await header.all()) assert.ok(await el.isDisabled());

      // The skip link lands on main; then each control in reading order, ringed.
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
      // From the top: skip, language, then the phone menu when shown.
      await page.reload({ waitUntil: "networkidle" });
      const top = ["skip", "language", ...(width < 900 ? ["menuToggle"] : [])];
      for (const id of [...top, "store-name"]) {
        await page.keyboard.press("Tab");
        const [focused, outline] = await page.evaluate(() => [
          document.activeElement.id || document.activeElement.className,
          getComputedStyle(document.activeElement).outlineStyle,
        ]);
        assert.equal(focused, id, `${where}: header tab order`);
        assert.notEqual(outline, "none", `${where}: no focus ring on ${id}`);
      }
      await page.reload({ waitUntil: "networkidle" });
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");

      const expected = [
        "store-name",
        "store-link",
        "logo-upload",
        "cover-upload",
        "store-description",
        "next",
      ];
      const name = () =>
        page.evaluate(() => {
          const el = document.activeElement;
          return el.id || el.className;
        });
      for (const [i, id] of expected.entries()) {
        await page.keyboard.press("Tab");
        assert.equal(await name(), id, `${where}: tab order`);
        const [outline, seen] = await page.evaluate(() => {
          const el = document.activeElement;
          const r = el.getBoundingClientRect();
          return [
            getComputedStyle(el).outlineStyle,
            r.top >= 0 && r.bottom <= innerHeight,
          ];
        });
        assert.notEqual(outline, "none", `${where}: no focus ring on ${id}`);
        assert.ok(seen, `${where}: focus off screen on ${id}`);
        if (i === 2)
          await page.screenshot({ path: `${out}/${lang}-${width}-focus.png` });
      }
      await page.keyboard.press("Shift+Tab");
      assert.equal(await name(), "store-description");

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
              el.id || el.className || el.ariaLabel,
              el.getBoundingClientRect(),
            ])
            .filter(([, r]) => r.height < 44 || r.width < 44)
            .map(([label, r]) => `${label} ${r.width}x${r.height}`),
        );
        assert.deepEqual(small, [], `${where}: targets under 44px`);
      }

      // axe skips unavailable and placeholder text, so measure those here.
      const ratios = await page.evaluate(() => {
        const rgb = (v) => v.match(/[\d.]+/g).map(Number);
        const light = (v) =>
          rgb(v)
            .slice(0, 3)
            .map((c) => c / 255)
            .map((c) =>
              c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
            )
            .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
        const ratio = (a, b) => {
          const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
          return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
        };
        const behind = (el) => {
          for (; el; el = el.parentElement) {
            const c = getComputedStyle(el).backgroundColor;
            if (rgb(c)[3] !== 0) return c;
          }
          return "rgb(255, 255, 255)";
        };
        const text = (selector, pseudo) => {
          const el = document.querySelector(selector);
          return ratio(getComputedStyle(el, pseudo).color, behind(el));
        };
        return {
          next: text(".next"),
          dropTitle: text(".drop strong"),
          dropFormats: text(".drop span"),
          namePlaceholder: text("#store-name", "::placeholder"),
          linkPlaceholder: text("#store-link", "::placeholder"),
          descriptionPlaceholder: text("#store-description", "::placeholder"),
          searchPlaceholder: text(".search input", "::placeholder"),
          logo: text(".logo"),
          // Focus ring against the white it sits on (needs 3).
          ring: ratio("rgb(79, 37, 130)", "rgb(255, 255, 255)"),
        };
      });
      for (const [what, value] of Object.entries(ratios))
        assert.ok(
          value >= (what === "ring" ? 3 : 4.5),
          `${where}: ${what} contrast ${value}`,
        );
      if (width === 1440) console.log(where, "contrast", ratios);

      // axe includes the colour-contrast rule.
      const axe = await new AxeBuilder({ page }).analyze();
      for (const v of axe.violations)
        console.log(
          v.id,
          v.nodes.map((n) => n.html.slice(0, 90)),
        );
      assert.equal(axe.violations.length, 0, `${where}: axe`);
      // The language link is the one destination that works.
      const other = lang === "ar" ? "en" : "ar";
      await page.locator(".language").click();
      await page.waitForURL(`${origin}/${other}`, { waitUntil: "networkidle" });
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
