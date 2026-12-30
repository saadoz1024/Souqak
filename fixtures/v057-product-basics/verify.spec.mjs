// Development check only; the fixture itself needs no dependencies.
import path from "node:path";
import { pathToFileURL } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const fixtureDir = path.resolve(process.env.FIXTURE_DIR ?? ".");
const fixtureUrl = pathToFileURL(path.join(fixtureDir, "index.html")).href;
const sizes = [
  [1440, 1176],
  [1366, 900],
  [390, 844],
];

test.use({ channel: "chrome", offline: true });

for (const locale of ["ar", "en"]) {
  for (const [width, height] of sizes) {
    test(`${locale} ${width}x${height}`, async ({ page, browser }, info) => {
      const problems = [];
      const requests = [];
      page.on("pageerror", (error) => problems.push(error.message));
      page.on("console", (message) => {
        if (["error", "warning"].includes(message.type()))
          problems.push(message.text());
      });
      page.on("request", (request) =>
        requests.push(`${request.method()} ${request.url()}`),
      );
      page.on("download", () => problems.push("download"));

      const url = `${fixtureUrl}?lang=${locale}`;
      const ar = locale === "ar";
      await page.setViewportSize({ width, height });
      await page.goto(url);

      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.locator("html")).toHaveAttribute(
        "dir",
        ar ? "rtl" : "ltr",
      );
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        ar ? "إضافة منتج جديد" : "Add a new product",
      );
      await expect(page.locator('[aria-current="step"]')).toContainText(
        ar ? "المعلومات الأساسية" : "Basic information",
      );
      for (const node of await page.locator("[data-t]").all())
        await expect(node).not.toBeEmpty();
      await expect(page.locator("a, form, input[type=file]")).toHaveCount(0);

      const editor = await page.locator(".editor").boundingBox();
      const preview = await page.getByRole("complementary").boundingBox();
      if (width > 800) {
        expect(preview.y).toBe(editor.y);
        expect(ar ? preview.x < editor.x : preview.x > editor.x).toBe(true);
      } else {
        expect(preview.y).toBeGreaterThan(editor.y + editor.height);
      }

      const fields = page.locator("input, textarea, select");
      await expect(fields).toHaveCount(5);
      for (let index = 0; index < 5; index += 1) {
        await page.keyboard.press("Tab");
        await expect(fields.nth(index)).toBeFocused();
        await expect(fields.nth(index)).toHaveCSS("outline-style", "solid");
        await expect(fields.nth(index)).toHaveCSS("outline-width", "2px");
      }
      // Disabled actions are skipped, so nothing else takes focus.
      await page.keyboard.press("Tab");
      expect(
        await page.evaluate(() => document.activeElement === document.body),
      ).toBe(true);

      const name = fields.nth(0);
      const title = fields.nth(1);
      await name.fill(ar ? "ساعة تجريبية" : "Demo watch");
      await name.press("Enter");
      await title.fill(ar ? "وصف لساعة تجريبية" : "A sample watch");
      await fields.nth(2).selectOption("example");
      await fields.nth(3).selectOption("watches");
      await fields.nth(4).selectOption("brown");
      await expect(name).toHaveValue(ar ? "ساعة تجريبية" : "Demo watch");
      await expect(title).toHaveValue(
        ar ? "وصف لساعة تجريبية" : "A sample watch",
      );
      await expect(fields.nth(2)).toHaveValue("example");
      await expect(fields.nth(3)).toHaveValue("watches");
      await expect(fields.nth(4)).toHaveValue("brown");

      const buttons = page.getByRole("button");
      await expect(buttons).toHaveCount(4);
      for (const button of await buttons.all()) {
        await expect(button).toBeDisabled();
        await button.click({ force: true });
      }
      for (const step of await page.locator(".steps li").all())
        await step.click();
      expect(page.url()).toBe(url);
      await expect(name).not.toBeEmpty();

      for (const control of await page
        .locator("input, textarea, select, button")
        .all()) {
        const box = await control.boundingBox();
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.width).toBeGreaterThanOrEqual(44);
      }
      const layout = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        outside: [...document.querySelectorAll("main *")].filter((node) => {
          const box = node.getBoundingClientRect();
          return box.left < -0.5 || box.right > innerWidth + 0.5;
        }).length,
        clipped: [
          ...document.querySelectorAll("h1,h2,h3,p,li span,dt,dd,button"),
        ]
          .filter((node) => node.scrollWidth > node.clientWidth + 1)
          .map((node) => `${node.tagName} ${node.textContent.trim()}`),
      }));
      expect(layout.scrollWidth).toBe(width);
      expect(layout.outside).toBe(0);
      // List items are left out: their connector line overhangs on purpose.
      expect(layout.clipped).toEqual([]);

      const axe = await new AxeBuilder({ page })
        // Preload re-fetches the stylesheet, which the fixture's CSP blocks.
        .options({ preload: false })
        .analyze();
      expect(axe.violations).toEqual([]);

      await info.attach("filled", {
        body: await page.screenshot({ fullPage: true }),
        contentType: "image/png",
      });
      await page.reload();
      for (let index = 0; index < 5; index += 1)
        await expect(fields.nth(index)).toHaveValue("");
      await page.screenshot({
        path: info.outputPath(`${locale}-${width}x${height}.png`),
        fullPage: true,
      });
      expect(
        await page.evaluate(() => [localStorage.length, sessionStorage.length]),
      ).toEqual([0, 0]);
      expect(await page.context().cookies()).toEqual([]);
      expect(problems).toEqual([]);
      const local = pathToFileURL(fixtureDir).href;
      expect(
        requests.filter((entry) => !entry.startsWith(`GET ${local}/`)),
      ).toEqual([]);
      console.log(
        `${locale} ${width}x${height} Chrome ${browser.version()} ` +
          `height=${layout.scrollHeight} ` +
          `axe passes=${axe.passes.length} incomplete=` +
          JSON.stringify(axe.incomplete.map((r) => [r.id, r.nodes.length])),
      );
    });
  }
}
