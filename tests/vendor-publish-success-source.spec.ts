import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator } from "@playwright/test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PublishSuccess } from "../components/vendor-publish-success-source/publish-success";

const viewports = [
  { width: 1440, height: 900, touch: false },
  { width: 1366, height: 900, touch: false },
  { width: 390, height: 844, touch: true },
];

const locales = {
  ar: {
    direction: "rtl",
    heading: "تم نشر المنتج بنجاح 🎉",
    buttons: ["إغلاق", "عرض المنتج", "إضافة منتج آخر"],
    notice: "معاينة محلية. الإجراءات غير متاحة.",
    product: "مصباح مكتب الأرز",
    font: "Alexandria Variable",
  },
  en: {
    direction: "ltr",
    heading: "Product published successfully 🎉",
    buttons: ["Close", "View product", "Add another product"],
    notice: "Offline preview. Actions are unavailable.",
    product: "Cedar Desk Lamp",
    font: "Inter Variable",
  },
} as const;

async function fixture(locale: keyof typeof locales) {
  const { direction, product } = locales[locale];
  const [css, alexandria, inter] = await Promise.all([
    readFile(
      "components/vendor-publish-success-source/publish-success.css",
      "utf8",
    ),
    readFile(
      "node_modules/@fontsource-variable/alexandria/files/alexandria-arabic-wght-normal.woff2",
      "base64",
    ),
    readFile(
      "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
      "base64",
    ),
  ]);
  const markup = renderToStaticMarkup(
    React.createElement(PublishSuccess, { locale }),
  );
  return `<!doctype html>
<html lang="${locale}" dir="${direction}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:">
<title>${product} · V060</title>
<style>
@font-face {
  font-family: "Alexandria Variable";
  font-weight: 100 900;
  src: url(data:font/woff2;base64,${alexandria}) format("woff2");
  unicode-range: U+0600-06FF, U+0750-077F, U+08A0-08FF;
}
@font-face {
  font-family: "Inter Variable";
  font-weight: 100 900;
  src: url(data:font/woff2;base64,${inter}) format("woff2");
}
${css}
</style>
<body>${markup}</body>
</html>`;
}

// WCAG contrast of an element's text against its nearest opaque background.
// axe skips disabled buttons, so every visible text pair is measured here.
function contrast(target: Locator) {
  return target.evaluate((element) => {
    const channels = (color: string) =>
      color.match(/[\d.]+/g)!.map((value) => Number(value));
    const luminance = (color: number[]) =>
      color
        .slice(0, 3)
        .map((value) => value / 255)
        .map((value) =>
          value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
        )
        .reduce(
          (sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index]!,
          0,
        );
    let node: Element = element;
    while (channels(getComputedStyle(node).backgroundColor)[3] === 0) {
      node = node.parentElement!;
    }
    const [low, high] = [
      luminance(channels(getComputedStyle(element).color)),
      luminance(channels(getComputedStyle(node).backgroundColor)),
    ].sort((a, b) => a - b);
    return (high! + 0.05) / (low! + 0.05);
  });
}

async function box(target: Locator) {
  const bounds = await target.boundingBox();
  expect(bounds).not.toBeNull();
  return bounds!;
}

