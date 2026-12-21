// Browser checks for the offline fixture: node fixtures/v043-vendor-payment/check.mjs
// SOUQAK_NODE_MODULES: another node_modules folder, when this checkout has none.
// SOUQAK_CAPTURES: a private folder for screenshots. Never a folder inside Git.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(
  process.env.SOUQAK_NODE_MODULES
    ? join(process.env.SOUQAK_NODE_MODULES, "resolve.cjs")
    : import.meta.url,
);
const { chromium } = require("@playwright/test");
const { default: AxeBuilder } = require("@axe-core/playwright");
const fixture = new URL("./index.html", import.meta.url).href;
const captures = process.env.SOUQAK_CAPTURES;
const sizes = [
  [390, 844],
  [1366, 900],
  [1440, 1232],
];

const state = () => ({
  url: location.href.replace(/#.*/, ""),
  html: document.body.innerHTML,
  values: [...document.querySelectorAll("input")].map(
    (e) => `${e.value}|${e.checked}`,
  ),
  stored: localStorage.length + sessionStorage.length + document.cookie.length,
});

// A key press that scrolls the page must not still be moving at the next click.
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--disable-smooth-scrolling"],
});
let failed = 0;
try {
  console.log(`Chrome ${browser.version()}`);
  for (const lang of ["ar", "en"]) {
    for (const [width, height] of sizes) {
      const tag = `${lang}-${width}x${height}`;
      const context = await browser.newContext({
        viewport: { width, height },
        offline: true,
        reducedMotion: "reduce",
      });
      try {
        const page = await context.newPage();
        const errors = [];
        const requests = [];
        page.on("console", (m) => {
          if (["error", "warning"].includes(m.type())) errors.push(m.text());
        });
        page.on("pageerror", (e) => errors.push(e.message));
        page.on("request", (r) => requests.push(r.url()));
        await page.goto(`${fixture}?lang=${lang}`);

        const root = page.locator("html");
        assert.equal(await root.getAttribute("lang"), lang);
        assert.equal(
          await root.getAttribute("dir"),
          lang === "ar" ? "rtl" : "ltr",
        );

        // Translation coverage: visible text and names use one language.
        const copy = await page.evaluate(() =>
          [
            document.title,
            document.body.innerText,
            ...[
              ...document.querySelectorAll("[aria-label], [placeholder]"),
            ].map((e) => `${e.ariaLabel ?? ""} ${e.placeholder ?? ""}`),
          ].join("\n"),
        );
        if (lang === "en") assert.doesNotMatch(copy, /[\u0600-\u06ff]/);
        else
          assert.deepEqual(
            copy.match(/[A-Za-z]{2,}/g),
            ["EN"],
            "Latin words in the Arabic page",
          );

        // ARIA: groups, switches and reasons.
        assert.equal(await page.getByRole("radiogroup").count(), 2);
        assert.equal(await page.getByRole("switch").count(), 3);
        assert.equal(
          await page.getByRole("switch", { checked: true }).count(),
          3,
        );
        assert.equal(await page.getByRole("radio").count(), 5);
        assert.equal(await page.getByRole("heading", { level: 1 }).count(), 1);
        const unexplained = await page.evaluate(() =>
          [...document.querySelectorAll("button, input")]
            .filter((e) => {
              const off =
                e.disabled ||
                e.getAttribute("aria-disabled") === "true" ||
                e.readOnly;
              const why = (e.getAttribute("aria-describedby") ?? "")
                .split(" ")
                .some((id) => {
                  const note = document.getElementById(id);
                  return id.startsWith("why-") && note?.innerText.trim();
                });
              return !off || !why;
            })
            .map((e) => e.outerHTML.slice(0, 120)),
        );
        assert.deepEqual(unexplained, [], "control without state or reason");

        if (captures)
          await page.screenshot({
            path: join(captures, `${tag}.png`),
            fullPage: true,
          });

        const layout = await page.evaluate(() => {
          const boxes = [
            ...document.querySelectorAll("header, nav, main, footer, .card"),
          ].map((e) => {
            const r = e.getBoundingClientRect();
            const name = e.getAttribute("aria-labelledby") ?? e.localName;
            return [name, r.x, r.y, r.width, r.height].map((v) =>
              typeof v === "number" ? Math.round(v) : v,
            );
          });
          const outside = [...document.querySelectorAll("body *")]
            .filter(
              (e) => !e.closest(".sr, .skip") && e.getClientRects().length,
            )
            .filter((e) => {
              const r = e.getBoundingClientRect();
              return r.left < -1 || r.right > innerWidth + 1;
            })
            .map((e) => e.outerHTML.slice(0, 80));
          const clipped = [
            ...document.querySelectorAll("h1, h2, p, b, small, bdi, button"),
          ]
            .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1)
            .map((e) => e.outerHTML.slice(0, 80));
          const small = [
            ...document.querySelectorAll("button, input:not([type=radio])"),
            ...document.querySelectorAll(".choice label"),
          ]
            .map((e) => [e, e.getBoundingClientRect()])
            .filter(([, r]) => r.width < 43.5 || r.height < 43.5)
            .map(([e]) => e.outerHTML.slice(0, 80));
          return {
            width: document.documentElement.scrollWidth,
            height: document.documentElement.scrollHeight,
            boxes,
            outside,
            clipped,
            small,
          };
        });
        assert.equal(layout.width, width, "sideways scroll");
        assert.deepEqual(layout.outside, [], "content outside the page");
        assert.deepEqual(layout.clipped, [], "clipped text");
        if (width === 390) {
          const title = await page.locator("h1").boundingBox();
          assert.ok(
            title.y + title.height <= height,
            "title below first screen",
          );
        }
        if (width === 390)
          assert.deepEqual(layout.small, [], "phone target under 44 px");
        if (width === 1440)
          assert.equal(
            layout.height,
            height,
            `frame height ${JSON.stringify(layout.boxes)}`,
          );

        const scan = await new AxeBuilder({ page }).analyze();
        assert.deepEqual(
          scan.violations.map((v) => `${v.id}: ${v.nodes[0].target}`),
          [],
          "axe violations",
        );

        // Keyboard: every focus stop shows an outline, in both directions.
        const expected = await page.evaluate(
          () =>
            [...document.querySelectorAll("a, button, input")].filter(
              (e) => !e.disabled,
            ).length,
        );
        const before = await page.evaluate(state);
        const focused = () =>
          page.evaluate(() => {
            const e = document.activeElement;
            const s = getComputedStyle(e);
            const r = e.getBoundingClientRect();
            return {
              key: e.outerHTML,
              ring:
                s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 3,
              seen: r.bottom > 0 && r.top < innerHeight && r.width > 0,
            };
          });
        for (let i = 0; i < expected; i++) {
          await page.keyboard.press("Tab");
          const stop = await focused();
          assert.ok(stop.ring && stop.seen, `no visible focus: ${stop.key}`);
          if (i === 0) assert.match(stop.key, /class="skip"/);
          // Enter and Space must do nothing on every unavailable control.
          if (i > 0) {
            await page.keyboard.press("Enter");
            await page.keyboard.press("Space");
          }
        }
        await page.keyboard.press("Shift+Tab");
        assert.ok((await focused()).ring, "no visible focus going back");

        // Pointer: force past Playwright's disabled guard, as a user could click.
        for (const control of await page
          .locator("button, input, .choice label")
          .all()) {
          await control.click({ force: true });
        }
        for (const input of await page.locator("input[readonly]").all()) {
          await input.focus();
          await page.keyboard.type("9");
        }
        assert.deepEqual(await page.evaluate(state), before, "state changed");

        await page.locator(".skip").focus();
        await page.keyboard.press("Enter");
        assert.equal(
          await page.evaluate(() => document.activeElement.id),
          "main",
        );

        assert.deepEqual(errors, [], "console");
        assert.deepEqual(
          requests.filter((url) => !url.startsWith("file:")),
          [],
          "network",
        );
        assert.equal(context.pages().length, 1, "a new page opened");
        console.log(
          `PASS ${tag}: ${expected} focus stops, height ${layout.height}, ` +
            `axe ${scan.passes.length} passed / ${scan.incomplete.length} incomplete ` +
            `[${scan.incomplete.map((v) => v.id).join(", ")}], requests ${requests.length}`,
        );
        if (width === 1440) console.log(JSON.stringify(layout.boxes));
      } catch (error) {
        failed++;
        console.log(`FAIL ${tag}: ${error.message}`);
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}
process.exitCode = failed ? 1 : 0;
