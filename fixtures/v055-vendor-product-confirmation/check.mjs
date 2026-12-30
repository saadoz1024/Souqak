import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "@playwright/test";

const out = process.argv[2];
assert.ok(out, "Pass a capture folder outside Git");
const origin = "http://127.0.0.1:3155";
const browser = await chromium.launch({ channel: "chrome" });
const sizes = [
  [1440, 1204],
  [1366, 900],
  [390, 844],
];

// WCAG contrast of text against its nearest painted background, including the
// disabled controls that axe leaves out.
const contrast = () => {
  const rgb = (value) => value.match(/[\d.]+/g).map(Number);
  const light = ([r, g, b]) =>
    [r, g, b]
      .map((c) => c / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const behind = (el) => {
    for (; el; el = el.parentElement) {
      const c = rgb(getComputedStyle(el).backgroundColor);
      if (c.length === 3 || c[3] === 1) return c;
    }
    return [255, 255, 255];
  };
  const seen = new Map();
  for (const el of document.querySelectorAll("body *")) {
    const own = [...el.childNodes].some(
      (n) => n.nodeType === 3 && n.textContent.trim(),
    );
    const input = el.matches("input[placeholder]");
    if ((!own && !input) || !el.checkVisibility() || el.closest(".skip"))
      continue;
    if (el.closest("thead") && innerWidth <= 1100) continue;
    const fg = rgb(
      getComputedStyle(el, input ? "::placeholder" : undefined).color,
    );
    const bg = behind(el);
    const [a, b] = [light(fg), light(bg)].sort((x, y) => y - x);
    const ratio = (a + 0.05) / (b + 0.05);
    const key = `${fg.join()} on ${bg.join()}`;
    seen.set(key, {
      ratio: Math.round(ratio * 100) / 100,
      sample: el.textContent.trim().slice(0, 30),
    });
  }
  return [...seen].map(([pair, v]) => ({ pair, ...v }));
};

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
      const art = [];
      page.on("request", (r) => {
        if (
          r.resourceType() === "image" &&
          r.url() !== "data:," // the empty favicon
        )
          art.push(r.url().slice(0, 90));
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
      // No picture art: no raster, vector-file or CSS image; only Lucide glyphs.
      assert.deepEqual(
        await page.evaluate(() => [
          ...[
            ...document.querySelectorAll(
              "img, picture, video, canvas, object, embed, image",
            ),
            ...document.querySelectorAll("svg:not(.lucide)"),
          ].map((el) => el.outerHTML.slice(0, 80)),
          ...[...document.querySelectorAll("*")]
            .flatMap((el) =>
              [null, "::before", "::after"].map((p) => getComputedStyle(el, p)),
            )
            .flatMap((s) => [s.backgroundImage, s.maskImage, s.content])
            .filter((v) => v.includes("url(")),
        ]),
        [],
        `${where}: picture art`,
      );
      const active = () =>
        page.evaluate(() => document.activeElement.className);
      const fits = async (state) => {
        const bad = await page.evaluate(() => {
          const wide = document.documentElement.scrollWidth > innerWidth;
          const clipped = [
            ...document.querySelectorAll(
              "h1, h2, dialog p, dialog button, .item span, .stat span, .status, .bulk button, .filters button, .heading p, .add, td, thead th",
            ),
          ]
            .filter(
              (el) =>
                el.checkVisibility() &&
                !(el.closest("thead") && innerWidth <= 1100) &&
                el.scrollWidth > el.clientWidth + 1,
            )
            .map((el) => el.outerHTML.slice(0, 80));
          return wide ? ["sideways scroll", ...clipped] : clipped;
        });
        assert.deepEqual(bad, [], `${where} ${state}`);
      };
      const axe = async (state) => {
        const result = await new AxeBuilder({ page }).analyze();
        for (const v of result.violations)
          console.log(
            v.id,
            v.nodes.map((n) => n.html.slice(0, 90)),
          );
        assert.equal(result.violations.length, 0, `${where} ${state}: axe`);
      };
      const small = () =>
        page.evaluate(() =>
          [
            ...document.querySelectorAll(
              "button, a:not(.skip), input:not([type=checkbox]), label",
            ),
          ]
            .filter(
              (el) =>
                el.checkVisibility() &&
                (!document.querySelector("dialog[open]") ||
                  el.closest("dialog")),
            )
            .map((el) => [
              el.outerHTML.slice(0, 60),
              el.getBoundingClientRect(),
            ])
            .filter(([, r]) => r.height < 44 || r.width < 44)
            .map(([html, r]) => `${html} ${r.width}x${r.height}`),
        );
      const pairs = async (state) => {
        const found = await page.evaluate(contrast);
        const low = found.filter((p) => p.ratio < 4.5);
        assert.deepEqual(low, [], `${where} ${state}: contrast`);
        return Math.min(...found.map((p) => p.ratio));
      };

      // Open state.
      const dialog = page.getByRole("alertdialog");
      assert.ok(await dialog.isVisible());
      assert.equal(await active(), "keep", `${where}: initial focus`);
      await fits("open");
      const box = await dialog.boundingBox();
      assert.ok(
        box.x >= 16 && box.y >= 16 && box.y + box.height <= height - 16,
      );
      assert.ok(Math.abs(box.x + box.width / 2 - width / 2) <= 1);
      if (width === 1440 && lang === "ar") {
        const boxes = await page.evaluate(() =>
          ["dialog", ".disc", "h2", ".remove", ".keep"].map((s) => {
            const r = document.querySelector(s).getBoundingClientRect();
            return `${s} ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`;
          }),
        );
        console.log(boxes.join("; "));
      }
      await page.screenshot({ path: `${out}/${lang}-${width}-open.png` });
      for (const [key, expected] of [
        ["Tab", "remove"],
        ["Tab", "keep"],
        ["Shift+Tab", "remove"],
        ["Shift+Tab", "keep"],
        ["Shift+Tab", "remove"],
      ]) {
        await page.keyboard.press(key);
        assert.equal(await active(), expected, `${where}: ${key}`);
        assert.notEqual(
          await page.evaluate(
            () => getComputedStyle(document.activeElement).outlineStyle,
          ),
          "none",
        );
      }
      await page.screenshot({ path: `${out}/${lang}-${width}-focus.png` });
      // Delete does nothing by mouse or keyboard; nor does a backdrop click.
      await page.locator(".remove").click({ force: true });
      await page.keyboard.press("Enter");
      await page.keyboard.press("Space");
      await page.mouse.click(5, 5);
      assert.ok(await dialog.isVisible());
      assert.deepEqual(await small(), [], `${where}: dialog targets`);
      await axe("open");
      const lowestOpen = await pairs("open");

      // Keep closes, focus returns to the opener, the opener reopens, Escape.
      await page.locator(".keep").click();
      assert.ok(await dialog.isHidden());
      const opener = page.locator("[aria-haspopup=dialog]:not(:disabled)");
      assert.equal(await opener.count(), 1);
      const focused = () =>
        opener.evaluate((el) => el === document.activeElement);
      assert.ok(await focused(), `${where}: focus return`);
      await page.keyboard.press("Enter");
      assert.ok(await dialog.isVisible());
      assert.equal(await active(), "keep");
      await page.keyboard.press("Escape");
      assert.ok(await dialog.isHidden());
      assert.ok(await focused(), `${where}: focus after Escape`);

      // Closed state: only the language link, skip link and reopen are live.
      const live = await page.evaluate(() =>
        [...document.querySelectorAll("a, button, input, select, textarea")]
          .filter(
            (el) =>
              el.checkVisibility() && !el.disabled && !el.closest("dialog"),
          )
          .map((el) => el.className || el.getAttribute("aria-haspopup")),
      );
      assert.deepEqual(live, ["skip", "language", "dialog"], where);
      assert.equal(await page.locator("form, nav a, main a").count(), 0);
      await fits("closed");
      assert.deepEqual(
        width < 500 ? await small() : [],
        [],
        `${where}: page targets`,
      );
      await axe("closed");
      const lowestClosed = await pairs("closed");
      await page.screenshot({
        path: `${out}/${lang}-${width}-closed.png`,
        fullPage: true,
      });
      await page.reload({ waitUntil: "networkidle" });
      await page.keyboard.press("Escape");
      await page.reload({ waitUntil: "networkidle" });
      assert.equal(new URL(page.url()).pathname, `/${lang}`);
      assert.deepEqual(errors, [], `${where}: console errors`);
      assert.deepEqual(outside, [], `${where}: writes or outside requests`);
      assert.deepEqual(art, [], `${where}: image requests`);
      console.log(where, "OK; lowest contrast", lowestOpen, lowestClosed);
      await context.close();
    }
  }
  console.log("PASS");
} finally {
  await browser.close();
}
