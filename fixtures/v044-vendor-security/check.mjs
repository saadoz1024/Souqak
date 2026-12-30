// Browser checks for the six language and size cases.
// Usage: node fixtures/v044-vendor-security/check.mjs <capture folder outside the repository>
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

const server = await start(0);
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: "chrome" });
const sizes = [
  [1440, 984],
  [1366, 900],
  [390, 844],
];
const actionReasons = 8; // one visible reason for each operational action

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
      page.on("request", (request) =>
        requests.push([request.method(), request.url()]),
      );
      await page.goto(`${origin}/?lang=${lang}`);
      await page.evaluate(() => document.fonts.ready);

      assert.equal(
        await page.locator("html").getAttribute("dir"),
        lang === "ar" ? "rtl" : "ltr",
      );
      assert.equal(
        await page.evaluate(() =>
          document.fonts.check('14px "Alexandria Fixture"', "أ a"),
        ),
        true,
        "project font",
      );
      const layout = await page.evaluate(() => {
        const wide = document.documentElement.scrollWidth - innerWidth;
        const clipped = [...document.querySelectorAll("body *:not(.sr)")]
          .filter((el) => {
            const box = el.getBoundingClientRect();
            return box.width && (box.left < -1 || box.right > innerWidth + 1);
          })
          .map((el) => el.tagName);
        const small = [...document.querySelectorAll("button, a")]
          .map((el) => el.getBoundingClientRect())
          .filter((box) => box.width < 44 || box.height < 44).length;
        return { wide, clipped, small };
      });
      assert.ok(layout.wide <= 0, `${name} sideways scroll ${layout.wide}`);
      // A cut-off placeholder passes the box checks, so measure its text.
      assert.ok(
        await page.locator("input").evaluate((el) => {
          const paint = document.createElement("canvas").getContext("2d");
          paint.font = getComputedStyle(el).font;
          return paint.measureText(el.placeholder).width <= el.clientWidth;
        }),
        `${name} search placeholder cut off`,
      );
      assert.deepEqual(layout.clipped, [], `${name} clipped`);
      assert.equal(layout.small, 0, `${name} targets under 44px`);

      // Every button is disabled and points at a visible, non-empty reason.
      const buttons = await page.locator("button").evaluateAll((all) =>
        all.map((el) => {
          const id = el.getAttribute("aria-describedby");
          const reason = id && document.getElementById(id);
          return {
            off: el.getAttribute("aria-disabled") === "true",
            id,
            reason: Boolean(reason?.innerText.trim()),
          };
        }),
      );
      assert.ok(buttons.every((b) => b.off && b.reason));
      assert.equal(
        new Set(buttons.map((b) => b.id).filter((id) => id.startsWith("r-")))
          .size,
        actionReasons,
      );
      assert.equal(
        await page.locator("a").count(),
        1,
        "only the language link",
      );
      assert.equal(await page.locator("form").count(), 0);

      const axe = await new AxeBuilder({ page }).analyze();
      assert.deepEqual(
        axe.violations.map((v) => `${v.id}: ${v.nodes[0].target}`),
        [],
        `${name} axe`,
      );
      await page.screenshot({
        path: join(out, `${name}.png`),
        fullPage: width !== 1440,
      });

      // Denied actions: click, Enter and Space change nothing.
      const before = await page.locator("body").innerHTML();
      const sent = requests.length;
      const url = page.url();
      for (const button of await page.locator("button").all()) {
        await button.click({ force: true });
        await button.press("Enter");
        await button.press("Space");
      }
      await page.locator("input").click({ force: true });
      await page.keyboard.type("x");
      await page.keyboard.press("Enter");
      assert.equal(await page.locator("input").inputValue(), "");
      assert.equal(await page.locator("body").innerHTML(), before);
      assert.equal(page.url(), url);
      assert.equal(requests.length, sent, `${name} request after action`);
      assert.deepEqual(
        await page.evaluate(() => [
          localStorage.length,
          sessionStorage.length,
          document.cookie,
        ]),
        [0, 0, ""],
      );

      // Keyboard reaches every control once, each with a visible focus ring.
      await page.goto(url);
      const total = await page.locator("a, button, input").count();
      const seen = new Set();
      for (let i = 0; i < total; i++) {
        await page.keyboard.press("Tab");
        const focus = await page.evaluate(() => {
          const el = document.activeElement;
          const style = getComputedStyle(el);
          return {
            key: [...document.querySelectorAll("*")].indexOf(el),
            ring:
              style.outlineStyle !== "none" &&
              parseFloat(style.outlineWidth) >= 2,
          };
        });
        assert.ok(focus.ring, `${name} no focus ring at stop ${i}`);
        seen.add(focus.key);
      }
      assert.equal(seen.size, total, `${name} keyboard stops`);

      // Read-only traffic to this fixture only.
      assert.ok(
        requests.every(
          ([method, to]) =>
            method === "GET" &&
            (to.startsWith(`${origin}/`) || to === "data:,"),
        ),
        JSON.stringify(requests),
      );
      assert.deepEqual(problems, [], `${name} console`);
      console.log(`${name}: pass (${total} keyboard stops)`);

      if (width === 1440 && lang === "ar") {
        console.log(
          await page.locator("main").ariaSnapshot(),
          await page.locator(".card").evaluateAll((cards) =>
            cards.map((card) => {
              const b = card.getBoundingClientRect();
              return [b.x, b.y, b.width, b.height].map(Math.round).join(" ");
            }),
          ),
        );
      }
      await context.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
