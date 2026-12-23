// Usage: node fixtures/v045-vendor-appearance/check.mjs <folder outside Git>
//   [origin]. Needs the fixture running, on port 3145 unless an origin is given.
import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "@playwright/test";

const out = process.argv[2];
assert.ok(out, "Pass a capture folder outside Git");
const origin = process.argv[3] ?? "http://127.0.0.1:3145";
// launch() uses a fresh temporary profile that is removed on close.
const browser = await chromium.launch({ channel: "chrome" });
// The seven presets and the custom sample, in page order.
const swatchColors = [
  [31, 31, 32],
  [13, 146, 81],
  [12, 138, 177],
  [48, 144, 251],
  [23, 92, 241],
  [70, 76, 232],
  [118, 57, 239],
  [31, 209, 149],
];
const sizes = [
  [1440, 900, 2],
  [1366, 900, 1],
  [390, 844, 1],
];

try {
  for (const lang of ["ar", "en"]) {
    for (const [width, height, scale] of sizes) {
      const where = `${lang} ${width}x${height}`;
      const context = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: scale,
        hasTouch: width < 500,
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      const errors = [];
      const outside = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      page.on("request", (r) => {
        const url = r.url();
        if (r.method() !== "GET") outside.push(`${r.method()} ${url}`);
        else if (!url.startsWith(origin) && !url.startsWith("data:"))
          outside.push(url);
      });
      const load = async () => {
        await page.goto(`${origin}/${lang}`, { waitUntil: "networkidle" });
        await page.locator(".menuToggle:not([disabled])").waitFor({
          state: "attached",
        });
        await page.evaluate(() => document.fonts.ready);
      };
      const overflow = async (state) => {
        const wide = await page.evaluate(() => ({
          page: document.documentElement.scrollWidth,
          clipped: [...document.querySelectorAll("main *, nav *, header *")]
            .filter((el) => el.offsetParent && !el.closest("svg"))
            .filter((el) => {
              const r = el.getBoundingClientRect();
              const card = el.closest(".card")?.getBoundingClientRect();
              const left = card ? card.left : 0;
              const right = card ? card.right : innerWidth;
              return r.left < left - 0.5 || r.right > right + 0.5;
            })
            .map((el) => el.className || el.tagName),
        }));
        assert.ok(wide.page <= width, `${where} ${state}: ${wide.page} wide`);
        assert.deepEqual(wide.clipped, [], `${where} ${state}: clipped`);
      };

      await load();
      const html = page.locator("html");
      assert.equal(await html.getAttribute("lang"), lang);
      assert.equal(
        await html.getAttribute("dir"),
        lang === "ar" ? "rtl" : "ltr",
      );
      assert.ok(
        await page.evaluate(() =>
          [...document.fonts].some(
            (f) => f.family.includes("Alexandria") && f.status === "loaded",
          ),
        ),
        `${where}: project font did not load`,
      );
      assert.equal(
        await page.evaluate(() => document.images.length),
        0,
        `${where}: image asset used`,
      );
      await overflow("first view");
      assert.ok(
        await page
          .locator(".hex input")
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
        `${where}: hex value clipped`,
      );
      if (width < 500)
        assert.equal(
          await page
            .locator(".swatches label")
            .evaluateAll(
              (l) => new Set(l.map((e) => e.getBoundingClientRect().top)).size,
            ),
          1,
          `${where}: swatches wrap`,
        );
      await page.screenshot({ path: `${out}/${lang}-${width}x${height}.png` });
      await page.screenshot({
        path: `${out}/${lang}-${width}-full.png`,
        fullPage: true,
      });
      if (lang === "ar" && width === 1440) {
        await page.screenshot({
          path: `${out}/ar-1440x900-css.png`,
          scale: "css",
        });
        const boxes = await page.locator(".card").evaluateAll((cards) =>
          cards.map((c) => {
            const r = c.getBoundingClientRect();
            return [r.x, r.y, r.width, r.height].map(Math.round);
          }),
        );
        console.log("cards", JSON.stringify(boxes));
      }

      // Roles, names and states. Nothing here can be changed.
      for (const name of lang === "ar"
        ? ["اللون الأساسي", "حجم الخط"]
        : ["Primary color", "Font size"])
        assert.equal(await page.getByRole("group", { name }).count(), 1, name);
      assert.equal(await page.getByRole("radio").count(), 11);
      assert.equal(await page.getByRole("radio", { checked: true }).count(), 2);
      assert.equal(await page.locator("[aria-current=page]").count(), 1);
      const controls = page.locator(
        "header input, header button, main input, main select",
      );
      assert.equal(await controls.count(), 17);
      for (const control of await controls.all())
        assert.ok(await control.isDisabled(), `${where}: enabled control`);
      assert.equal(await page.locator("form, main a, nav a").count(), 0);
      // Every unavailable action says so and points at the visible reason.
      const links = page.locator("nav [role=link]");
      assert.equal(await links.count(), 7);
      for (const link of await links.all()) {
        assert.equal(await link.getAttribute("aria-disabled"), "true");
        assert.equal(await link.getAttribute("tabindex"), null);
      }
      assert.equal(
        await page.locator("[aria-describedby=review-note]").count(),
        14,
        `${where}: unexplained action`,
      );
      assert.ok(await page.locator("#review-note").isVisible());
      assert.deepEqual(
        await page
          .locator("a")
          .evaluateAll((links) => links.map((a) => a.getAttribute("href"))),
        ["#content", lang === "ar" ? "/en" : "/ar"],
      );

      // The chosen swatch carries a shape cue, not only a coloured ring.
      const cue = () =>
        page.evaluate(() => {
          const lum = (rgb) => {
            const [r, g, b] = rgb.map((v) =>
              (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
            );
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
          };
          return [
            ...document.querySelectorAll(".colors input[type=radio]"),
          ].map((input) => {
            const mark = input.nextElementSibling.querySelector(".chosen");
            const style = getComputedStyle(mark);
            const box = mark.getBoundingClientRect();
            const swatch = mark.parentElement.getBoundingClientRect();
            let opacity = 1;
            for (let el = mark; el; el = el.parentElement)
              opacity *= +getComputedStyle(el).opacity;
            // Dimming blends the check towards the white card behind it.
            const [ink, disc] = [style.color, style.backgroundColor].map((c) =>
              lum(
                c
                  .match(/[\d.]+/g)
                  .slice(0, 3)
                  .map((v) => v * opacity + 255 * (1 - opacity)),
              ),
            );
            return {
              checked: input.checked,
              shown: style.display !== "none" && box.width > 0,
              hidden: mark.getAttribute("aria-hidden"),
              size: box.width,
              inside: box.left >= swatch.left && box.right <= swatch.right,
              ratio:
                (Math.max(ink, disc) + 0.05) / (Math.min(ink, disc) + 0.05),
            };
          });
        });
      const assertCue = async (index, state) => {
        const marks = await cue();
        assert.equal(marks.length, 8);
        marks.forEach((mark, i) => {
          assert.equal(mark.checked, i === index, `${where} ${state}: ${i}`);
          assert.equal(mark.shown, i === index, `${where} ${state}: cue ${i}`);
          assert.equal(mark.hidden, "true");
        });
        const { size, inside, ratio } = marks[index];
        assert.ok(size >= 16 && inside, `${where} ${state}: cue size ${size}`);
        assert.ok(ratio >= 4.5, `${where} ${state}: cue contrast ${ratio}`);
        return ratio;
      };
      console.log(where, "cue", (await assertCue(7, "design")).toFixed(2));
      // The controls are disabled, so move the state directly to prove that
      // the cue follows it on every swatch, then reload the design state.
      for (let i = 0; i < 8; i++) {
        await page
          .locator(".colors input[type=radio]")
          .nth(i)
          .evaluate((el) => (el.checked = true));
        await assertCue(i, "moved");
      }
      // Forced colours must keep the eight samples, which are the content here.
      const samples = page.locator(".colors input[type=radio] + span");
      const assertSamples = async (state) => {
        const system = await page.evaluate(() => {
          const probe = document.body.appendChild(document.createElement("i"));
          probe.style.cssText =
            "forced-color-adjust:none;color:CanvasText;background:Canvas";
          const { color, backgroundColor } = getComputedStyle(probe);
          probe.remove();
          return { text: color, canvas: backgroundColor };
        });
        const canvas = system.canvas.match(/\d+/g).slice(0, 3).map(Number);
        const fills = [];
        for (const [i, sample] of (await samples.all()).entries()) {
          // Read the painted pixel: computed styles do not show what is drawn.
          const png = (await sample.screenshot()).toString("base64");
          const pixel = await page.evaluate(async (data) => {
            const image = new Image();
            image.src = `data:image/png;base64,${data}`;
            await image.decode();
            const draw = document.createElement("canvas").getContext("2d");
            draw.drawImage(image, 0, 0);
            // Near the top edge: inside the border and clear of the check.
            return [
              ...draw.getImageData(
                Math.floor(image.width / 2),
                Math.floor(image.height * 0.12),
                1,
                1,
              ).data,
            ].slice(0, 3);
          }, png);
          const authored = [...swatchColors[i]];
          authored.forEach((value, c) => {
            // The unavailable dimming blends each sample with the canvas.
            const expected = value * 0.85 + canvas[c] * 0.15;
            assert.ok(
              Math.abs(pixel[c] - expected) <= 4,
              `${where} ${state}: sample ${i} painted ${pixel}`,
            );
          });
          fills.push(pixel.join());
          const style = await sample.evaluate((el) => {
            const s = getComputedStyle(el);
            return [s.borderTopStyle, s.borderTopWidth, s.borderTopColor];
          });
          assert.deepEqual(
            style,
            ["solid", "1px", system.text],
            `${where} ${state}: sample ${i} boundary`,
          );
        }
        assert.equal(new Set(fills).size, 8, `${where} ${state}: fills`);
        assert.ok(
          (
            await samples
              .nth(7)
              .evaluate((el) => getComputedStyle(el).boxShadow)
          ).includes(system.text),
          `${where} ${state}: checked ring`,
        );
        // Everything else keeps following the system colours.
        assert.deepEqual(
          await page.evaluate(() =>
            [".hex", ".select select", ".sizes span", ".account button"].map(
              (q) =>
                getComputedStyle(document.querySelector(q)).forcedColorAdjust,
            ),
          ),
          ["auto", "auto", "auto", "auto"],
        );
      };
      for (const [name, media] of [
        ["forced-light", { forcedColors: "active", colorScheme: "light" }],
        ["forced-dark", { forcedColors: "active", colorScheme: "dark" }],
        ["more-contrast", { contrast: "more" }],
      ]) {
        await load();
        await page.emulateMedia(media);
        await assertCue(7, name);
        if (media.forcedColors) await assertSamples(name);
        await page
          .locator(".colorCard")
          .screenshot({ path: `${out}/${lang}-${width}-${name}.png` });
        await page.emulateMedia({
          forcedColors: "none",
          colorScheme: "light",
          contrast: null,
        });
      }
      await load();

      // Forced clicks on unavailable actions change and send nothing.
      const state = () =>
        page.evaluate(() => ({
          url: location.href,
          markup: document.querySelector("main").innerHTML,
          values: [...document.querySelectorAll("input, select")].map(
            (el) => `${el.checked}:${el.value}`,
          ),
          storage: localStorage.length + sessionStorage.length,
          cookie: document.cookie,
          root: document.documentElement.getAttribute("style"),
          font: getComputedStyle(document.body).font,
        }));
      const before = await state();
      for (const selector of [
        ".swatches label >> nth=0",
        ".swatches label >> nth=6",
        ".sizes label >> nth=0",
        ".sizes label >> nth=2",
        ".select select",
        ".hex input",
        ".account button >> nth=0",
        ".account button >> nth=2",
        ".search input",
      ])
        await page.locator(selector).click({ force: true });
      if (width >= 900)
        for (const selector of [".item.back", ".item.logout", ".item >> nth=1"])
          await page.locator(selector).click({ force: true });
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Space");
      assert.deepEqual(await state(), before, `${where}: an action had effect`);
      assert.equal(context.pages().length, 1);

      assert.equal(
        await page.evaluate(() => document.getAnimations().length),
        0,
        `${where}: motion`,
      );
      assert.deepEqual(
        await page.evaluate(
          () =>
            [...document.querySelectorAll("*")].filter((el) => {
              const s = getComputedStyle(el);
              return (
                s.transitionDuration !== "0s" || s.animationName !== "none"
              );
            }).length,
        ),
        0,
        `${where}: transitions`,
      );

      const menu = page.locator(".menuToggle");
      if (width < 900) {
        assert.equal(await menu.getAttribute("aria-expanded"), "false");
        await menu.press("Enter");
        assert.equal(await menu.getAttribute("aria-expanded"), "true");
        await overflow("phone menu");
        await page.screenshot({
          path: `${out}/${lang}-${width}-menu.png`,
          fullPage: true,
        });
        await menu.press("Enter");
        assert.ok(await page.locator("#side-menu").isHidden());
      }

      // Tab order from the top of the page, with a visible ring on every stop.
      await load();
      const stops = [];
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press("Tab");
        const stop = await page.evaluate(() => {
          const el = document.activeElement;
          if (el === document.body) return null;
          const s = getComputedStyle(el);
          return [el.className, s.outlineStyle, s.outlineWidth];
        });
        if (!stop) break;
        assert.equal(stop[1], "solid", `${where}: no ring on ${stop[0]}`);
        assert.equal(stop[2], "3px", `${where}: thin ring on ${stop[0]}`);
        stops.push(stop[0]);
        if (i === 0)
          await page.screenshot({ path: `${out}/${lang}-${width}-focus.png` });
      }
      assert.deepEqual(
        stops,
        ["skip", "language", ...(width < 900 ? ["menuToggle"] : [])],
        `${where}: tab order`,
      );
      // Replay the skip link by keyboard from a fresh load.
      await load();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      assert.deepEqual(
        await page.evaluate(() => [
          document.activeElement.id,
          getComputedStyle(document.activeElement).outlineStyle,
        ]),
        ["content", "solid"],
        `${where}: skip target`,
      );

      if (width < 500) {
        await menu.press("Enter");
        // Radios and checkboxes are hit through their labels.
        const small = await page.evaluate(() =>
          [
            ...document.querySelectorAll(
              "button, a:not(.skip), input:not([type=radio]), select, label",
            ),
          ]
            .filter((el) => el.offsetParent)
            // The hex field's hit area is its bordered box.
            .map((el) => el.closest(".hex") ?? el)
            .map((el) => [
              el.className || el.tagName,
              el.getBoundingClientRect(),
            ])
            .filter(([, r]) => r.height < 44 || r.width < 44)
            .map(([name, r]) => `${name} ${r.width}x${r.height}`),
        );
        assert.deepEqual(small, [], `${where}: targets under 44px`);
      }

      const axe = await new AxeBuilder({ page }).analyze();
      console.log(
        where,
        "height",
        await page.evaluate(() => document.documentElement.scrollHeight),
        "axe",
        axe.violations.map((v) => `${v.id}(${v.nodes.length})`).join(",") ||
          "0",
      );
      assert.equal(axe.violations.length, 0, `${where}: axe violations`);

      // Long values must wrap rather than push the page or a card sideways.
      await page.evaluate(() => {
        for (const el of document.querySelectorAll(
          "h1, h2, .subtitle, .label p, .sizes span, .item span, #review-note",
        ))
          el.textContent = "Syntheticunbrokenlongreviewlabel".repeat(2);
      });
      await overflow("long values");
      await page.screenshot({
        path: `${out}/${lang}-${width}-long.png`,
        fullPage: true,
      });

      assert.deepEqual(errors, [], `${where}: console errors`);
      assert.deepEqual(outside, [], `${where}: writes or outside requests`);
      await context.close();
    }
  }
  const unknown = await fetch(`${origin}/fr`);
  assert.equal(unknown.status, 404, "unknown language");
  console.log("PASS");
} finally {
  await browser.close();
}
