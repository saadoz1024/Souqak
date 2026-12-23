// Browser checks for the six language and size cases.
// Usage: node fixtures/v047-vendor-appearance-state/check.mjs <capture folder outside the repository>
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AxeBuilder } from "@axe-core/playwright";
import { chromium } from "@playwright/test";
import { start } from "./preview.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const out = process.argv[2] && resolve(process.argv[2]);
assert.ok(out, "Give a capture folder.");
assert.ok(relative(root, out).startsWith(".."), "Keep captures outside Git.");
await mkdir(out, { recursive: true });

// WCAG contrast of two "rgb(r, g, b)" colours.
function contrast(a, b) {
  const light = (colour) => {
    const [r, g, bl] = colour
      .match(/\d+/g)
      .slice(0, 3)
      .map((v) => v / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [high, low] = [light(a), light(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

const server = await start(0);
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: "chrome" });
const sizes = [
  [1440, 900],
  [1366, 900],
  [390, 844],
];

try {
  for (const lang of ["ar", "en"]) {
    for (const [width, height] of sizes) {
      const name = `${lang}-${width}x${height}`;
      const context = await browser.newContext({
        viewport: { width, height },
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      const problems = [];
      const requests = [];
      page.on("console", (message) => {
        if (["error", "warning"].includes(message.type()))
          problems.push(message.text());
      });
      page.on("pageerror", (error) => problems.push(error.message));
      context.on("request", (request) => requests.push(request.url()));
      const url = `${origin}/?lang=${lang}`;
      await page.goto(url);
      await page.evaluate(() => document.fonts.ready);

      assert.equal(
        await page.locator("html").getAttribute("dir"),
        lang === "ar" ? "rtl" : "ltr",
      );
      assert.equal(
        await page.evaluate(
          (sample) => document.fonts.check('14px "Alexandria Fixture"', sample),
          lang === "ar" ? "أ" : "a",
        ),
        true,
        "project font",
      );

      const layout = await page.evaluate(() => {
        const root = document.documentElement;
        const boxes = (selector) =>
          [...document.querySelectorAll(selector)]
            .map((el) => ({ el, box: el.getBoundingClientRect() }))
            .filter(({ box }) => box.width);
        // Text that spills out of its own box is cut off or overlapping.
        const spilled = boxes("main *:not(svg):not(svg *)")
          .filter(
            ({ el }) => el.clientWidth && el.scrollWidth > el.clientWidth + 1,
          )
          .map(({ el }) => `${el.tagName}.${el.className}`);
        const outside = boxes("main *")
          .filter(({ box }) => box.left < -1 || box.right > innerWidth + 1)
          .map(({ el }) => el.tagName);
        const overlaps = (selector) => {
          const all = boxes(selector);
          return all.flatMap((a, i) =>
            all
              .slice(i + 1)
              .filter(
                (b) =>
                  a.box.left < b.box.right - 1 &&
                  b.box.left < a.box.right - 1 &&
                  a.box.top < b.box.bottom - 1 &&
                  b.box.top < a.box.bottom - 1,
              )
              .map((b) => `${a.el.tagName}/${b.el.tagName}`),
          );
        };
        return {
          wide: root.scrollWidth - innerWidth,
          tall: root.scrollHeight - innerHeight,
          spilled,
          outside,
          overlaps: [
            ...overlaps("header > *"),
            ...overlaps(".work > *"),
            ...overlaps(".features li"),
            ...overlaps(".nav i"),
            ...overlaps(".arrow, .copy i, .art, .dots"),
          ],
          small: boxes("button")
            .filter(({ box }) => box.width < 44 || box.height < 44)
            .map(({ el, box }) => `${el.id || el.className} ${box.height}`),
        };
      });
      assert.ok(layout.wide <= 0, `${name} sideways scroll ${layout.wide}`);
      assert.deepEqual(layout.spilled, [], `${name} spilled`);
      assert.deepEqual(layout.outside, [], `${name} outside`);
      assert.deepEqual(layout.overlaps, [], `${name} overlaps`);
      if (width === 390)
        assert.deepEqual(layout.small, [], `${name} targets under 44px`);
      else assert.ok(layout.tall <= 0, `${name} page scrolls ${layout.tall}`);

      // The preview carries no artwork or words of its own.
      assert.deepEqual(
        await page.evaluate(() => {
          const store = document.querySelector(".store");
          return {
            artwork: store.querySelectorAll(
              "svg, img, picture, canvas, video, object, use",
            ).length,
            words: store.textContent.trim(),
            backgrounds: [store, ...store.querySelectorAll("*")].filter(
              (el) => getComputedStyle(el).backgroundImage !== "none",
            ).length,
          };
        }),
        { artwork: 0, words: "", backgrounds: 0 },
        `${name} preview artwork`,
      );

      // The wireframe keeps the page's layout and hierarchy.
      const picture = await page.evaluate(() => {
        const store = document.querySelector(".store");
        const box = (selector) =>
          store.querySelector(selector).getBoundingClientRect();
        const rows = new Set(
          [...store.querySelectorAll(".features li")].map((li) =>
            Math.round(li.getBoundingClientRect().top),
          ),
        );
        return {
          role: store.parentElement.getAttribute("role"),
          label: store.parentElement.getAttribute("aria-label"),
          hidden: store.getAttribute("aria-hidden"),
          destinations: document.querySelectorAll("a[href], form, [onclick]")
            .length,
          nav: store.querySelectorAll(".nav i").length,
          features: store.querySelectorAll(".features li").length,
          featureRows: rows.size,
          stacked:
            box(".bar").bottom <= box(".hero").top + 1 &&
            box(".hero").bottom <= box(".features").top + 1,
          headlineLeads: box(".head").height > 2 * box(".lead").height,
          copyRight: box(".copy").left >= box(".art").right,
          copyAbove: box(".copy").bottom <= box(".art").top,
        };
      });
      const { label, copyRight, copyAbove, ...shape } = picture;
      assert.ok(label, `${name} picture label`);
      assert.deepEqual(
        shape,
        {
          role: "img",
          hidden: "true",
          destinations: 0,
          nav: 5,
          features: 4,
          featureRows: width === 390 ? 2 : 1,
          stacked: true,
          headlineLeads: true,
        },
        `${name} picture`,
      );
      assert.ok(width === 390 ? copyAbove : copyRight, `${name} banner order`);

      const axe = await new AxeBuilder({ page }).analyze();
      assert.deepEqual(
        axe.violations.map((v) => `${v.id}: ${v.nodes[0].target}`),
        [],
        `${name} axe`,
      );

      // Boundaries of enabled and disabled controls against what surrounds them.
      const edges = await page.evaluate(() => {
        const css = (selector) =>
          getComputedStyle(document.querySelector(selector));
        return {
          action: [css(".action").borderTopColor, css("body").backgroundColor],
          tab: [
            css('[aria-selected="true"]').borderBottomColor,
            css(".card").backgroundColor,
          ],
          back: [css(".back").color, css(".back").backgroundColor],
        };
      });
      const ratios = Object.fromEntries(
        Object.entries(edges).map(([key, [a, b]]) => [
          key,
          Number(contrast(a, b).toFixed(2)),
        ]),
      );
      assert.ok(
        Object.values(ratios).every((r) => r >= 3),
        `${name} edges`,
      );

      await page.screenshot({
        path: join(out, `${name}.png`),
        fullPage: width === 390,
      });

      // Disabled actions: click, Enter and Space change nothing.
      const reasons = await page
        .locator('button[aria-disabled="true"]')
        .evaluateAll((all) =>
          all.map((el) =>
            document
              .getElementById(el.getAttribute("aria-describedby"))
              ?.innerText.trim(),
          ),
        );
      assert.equal(reasons.length, 3);
      assert.ok(reasons.every(Boolean), `${name} reasons`);
      const before = await page.locator("main").innerHTML();
      const sent = requests.length;
      for (const button of await page
        .locator('button[aria-disabled="true"]')
        .all()) {
        await button.click({ force: true });
        await button.press("Enter");
        await button.press("Space");
      }
      assert.equal(await page.locator("main").innerHTML(), before);
      assert.equal(page.url(), url);

      // Keyboard order, with a visible ring on every stop.
      await page.goto(url);
      const stops = [];
      for (let i = 0; i < 5; i++) {
        await page.keyboard.press("Tab");
        stops.push(
          await page.evaluate(() => {
            const el = document.activeElement;
            const style = getComputedStyle(el);
            const ring =
              style.outlineStyle !== "none" &&
              parseFloat(style.outlineWidth) >= 2;
            return `${el.id || el.className}${ring ? "" : " NO RING"}`;
          }),
        );
      }
      assert.deepEqual(
        stops,
        ["back", "action view", "action save", "t-custom", "p-custom"],
        `${name} tab order`,
      );

      // Tabs: arrows follow the reading direction, Home and End jump.
      const forward = lang === "ar" ? "ArrowLeft" : "ArrowRight";
      const backward = lang === "ar" ? "ArrowRight" : "ArrowLeft";
      await page.locator("#t-custom").focus();
      for (const [key, id] of [
        [forward, "fonts"],
        [forward, "advanced"],
        [forward, "custom"],
        [backward, "advanced"],
        ["Home", "custom"],
        ["End", "advanced"],
      ]) {
        await page.keyboard.press(key);
        assert.equal(
          await page.evaluate(() => document.activeElement.id),
          `t-${id}`,
          `${name} ${key}`,
        );
        assert.equal(
          await page.locator(`#t-${id}`).getAttribute("aria-selected"),
          "true",
        );
        assert.equal(await page.locator("[role=tabpanel]:visible").count(), 1);
        assert.ok(await page.locator(`#p-${id}`).isVisible());
      }
      await page.locator("#t-fonts").click();
      assert.ok(await page.locator("#p-fonts").isVisible());
      const after = await new AxeBuilder({ page }).analyze();
      assert.deepEqual(
        after.violations.map((v) => v.id),
        [],
        `${name} axe 2`,
      );

      // Nothing leaves this machine, is stored, or moves.
      assert.deepEqual(
        requests.filter((r) => !r.startsWith(origin) && !r.startsWith("data:")),
        [],
        `${name} outside request`,
      );
      assert.ok(sent > 0);
      assert.deepEqual(
        await page.evaluate(() => [
          localStorage.length,
          sessionStorage.length,
          document.cookie,
          document.getAnimations().length,
        ]),
        [0, 0, "", 0],
      );
      assert.deepEqual(problems, [], `${name} console`);
      console.log(
        `PASS ${name} contrast ${JSON.stringify(ratios)} small-targets ${layout.small.length}`,
      );
      await context.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
