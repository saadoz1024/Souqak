// Browser checks for the offline preview.
// Usage: node components/dashboards/vendor-shipping-v040/verify.mjs <folder outside the repository>
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { AxeBuilder } from "@axe-core/playwright";
import { chromium } from "@playwright/test";
import { writePreview } from "./preview.mjs";

const out = process.argv[2];
if (!out) throw new Error("Give an output folder.");
const pages = await writePreview(out);
const browser = await chromium.launch({ channel: "chrome" });
const sizes = [
  [1440, 1540],
  [1366, 900],
  [390, 844],
];

/**
 * Contrast of each text-entry boundary against the colors the browser actually
 * paints just inside and just outside it (WCAG 1.4.11 asks for 3:1).
 */
function boundaryContrast(page) {
  return page.evaluate(() => {
    const rgba = (value) => value.match(/[\d.]+/g).map(Number);
    const luminance = (channels) =>
      channels.slice(0, 3).reduce((sum, channel, i) => {
        const c = channel / 255;
        const linear = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        return sum + linear * [0.2126, 0.7152, 0.0722][i];
      }, 0);
    const ratio = (a, b) => {
      const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
      return (high + 0.05) / (low + 0.05);
    };
    const painted = (element) => {
      for (let el = element; el; el = el.parentElement) {
        const color = rgba(getComputedStyle(el).backgroundColor);
        const alpha = color[3] ?? 1;
        if (alpha === 1) return color;
        if (alpha !== 0) throw new Error("Translucent background.");
      }
      return [255, 255, 255];
    };
    const price = document.querySelector('input[inputmode="decimal"]');
    const fields = {
      name: document.querySelector(
        'input[autocomplete="off"]:not([type]):not([inputmode])',
      ),
      phone: document.querySelector('input[type="tel"]'),
      email: document.querySelector('input[type="email"]:enabled'),
      price: price.parentElement,
      notes: document.querySelector("textarea"),
    };
    return Object.entries(fields).map(([field, el]) => {
      const style = getComputedStyle(el);
      const ratios = ["Top", "Right", "Bottom", "Left"].flatMap((side) => {
        const color = rgba(style[`border${side}Color`]);
        const solid =
          style[`border${side}Style`] === "solid" &&
          parseFloat(style[`border${side}Width`]) >= 1 &&
          (color[3] ?? 1) === 1;
        if (!solid) return [1, 1];
        return [
          ratio(color, painted(el)),
          ratio(color, painted(el.parentElement)),
        ];
      });
      const inside = ratio(rgba(style.borderTopColor), painted(el));
      const outside = ratio(
        rgba(style.borderTopColor),
        painted(el.parentElement),
      );
      return {
        field,
        border: style.borderTopColor,
        inside,
        outside,
        lowest: Math.min(...ratios),
      };
    });
  });
}

try {
  for (const locale of ["ar", "en"]) {
    for (const [width, height] of sizes) {
      const label = `${locale} ${width}x${height}`;
      const context = await browser.newContext({
        viewport: { width, height },
      });
      const page = await context.newPage();
      const errors = [];
      const external = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      page.on("request", (request) => {
        if (!/^(file|data):/.test(request.url())) external.push(request.url());
      });
      await page.goto(pathToFileURL(pages[locale]).href);
      await page.evaluate(() => document.fonts.ready);

      assert.equal(
        await page.locator("html").getAttribute("dir"),
        locale === "ar" ? "rtl" : "ltr",
        `${label}: direction`,
      );
      const size = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      }));
      assert.ok(size.width <= width, `${label}: sideways scroll ${size.width}`);
      await page.screenshot({
        path: join(out, `${locale}-${width}x${height}.png`),
        fullPage: width !== 1440,
      });

      const fields = await boundaryContrast(page);
      console.log(
        `${label} boundary contrast (inside/outside): ` +
          fields
            .map(
              (f) =>
                `${f.field} ${f.inside.toFixed(2)}/${f.outside.toFixed(2)}`,
            )
            .join(", "),
      );
      assert.deepEqual(
        fields.filter((f) => f.lowest < 3).map((f) => f.field),
        [],
        `${label}: field boundary below 3:1`,
      );

      const enabled = await page
        .locator("button:enabled, a[href], form, [onclick]")
        .count();
      assert.equal(enabled, 0, `${label}: an action is available`);

      const axe = await new AxeBuilder({ page }).analyze();
      assert.deepEqual(
        axe.violations.map(
          (v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" ")}`,
        ),
        [],
        `${label}: axe`,
      );

      // Tab order: name, phone, email, rate group, price, method group, notes.
      const stops = [];
      for (let step = 0; step < 7; step += 1) {
        await page.keyboard.press("Tab");
        stops.push(
          await page.evaluate(() => {
            const el = document.activeElement;
            return {
              kind: el.getAttribute("type") ?? el.tagName.toLowerCase(),
              outline: getComputedStyle(el).outlineStyle,
              color: getComputedStyle(el).outlineColor,
              width: getComputedStyle(el).outlineWidth,
            };
          }),
        );
      }
      assert.deepEqual(
        stops.map((s) => s.kind),
        ["input", "tel", "email", "radio", "input", "radio", "textarea"],
        `${label}: tab order`,
      );
      for (const stop of stops) {
        assert.ok(
          stop.outline === "solid" &&
            stop.width === "3px" &&
            stop.color === "rgb(116, 67, 165)",
          `${label}: invisible focus on ${stop.kind}`,
        );
      }

      // Arrow keys move the choice; only the flat rate shows a price.
      const rates = page.getByRole("radiogroup").first().getByRole("radio");
      const price = page.locator('input[inputmode="decimal"]');
      await rates.first().focus();
      assert.ok(await price.isVisible(), `${label}: price shown`);
      await page.keyboard.press("ArrowDown");
      assert.ok(await rates.nth(1).isChecked(), `${label}: arrow selects`);
      assert.ok(await price.isHidden(), `${label}: price hidden`);
      const changed = await new AxeBuilder({ page }).analyze();
      assert.deepEqual(changed.violations, [], `${label}: axe after change`);
      await rates.nth(1).focus();
      await page.keyboard.press("ArrowUp");
      assert.ok(await price.isVisible(), `${label}: price returns`);
      const methods = page.getByRole("radiogroup").nth(1).getByRole("radio");
      await methods.first().focus();
      await page.keyboard.press("ArrowDown");
      assert.ok(await methods.nth(1).isChecked(), `${label}: method arrow`);
      await page.keyboard.press("ArrowUp");
      assert.ok(await methods.first().isChecked(), `${label}: method back`);
      await page.locator('input:not([type="radio"])').nth(1).press("Enter");
      assert.equal(page.url(), pathToFileURL(pages[locale]).href);

      if (width === 390) {
        const short = await page
          .locator(
            "button, input:not([type=radio]), textarea, label:has(input[type=radio])",
          )
          .evaluateAll((all) =>
            all
              .map((el) => [el, el.getBoundingClientRect().height])
              .filter(([el, h]) => el.getClientRects().length && h < 44)
              .map(([el, h]) => `${el.tagName} ${el.textContent} ${h}`),
          );
        assert.deepEqual(short, [], `${label}: small targets`);
      }
      assert.deepEqual(errors, [], `${label}: console`);
      assert.deepEqual(external, [], `${label}: external requests`);
      const off = await page.locator("button:disabled").count();
      const inputs = await page.locator("input:disabled").count();
      console.log(
        `pass ${label} (page ${size.width}x${size.height}, disabled buttons ${off}, inputs ${inputs})`,
      );
      await context.close();
    }
  }
} finally {
  await browser.close();
}
