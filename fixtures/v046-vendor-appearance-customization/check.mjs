import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "@playwright/test";

const out = process.argv[2];
assert.ok(out, "Pass a capture folder outside Git");
const origin = process.argv[3] ?? "http://127.0.0.1:3146";
const browser = await chromium.launch({ channel: "chrome" });
const sizes = [
  [1440, 900],
  [1366, 900],
  [390, 844],
];

// WCAG contrast of every visible text node against its composited background,
// including the dimming of unavailable actions.
const contrast = () => {
  const rgba = (value) => {
    const [r, g, b, a = 1] = value.match(/[\d.]+/g).map(Number);
    return [r, g, b, a];
  };
  const over = ([r, g, b, a], under) =>
    [r, g, b].map((c, i) => c * a + under[i] * (1 - a));
  const light = (rgb) => {
    const [r, g, b] = rgb.map((c) => {
      const v = c / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (el, color) => {
    const chain = [];
    for (let node = el; node; node = node.parentElement) chain.unshift(node);
    let back = [255, 255, 255];
    let front = null;
    for (const node of chain) {
      const style = getComputedStyle(node);
      const under = back;
      back = over(rgba(style.backgroundColor), back);
      if (node === el) front = over(rgba(color), back);
      const alpha = Number(style.opacity);
      if (alpha < 1) {
        const dim = (rgb) => over([...rgb, alpha], under);
        back = dim(back);
        if (front) front = dim(front);
      }
    }
    const [a, b] = [light(front), light(back)].sort((x, y) => y - x);
    return Math.round(((a + 0.05) / (b + 0.05)) * 100) / 100;
  };
  const found = [];
  for (const el of document.querySelectorAll("body *")) {
    const text = [...el.childNodes]
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent.trim())
      .join("");
    const box = el.getBoundingClientRect();
    if (!text || !box.width || el.closest(".skip")) continue;
    const style = getComputedStyle(el);
    found.push({ text, ratio: ratio(el, style.color), color: style.color });
  }
  const input = document.querySelector(".search input");
  found.push({
    text: "search placeholder",
    ratio: ratio(input, getComputedStyle(input, "::placeholder").color),
  });
  return found;
};

const ratios = {};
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
      if (lang === "ar" && width === 1440) assert.equal(tall, 900);
      await page.screenshot({ path: `${out}/${lang}-${width}x${height}.png` });
      await page.screenshot({
        path: `${out}/${lang}-${width}-full.png`,
        fullPage: true,
      });

      const view = await page.locator(".view").boundingBox();
      assert.ok(view.height >= 48, `${where}: store button ${view.height}`);

      // Unavailable actions: view store, then preview and activate per theme.
      const actions = page.locator("main button");
      assert.equal(await actions.count(), 9);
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
      const header = page.locator(".account button, .search input");
      assert.equal(await header.count(), 4);
      // All art is inline Lucide or CSS.
      assert.equal(await page.locator("img, picture, video").count(), 0);
      for (const el of await header.all()) assert.ok(await el.isDisabled());
      // Nothing animates, and nothing is stored in the browser.
      assert.equal(
        await page.evaluate(
          () =>
            document.getAnimations().length +
            localStorage.length +
            sessionStorage.length +
            document.cookie.length,
        ),
        0,
        where,
      );

      // Every control in reading order, each with a visible ring on screen.
      await page.reload({ waitUntil: "networkidle" });
      const focused = () =>
        page.evaluate(() => {
          const el = document.activeElement;
          const style = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return {
            name: el.getAttribute("aria-label") ?? el.textContent.trim(),
            ring: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`,
            seen: r.width > 0 && r.top >= 0 && r.bottom <= innerHeight,
          };
        });
      const expected = await page.evaluate(() =>
        [...document.querySelectorAll("a, button:not(:disabled)")]
          .filter((el) => el.offsetParent || el.className === "skip")
          .map((el) => el.getAttribute("aria-label") ?? el.textContent.trim()),
      );
      // Skip link, language, nine actions, and the menu button when narrow.
      assert.equal(expected.length, width < 900 ? 12 : 11);
      const visited = [];
      for (let i = 0; i < expected.length; i++) {
        await page.keyboard.press("Tab");
        const { name, ring, seen } = await focused();
        assert.equal(ring, "solid 3px rgb(79, 37, 130)", `${where}: ${name}`);
        assert.ok(seen, `${where}: focus off screen on ${name}`);
        visited.push(name);
        if (i === 0)
          await page.screenshot({
            path: `${out}/${lang}-${width}-skip-focus.png`,
          });
      }
      assert.deepEqual(visited, expected, `${where}: tab order`);
      await page.screenshot({ path: `${out}/${lang}-${width}-focus.png` });
      await page.keyboard.press("Shift+Tab");
      assert.equal((await focused()).name, expected.at(-2));
      await page.reload({ waitUntil: "networkidle" });
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      assert.equal(
        await page.evaluate(() => document.activeElement.id),
        "appearance",
      );
      await page.keyboard.press("Tab");
      assert.equal((await focused()).name, expected.at(-9));

      const measured = await page.evaluate(contrast);
      ratios[`${lang}-${width}`] = measured;
      assert.deepEqual(
        measured.filter((m) => m.ratio < 4.5),
        [],
        `${where}: contrast`,
      );
      const lowest = Math.min(...measured.map((m) => m.ratio));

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
      console.log(where, "height", tall, "axe 0 lowest contrast", lowest);
      await context.close();
    }
  }
  writeFileSync(`${out}/contrast.json`, JSON.stringify(ratios, null, 1));
  console.log("PASS");
} finally {
  await browser.close();
}