for (const { width, height, touch } of viewports) {
  test.describe(`${width}x${height}`, () => {
    test.use({
      viewport: { width, height },
      isMobile: touch,
      hasTouch: touch,
    });

    for (const locale of ["ar", "en"] as const) {
      test(`V060 Publish success in ${locale}`, async ({
        page,
        context,
      }, testInfo) => {
        const expected = locales[locale];
        const name = `publish-success-${locale}-${width}x${height}`;
        await mkdir(testInfo.outputDir, { recursive: true });
        const htmlPath = testInfo.outputPath(`${name}.html`);
        await writeFile(htmlPath, await fixture(locale));

        const network: string[] = [];
        const errors: string[] = [];
        context.on("request", (request) => {
          if (!/^(file|data):/.test(request.url())) network.push(request.url());
        });
        await context.route(/^(https?|wss?):/, (route) => route.abort());
        page.on("pageerror", (error) => errors.push(error.message));
        page.on("console", (message) => {
          if (["error", "warning"].includes(message.type())) {
            errors.push(message.text());
          }
        });
        const fixtureUrl = pathToFileURL(htmlPath).href;
        await page.goto(fixtureUrl);
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        expect(
          await page.evaluate(() =>
            [...document.fonts]
              .filter((font) => font.status === "loaded")
              .map((font) => font.family.replaceAll('"', "")),
          ),
        ).toContain(expected.font);

        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await expect(page.locator("html")).toHaveAttribute(
          "dir",
          expected.direction,
        );
        const main = page.getByRole("main", { name: expected.heading });
        const heading = page.getByRole("heading", {
          level: 1,
          name: expected.heading,
        });
        await expect(main).toBeVisible();
        await expect(heading).toBeVisible();
        await expect(
          page.locator("a, form, script, input, img, iframe"),
        ).toHaveCount(0);
        await expect(page.getByRole("button")).toHaveCount(3);
        const before = await main.innerHTML();

        for (const label of expected.buttons) {
          const button = page.getByRole("button", { name: label });
          await expect(button).toBeDisabled();
          await expect(button).toHaveAccessibleDescription(expected.notice);
          const bounds = await box(button);
          if (touch) {
            expect(bounds.height).toBeGreaterThanOrEqual(44);
            expect(bounds.width).toBeGreaterThanOrEqual(44);
          }
          const x = bounds.x + bounds.width / 2;
          const y = bounds.y + bounds.height / 2;
          await page.mouse.click(x, y);
          if (touch) await page.touchscreen.tap(x, y);
          expect(await contrast(button)).toBeGreaterThanOrEqual(4.5);
        }
        for (const text of [
          heading,
          page.locator(".publish-success-description"),
          page.getByText(expected.notice),
        ]) {
          await expect(text).toBeVisible();
          expect(await contrast(text)).toBeGreaterThanOrEqual(4.5);
        }

        // Every control is unavailable, so nothing may take focus or react.
        for (const key of ["Tab", "Shift+Tab", "Enter", "Space", "Escape"]) {
          await page.keyboard.press(key);
          expect(
            await page.evaluate(() => document.activeElement?.tagName),
          ).toBe("BODY");
        }
        await expect(page).toHaveURL(fixtureUrl);
        expect(await main.innerHTML()).toBe(before);
        expect(context.pages()).toHaveLength(1);

        expect(
          await page.evaluate(() => ({
            overflow: document.documentElement.scrollWidth > innerWidth,
            verticalOverflow:
              document.documentElement.scrollHeight > innerHeight,
            clipped: [...document.querySelectorAll("main *")].some((node) => {
              const rect = node.getBoundingClientRect();
              const panel = document
                .querySelector("main")!
                .getBoundingClientRect();
              return rect.left < panel.left || rect.right > panel.right;
            }),
            storage: localStorage.length + sessionStorage.length,
          })),
        ).toEqual({
          overflow: false,
          verticalOverflow: false,
          clipped: false,
          storage: 0,
        });
        const panel = await box(main);
        expect(panel.width).toBe(touch ? 358 : 424);

        // The close control sits at the reading start of each direction.
        const close = await box(
          page.getByRole("button", { name: expected.buttons[0] }),
        );
        const inset = touch ? 16 : 24;
        expect(close.x).toBe(
          locale === "ar"
            ? panel.x + panel.width - inset - close.width
            : panel.x + inset,
        );

        // Approved Arabic frame geometry at its own size.
        if (locale === "ar" && width === 1440) {
          expect(panel).toEqual({ x: 508, y: 170, width: 424, height: 560 });
          expect(close).toEqual({ x: 876, y: 210, width: 32, height: 32 });
          expect(await box(page.locator(".publish-success-art"))).toEqual({
            x: 630,
            y: 274,
            width: 180,
            height: 180,
          });
          expect(await box(heading)).toMatchObject({ y: 478, height: 32 });
          expect(
            await box(page.locator(".publish-success-description")),
          ).toMatchObject({ y: 522, width: 230, height: 40 });
          for (const [index, y] of [
            [1, 594],
            [2, 658],
          ] as const) {
            expect(
              await box(
                page.getByRole("button", { name: expected.buttons[index] }),
              ),
            ).toEqual({ x: 532, y, width: 376, height: 48 });
          }
        }

        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual(
          [],
        );
        expect(errors).toEqual([]);
        expect(network).toEqual([]);
        await page.screenshot({
          path: testInfo.outputPath(`${name}.png`),
        });
      });
    }
  });
}
