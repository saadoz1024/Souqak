// Six headless Chrome cases for the V052 fixture.
// Usage: node fixtures/v052-vendor-investment-store-details/check.mjs <capture folder outside the repository>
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
const browser = await chromium.launch({ channel: "chrome", headless: true });
const sizes = [
  [1440, 1243],
  [1366, 900],
  [390, 844],
];
const controls = "a, button, input, [tabindex]";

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

      const html = page.locator("html");
      assert.equal(await html.getAttribute("lang"), lang);
      assert.equal(
        await html.getAttribute("dir"),
        lang === "ar" ? "rtl" : "ltr",
      );
      assert.ok(
        await page.evaluate(() =>
          [...document.fonts].some(
            (f) =>
              f.family.includes("Alexandria Fixture") && f.status === "loaded",
          ),
        ),
        `${name} project font`,
      );
      if (lang === "en")
        assert.equal(
          await page.evaluate(() =>
            // The logo stays bilingual in both languages, as in the source.
            /[\u0621-\u064a]{2}/.test(
              document.body.innerText.replace(
                document.querySelector(".brand").innerText,
                "",
              ),
            ),
          ),
          false,
          `${name} untranslated Arabic`,
        );

      const layout = await page.evaluate((selector) => {
        const all = [...document.querySelectorAll(selector)];
        const box = (el) => el.getBoundingClientRect();
        return {
          wide: document.documentElement.scrollWidth - innerWidth,
          height: document.documentElement.scrollHeight,
          clipped: [...document.querySelectorAll("body *:not(script)")]
            .filter((el) => {
              const b = box(el);
              return b.width && (b.left < -1 || b.right > innerWidth + 1);
            })
            .map((el) => el.tagName),
          // Text that does not fit its own control.
          squeezed: [...document.querySelectorAll("button, input, a")]
            .filter(
              (el) =>
                el.scrollWidth > el.clientWidth + 1 && !el.matches(".icons *"),
            )
            .map((el) => el.outerHTML.slice(0, 80)),
          small: all
            .filter((el) => box(el).width < 44 || box(el).height < 44)
            .map((el) => el.outerHTML.slice(0, 80)),
          cards: [...document.querySelectorAll(".card")].map((el) => {
            const b = box(el);
            return [b.x, b.y, b.width, b.height].map(Math.round);
          }),
        };
      }, controls);
      assert.ok(layout.wide <= 0, `${name} sideways scroll ${layout.wide}`);
      // Desktop: the sidebar is on the reading start side and the share card leads.
      if (width > 900) {
        const [side, share, info] = await page.evaluate(() =>
          ["aside", ".card:first-child", ".card:last-child"].map(
            (s) => document.querySelector(s).getBoundingClientRect().x,
          ),
        );
        const sign = lang === "ar" ? 1 : -1;
        assert.ok((side - share) * sign > 0, `${name} sidebar side`);
        assert.ok((share - info) * sign > 0, `${name} card order`);
      }
      assert.deepEqual(layout.clipped, [], `${name} clipped`);
      assert.deepEqual(layout.squeezed, [], `${name} squeezed`);
      assert.deepEqual(layout.small, [], `${name} targets under 44px`);

      // Box checks miss cut-off placeholder text, so measure it.
      assert.ok(
        await page.locator("input[type=search]").evaluate((el) => {
          const style = getComputedStyle(el);
          const paint = document.createElement("canvas").getContext("2d");
          paint.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
          const room =
            el.clientWidth -
            parseFloat(style.paddingLeft) -
            parseFloat(style.paddingRight);
          return paint.measureText(el.placeholder).width <= room;
        }),
        `${name} search placeholder cut off`,
      );
      for (const id of ["#share", "#amount"])
        assert.equal(await page.locator(id).getAttribute("dir"), "ltr");

      // Every control except the language link is denied and says why.
      const denied = page.locator("button, input, [role=slider]");
      const states = await denied.evaluateAll((all) =>
        all.map((el) => ({
          off: el.getAttribute("aria-disabled") === "true",
          why: (el.getAttribute("aria-describedby") ?? "")
            .split(" ")
            .some((id) =>
              document.getElementById(id)?.checkVisibility({
                opacityProperty: true,
                visibilityProperty: true,
              }),
            ),
        })),
      );
      assert.ok(
        states.every((s) => s.off && s.why),
        `${name} denied state`,
      );
      assert.equal(await page.locator("a").count(), 1, "language link only");
      assert.equal(await page.locator("form, [href^=http]").count(), 0);
      assert.equal(await page.getByRole("switch").count(), 1);
      assert.equal(await page.getByRole("slider").count(), 1);
      assert.equal(await page.getByRole("heading", { level: 1 }).count(), 1);
      assert.equal(await page.locator("[aria-current=page]").count(), 1);

      const axe = await new AxeBuilder({ page }).analyze();
      assert.deepEqual(
        axe.violations.map((v) => `${v.id}: ${v.nodes[0].target}`),
        [],
        `${name} axe`,
      );
      await page.screenshot({
        path: join(out, `${name}.png`),
        fullPage: true,
      });

      // Denied actions: click, keys and typing change nothing.
      const snapshot = () =>
        page.evaluate(() => [
          document.body.innerHTML,
          [...document.querySelectorAll("input")].map((i) => i.value),
          location.href,
        ]);
      const before = await snapshot();
      const sent = requests.length;
      for (const control of await denied.all()) {
        await control.click({ force: true });
        for (const key of ["Enter", "Space", "ArrowLeft", "ArrowRight", "x"])
          await control.press(key);
      }
      assert.deepEqual(await snapshot(), before, `${name} inert`);
      assert.equal(requests.length, sent, `${name} request after action`);
      assert.deepEqual(
        await page.evaluate(() => [
          localStorage.length,
          sessionStorage.length,
          document.cookie,
        ]),
        [0, 0, ""],
      );

      // Tab reaches every control once, in order, with a visible focus ring.
      await page.goto(`${origin}/?lang=${lang}`);
      const total = await page.locator(controls).count();
      const seen = new Set();
      for (let i = 0; i < total; i++) {
        await page.keyboard.press("Tab");
        const focus = await page.evaluate((selector) => {
          const el = document.activeElement;
          const style = getComputedStyle(el);
          return {
            index: [...document.querySelectorAll(selector)].indexOf(el),
            ring:
              style.outlineStyle !== "none" &&
              parseFloat(style.outlineWidth) >= 2,
          };
        }, controls);
        assert.ok(focus.ring, `${name} no focus ring at stop ${i}`);
        assert.equal(focus.index, i, `${name} tab order at stop ${i}`);
        seen.add(focus.index);
      }
      assert.equal(seen.size, total);

      // The language link works from the keyboard and stays in this fixture.
      const other = lang === "ar" ? "en" : "ar";
      await page.locator(".lang").press("Enter");
      await page.waitForURL(`${origin}/?lang=${other}`);
      await page.waitForLoadState("load");
      await page.evaluate(() => document.fonts.ready);

      assert.ok(
        requests.every(
          ([method, to]) =>
            method === "GET" &&
            (to.startsWith(`${origin}/`) || to === "data:,"),
        ),
        JSON.stringify(requests),
      );
      assert.deepEqual(problems, [], `${name} console`);
      console.log(
        `${name}: pass, ${total} tab stops, page height ${layout.height}, cards ${JSON.stringify(layout.cards)}`,
      );
      await context.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
