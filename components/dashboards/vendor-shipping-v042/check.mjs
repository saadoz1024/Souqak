// Focused browser check of the static preview in the installed Chrome.
// Usage: node components/dashboards/vendor-shipping-v042/check.mjs <output folder>
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";
import { renderPreview } from "./preview.mjs";

if (!process.argv[2])
  throw new Error("Give an output folder outside the repository.");
const output = resolve(process.argv[2]);
const files = await renderPreview(output);
const sizes = [
  [1440, 1263],
  [1366, 900],
  [390, 844],
  [320, 700],
];
const browser = await chromium.launch({ channel: "chrome" });
let failures = 0;

for (const language of ["ar", "en"]) {
  for (const [width, height] of sizes) {
    const label = `${language} ${width}x${height}`;
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    const errors = [];
    const requests = [];
    page.on(
      "console",
      (message) => message.type() === "error" && errors.push(message.text()),
    );
    page.on("pageerror", (error) => errors.push(error.message));
    page.on(
      "request",
      (request) =>
        !/^(file|data):/.test(request.url()) && requests.push(request.url()),
    );
    try {
      await page.goto(pathToFileURL(files[language]).href);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: join(output, `v042-${language}-${width}x${height}.png`),
        fullPage: true,
      });

      assert.equal(
        await page.locator("section").getAttribute("dir"),
        language === "ar" ? "rtl" : "ltr",
      );
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
        0,
        "sideways scroll",
      );
      const clipped = await page
        .locator("section *")
        .evaluateAll((nodes) =>
          nodes
            .filter(
              (node) =>
                node.clientWidth > 1 && node.scrollWidth > node.clientWidth + 1,
            )
            .map((node) => `${node.tagName}.${node.getAttribute("class")}`),
        );
      assert.deepEqual(clipped, [], "clipped content");

      assert.equal(await page.locator("dl > div").count(), 5);
      const buttons = page.getByRole("button");
      assert.equal(await buttons.count(), 2);
      const reason = await page.locator("#v042-unavailable").innerText();
      const url = page.url();
      const markup = await page.locator("section").innerHTML();
      await expect(page.getByRole("navigation")).toHaveAccessibleName(/.+/);
      await expect(page.locator("[aria-current=page]")).toHaveCount(1);
      for (let index = 0; index < 2; index += 1) {
        const button = buttons.nth(index);
        await page.keyboard.press("Tab");
        assert.equal(
          await button.evaluate((node) => node === document.activeElement),
          true,
          "keyboard order",
        );
        assert.equal(
          await button.evaluate((node) => getComputedStyle(node).outlineStyle),
          "solid",
          "visible focus",
        );
        assert.equal(await button.isDisabled(), true);
        await expect(button).toHaveAccessibleName(/.+/);
        await expect(button).toHaveAccessibleDescription(reason);
        assert.ok((await button.boundingBox()).height >= 44, "target height");
        await page.keyboard.press("Enter");
        await page.keyboard.press("Space");
        await button.click({ force: true });
        assert.equal(page.url(), url, "no navigation");
        await button.focus();
      }
      assert.equal(
        await page.locator("section").innerHTML(),
        markup,
        "disabled actions change nothing",
      );
      await page.keyboard.press("Tab");
      assert.equal(
        await page.evaluate(() => document.activeElement === document.body),
        true,
        "nothing else is focusable",
      );
      assert.equal(
        await page.locator("a, form").count(),
        0,
        "no navigation or submit",
      );

      const { violations } = await new AxeBuilder({ page }).analyze();
      assert.deepEqual(
        violations.map(
          (violation) => `${violation.id}: ${violation.nodes.length}`,
        ),
        [],
        "axe",
      );
      assert.deepEqual(errors, [], "console errors");
      assert.deepEqual(requests, [], "network requests");
      console.log(`PASS ${label}`);
    } catch (error) {
      failures += 1;
      console.log(`FAIL ${label}: ${error.message}`);
    }
    await context.close();
  }
}

await browser.close();
process.exitCode = failures ? 1 : 0;
