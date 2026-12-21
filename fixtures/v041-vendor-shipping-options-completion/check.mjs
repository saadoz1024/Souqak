// Usage: node fixtures/v041-vendor-shipping-options-completion/check.mjs <folder outside Git>
// Needs the built fixture served by `next start` on port 3141.
import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "@playwright/test";
import { copy } from "./app/[lang]/copy.ts";

const out = process.argv[2];
assert.ok(out, "Pass a capture folder outside Git");
const origin = "http://127.0.0.1:3141";
// launch() uses a fresh temporary profile that is removed on close.
const browser = await chromium.launch({ channel: "chrome" });
const sizes = [
  [1440, 1263, 2],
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
      const loaded = new Set();
      // Anything off this server is recorded and never leaves the machine.
      await context.route(
        (url) => url.origin !== origin,
        (route) => route.abort(),
      );
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      context.on("request", (r) => {
        const url = r.url();
        if (url.startsWith(origin)) loaded.add(new URL(url).pathname);
        if (r.method() !== "GET") outside.push(`${r.method()} ${url}`);
        else if (!url.startsWith(origin) && !url.startsWith("data:"))
          outside.push(url);
      });
      const load = async () => {
        await page.goto(`${origin}/${lang}`, { waitUntil: "networkidle" });
        await page.locator(".menuToggle:not([disabled])").waitFor({
          state: "attached",
        });
        await page.evaluate(() => document.fonts.ready);
      };
      const overflow = async (state) => {
        const wide = await page.evaluate(() => ({
          page: document.documentElement.scrollWidth,
          // Anything poking out of the viewport or its own card.
          clipped: [...document.querySelectorAll("main *, nav *, header *")]
            .filter((el) => el.offsetParent && !el.closest("svg"))
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return r.left < -0.5 || r.right > innerWidth + 0.5;
            })
            .map((el) => el.className || el.tagName),
        }));
        assert.ok(wide.page <= width, `${where} ${state}: ${wide.page} wide`);
        assert.deepEqual(wide.clipped, [], `${where} ${state}: clipped`);
      };

      await load();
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
      // No artwork: no image elements or CSS images.
      assert.equal(
        await page.evaluate(
          () =>
            document.images.length +
            [...document.querySelectorAll("*")].filter((el) =>
              getComputedStyle(el).backgroundImage.includes("url("),
            ).length,
        ),
        0,
        `${where}: artwork on the page`,
      );

      // Names and states a screen reader is given.
      const t = copy[lang];
      for (const [role, name] of [
        ["navigation", t.menu],
        ["list", t.progress],
        ["heading", t.title],
        ["region", t.success],
        ["textbox", t.search],
        ["button", t.account],
        ["button", t.notifications],
        ["button", t.cart],
        ["button", t.add],
        ["button", t.manage],
        ["link", `${t.otherLanguage} - ${t.otherLanguageName}`],
      ])
        assert.equal(
          await page.getByRole(role, { name, exact: true }).count(),
          1,
          `${where}: ${role} "${name}"`,
        );
      assert.equal(await page.locator('[aria-current="step"]').count(), 1);
      for (const name of [t.add, t.manage])
        assert.equal(
          await page
            .getByRole("button", { name, exact: true })
            .getAttribute("aria-describedby"),
          "review-note",
        );

      // Text contrast computed from the painted colours, apart from axe.
      const contrast = await page.evaluate(() => {
        const rgb = (v) => v.match(/[\d.]+/g).map(Number);
        const lum = ([r, g, b]) => {
          const c = [r, g, b].map((n) => {
            const x = n / 255;
            return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
        };
        const behind = (el) => {
          for (; el; el = el.parentElement) {
            const c = rgb(getComputedStyle(el).backgroundColor);
            if (c[3] !== 0) return c;
          }
          return [255, 255, 255];
        };
        const found = [];
        for (const el of document.querySelectorAll("body *")) {
          const text = [...el.childNodes].some(
            (n) => n.nodeType === 3 && n.textContent.trim(),
          );
          // Disabled controls are exempt; the skip link is off screen.
          if (!text || !el.offsetParent) continue;
          if (el.closest("button:disabled, .skip, script, style")) continue;
          const [a, b] = [rgb(getComputedStyle(el).color), behind(el)]
            .map(lum)
            .sort((x, y) => y - x);
          found.push([(a + 0.05) / (b + 0.05), el.className || el.tagName]);
        }
        return found.sort((x, y) => x[0] - y[0]);
      });
      assert.ok(contrast.length > 20);
      assert.ok(
        contrast[0][0] >= 4.5,
        `${where}: ${contrast[0][1]} contrast ${contrast[0][0]}`,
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
      if (width === 1440) assert.equal(documentHeight, 1263, `${where} height`);

      // Both completion actions, search and account controls are off.
      const off = [
        ".actions .secondary",
        ".actions .primary",
        ".search input",
        ".account button >> nth=0",
        ".account button >> nth=1",
        ".account button >> nth=2",
      ];
      for (const selector of off)
        assert.ok(
          await page.locator(selector).isDisabled(),
          `${where}: ${selector} is enabled`,
        );
      assert.equal(await page.locator("main a, nav a, main input").count(), 0);
      assert.equal(await page.locator("main button:enabled").count(), 0);
      assert.deepEqual(
        await page
          .locator("a")
          .evaluateAll((links) => links.map((a) => a.getAttribute("href"))),
        ["#result", lang === "ar" ? "/en" : "/ar"],
      );
      // Clicking unavailable actions and plain-text destinations does nothing.
      const url = page.url();
      const requestsBefore = outside.length;
      const markup = () => page.locator(".shell").innerHTML();
      if (width >= 900) {
        const before = await markup();
        for (const selector of [
          ".actions .secondary",
          ".actions .primary",
          ".subnav li >> nth=0",
          ".item.back",
          ".item.logout",
          ".crumbs span >> nth=0",
        ])
          await page.locator(selector).click({ force: true });
        assert.equal(await markup(), before, `${where}: a click had an effect`);
      }
      assert.equal(page.url(), url);
      assert.equal(outside.length, requestsBefore);
      assert.equal(context.pages().length, 1);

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
        assert.ok(await page.locator("#side-menu").isHidden());
      }

      // Tab order from the top of the page, with a visible ring on every stop.
      await load();
      const stops = [];
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press("Tab");
        const stop = await page.evaluate(() => {
          const el = document.activeElement;
          if (el === document.body) return null;
          return [el.className, getComputedStyle(el).outlineStyle];
        });
        if (!stop) break;
        assert.notEqual(stop[1], "none", `${where}: no ring on ${stop[0]}`);
        stops.push(stop[0]);
      }
      assert.deepEqual(
        stops,
        ["skip", "language", ...(width < 900 ? ["menuToggle"] : [])],
        `${where}: tab order`,
      );
      await page.locator(".skip").focus();
      await page.keyboard.press("Enter");
      assert.equal(
        await page.evaluate(() => document.activeElement.id),
        "result",
      );

      if (width < 900) await menu.press("Enter");
      const small = await page.evaluate(() =>
        [...document.querySelectorAll("button, a:not(.skip), input")]
          .filter((el) => el.offsetParent)
          .map((el) => [el.className, el.getBoundingClientRect()])
          .filter(([, r]) => r.height < 44 || r.width < 44)
          .map(([name, r]) => `${name} ${r.width}x${r.height}`),
      );
      assert.deepEqual(small, [], `${where}: targets under 44px`);

      const axe = await new AxeBuilder({ page }).analyze();
      console.log(
        where,
        "height",
        documentHeight,
        "min-contrast",
        contrast[0][0].toFixed(2),
        "requests",
        loaded.size,
        "axe",
        axe.violations.map((v) => `${v.id}(${v.nodes.length})`).join(",") ||
          "0",
      );
      assert.equal(axe.violations.length, 0, `${where}: axe violations`);

      // Long values must wrap rather than push the page sideways.
      await page.evaluate(() => {
        for (const el of document.querySelectorAll(
          "h1, h2, .crumbs span:not([aria-hidden]), .steps span, .details dd, .next li span, .item span, .subnav li",
        ))
          el.textContent = "Syntheticunbrokenlongreviewlabel".repeat(2);
      });
      await overflow("long values");
      await page.screenshot({
        path: `${out}/${lang}-${width}-long.png`,
        fullPage: true,
      });

      assert.deepEqual(errors, [], `${where}: console errors`);
      assert.deepEqual(outside, [], `${where}: writes or outside requests`);
      assert.deepEqual(
        [...loaded].filter(
          (path) => path !== `/${lang}` && !path.startsWith("/_next/static/"),
        ),
        [],
        `${where}: unexpected reads`,
      );
      await context.close();
    }
  }
  console.log("PASS");
} finally {
  await browser.close();
}
