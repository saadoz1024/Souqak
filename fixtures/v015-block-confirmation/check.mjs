// Replay: node fixtures/v015-block-confirmation/check.mjs [screenshot-folder]
// Needs the repository's dev dependencies and an installed Google Chrome.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "@playwright/test";

const fixture = new URL("./index.html", import.meta.url);
const shots = process.argv[2] && resolve(process.argv[2]);
if (shots) {
  const repository = fileURLToPath(new URL("../../", import.meta.url));
  const inside = relative(repository, shots);
  assert(
    inside.startsWith("..") || isAbsolute(inside),
    "Screenshots are private. Choose a folder outside the repository.",
  );
  await mkdir(shots, { recursive: true });
}

const digest = async () =>
  createHash("sha256")
    .update(await readFile(fixture))
    .digest("hex");

// WCAG 2.x relative luminance, with translucent layers composited first.
function ratio(foreground, ...backgrounds) {
  const parse = (value) => {
    const [r, g, b, a = 1] = value.match(/[\d.]+/g).map(Number);
    return [r, g, b, a];
  };
  const over = (top, bottom) =>
    top.slice(0, 3).map((c, i) => c * top[3] + bottom[i] * (1 - top[3]));
  const base = backgrounds
    .map(parse)
    .reduceRight((bottom, top) => over(top, bottom), [255, 255, 255]);
  const luminance = (rgb) =>
    rgb
      .map((c) => c / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const [high, low] = [
    luminance(over(parse(foreground), base)),
    luminance(base),
  ].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}

const before = await digest();
const browser = await chromium.launch({ channel: "chrome", headless: true });
console.log(`Chrome ${browser.version()} headless`);

try {
  for (const locale of ["ar", "en"]) {
    // 1440x1204 is the source frame size; the other two are the screen checks.
    for (const [width, height] of [
      [1440, 1204],
      [1366, 900],
      [390, 844],
    ]) {
      const name = `${locale}-${width}x${height}`;
      const context = await browser.newContext({
        viewport: { width, height },
        offline: true,
      });
      const page = await context.newPage();
      const messages = [];
      const requests = [];
      page.on("pageerror", (error) => messages.push(error.message));
      page.on("console", (message) => messages.push(message.text()));
      context.on("request", (request) =>
        requests.push(`${request.method()} ${request.url()}`),
      );

      const url = `${fixture.href}${locale === "en" ? "?lang=en" : ""}`;
      await page.goto(url);
      const dialog = page.locator("#confirm");
      const opener = page.locator("#open");
      const cancel = page.locator("#cancel");
      const block = dialog.locator("button:disabled");
      const isOpen = () => dialog.evaluate((node) => node.open);
      const focused = () => page.evaluate(() => document.activeElement.id);
      const noOverflow = () =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            [...document.querySelectorAll("body *")].every((node) => {
              const box = node.getBoundingClientRect();
              return (
                !box.width ||
                (box.left >= -0.5 && box.right <= innerWidth + 0.5)
              );
            }),
        );
      const axe = async () =>
        assert.deepEqual(
          (await new AxeBuilder({ page }).analyze()).violations,
          [],
          `${name}: axe`,
        );

      assert.equal(
        await page.locator("html").getAttribute("dir"),
        locale === "ar" ? "rtl" : "ltr",
      );
      assert.equal(await page.getByRole("row").count(), 6);
      const rows = await page.locator("tbody").innerText();
      await axe();
      assert(await noOverflow(), `${name}: page overflow`);
      assert((await opener.boundingBox()).height >= 44);

      // Keyboard only: Tab to the trigger and open with Enter.
      await page.keyboard.press("Tab");
      assert.equal(await focused(), "open");
      await page.keyboard.press("Enter");
      assert(await dialog.evaluate((node) => node.matches(":modal")));
      assert.equal(await focused(), "cancel");
      assert.equal(
        await cancel.evaluate((node) => getComputedStyle(node).outlineStyle),
        "solid",
      );

      for (const key of ["Tab", "Tab", "Shift+Tab", "Shift+Tab"]) {
        await page.keyboard.press(key);
        assert.equal(await focused(), "cancel", `${name}: trap ${key}`);
      }
      // Trap still holds after a pointer moves focus off the button.
      await page.locator("#question").click();
      await page.keyboard.press("Tab");
      assert.equal(await focused(), "cancel");

      assert(await block.isDisabled());
      await block.click({ force: true });
      await block.evaluate((node) => node.click());
      await page.mouse.click(4, 4);
      assert(await isOpen(), `${name}: Block or backdrop closed the dialog`);
      await page.keyboard.press("Tab");

      await axe();
      assert(await noOverflow(), `${name}: dialog overflow`);
      const box = await dialog.boundingBox();
      assert(box.x >= 16 && box.x + box.width <= width - 16);
      assert(box.y >= 16 && box.y + box.height <= height - 16);
      assert(
        await dialog.evaluate(
          (node) => node.scrollHeight <= node.clientHeight + 1,
        ),
      );
      for (const button of [block, cancel])
        assert((await button.boundingBox()).height >= 44);

      const colors = await page.evaluate(() => {
        const read = (selector) => {
          const style = getComputedStyle(document.querySelector(selector));
          return [style.color, style.backgroundColor, style.outlineColor];
        };
        const backdrop = getComputedStyle(
          document.querySelector("#confirm"),
          "::backdrop",
        ).backgroundColor;
        return {
          page: read("body")[1],
          card: read("#confirm")[1],
          backdrop,
          title: read("#question"),
          impact: read("#impact"),
          reason: read("#unavailable"),
          block: read("button:disabled"),
          cancel: read("#cancel"),
          icon: read(".icon"),
          subtitle: read("header p"),
          badge: read(".status"),
          opener: read("#open"),
        };
      });
      const contrast = {
        title: [ratio(colors.title[0], colors.card), 4.5],
        impact: [ratio(colors.impact[0], colors.card), 4.5],
        reason: [ratio(colors.reason[0], colors.card), 4.5],
        // Disabled text is exempt from WCAG; held to 4.5 so it stays readable.
        block: [ratio(colors.block[0], colors.block[1]), 4.5],
        cancel: [ratio(colors.cancel[0], colors.cancel[1]), 4.5],
        focusRing: [ratio(colors.cancel[2], colors.card), 3],
        icon: [ratio(colors.icon[0], colors.icon[1], colors.card), 3],
        subtitle: [ratio(colors.subtitle[0], colors.page), 4.5],
        badge: [ratio(colors.badge[0], colors.badge[1]), 4.5],
        opener: [ratio(colors.opener[0], colors.opener[1]), 4.5],
      };
      for (const [part, [value, minimum]] of Object.entries(contrast))
        assert(value >= minimum, `${name}: ${part} contrast ${value}`);

      if (shots)
        await page.screenshot({ path: join(shots, `${name}-open.png`) });

      await page.keyboard.press("Escape");
      assert(!(await isOpen()));
      assert.equal(await focused(), "open");

      await page.keyboard.press("Space");
      assert.equal(await focused(), "cancel");
      await page.keyboard.press("Enter");
      assert(!(await isOpen()));
      assert.equal(await focused(), "open");

      await opener.click();
      await cancel.click();
      assert(!(await isOpen()));
      assert.equal(await focused(), "open");
      if (shots)
        await page.screenshot({ path: join(shots, `${name}-closed.png`) });

      assert.equal(await page.locator("tbody").innerText(), rows);
      const stored = await page.evaluate(() => {
        try {
          return localStorage.length + sessionStorage.length;
        } catch {
          return 0;
        }
      });
      assert.equal(stored, 0);
      assert.deepEqual(await context.cookies(), []);
      assert.deepEqual(requests, [`GET ${url}`], `${name}: requests`);
      assert.deepEqual(messages, [], `${name}: console`);

      console.log(
        `PASS ${name} dialog=${[box.x, box.y, box.width, box.height].map(Math.round).join(",")} contrast ${Object.entries(
          contrast,
        )
          .map(([part, [value]]) => `${part}=${value.toFixed(2)}`)
          .join(" ")}`,
      );
      await context.close();
    }
  }
} finally {
  await browser.close();
}

assert.equal(await digest(), before);
console.log(`Fixture unchanged, SHA-256 ${before}`);
