// Opens both pages from disk in headless Chrome and checks the fixture's promises.
// Usage: node fixtures/v058-product-images/verify.mjs [private-capture-folder]
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "@playwright/test";

const here = fileURLToPath(new URL(".", import.meta.url));
const out = process.argv[2] ?? mkdtempSync(join(tmpdir(), "v058-"));
mkdirSync(out, { recursive: true });
const dropped = join(out, "dropped.txt");
writeFileSync(dropped, "synthetic");

const sizes = [
  [1440, 1106],
  [1366, 900],
  [390, 844],
];
// Widths around the layout breakpoints; checked for overflow only.
const extraWidths = [320, 600, 601, 800, 801, 940, 941];
const failures = [];
const browser = await chromium.launch({ channel: "chrome" });

for (const lang of ["ar", "en"]) {
  for (const [width, height] of sizes) {
    const name = `${lang}-${width}x${height}`;
    const fail = (why) => failures.push(`${name}: ${why}`);
    const context = await browser.newContext({
      viewport: { width, height },
    });
    const page = await context.newPage();
    const requests = [];
    page.on("request", (r) => requests.push(r.url()));
    page.on("requestfailed", (r) => fail(`request failed ${r.url()}`));
    page.on("console", (m) => fail(`console ${m.type()}: ${m.text()}`));
    page.on("pageerror", (e) => fail(`page error: ${e.message}`));
    const url = pathToFileURL(join(here, `${lang}.html`)).href;
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    const before = await page.content();
    // Registered after the fixture's own listener, so it sees whether the default was cancelled.
    await page.evaluate(() => {
      window.drags = [];
      for (const type of ["dragover", "drop"])
        window.addEventListener(type, (e) =>
          window.drags.push(`${type}:${e.defaultPrevented}`),
        );
    });

    const facts = await page.evaluate(() => {
      const rgb = (c) => c.match(/[\d.]+/g).map(Number);
      const lum = (c) => {
        const [r, g, b] = rgb(c).map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const background = (el) => {
        for (; el; el = el.parentElement) {
          const c = getComputedStyle(el).backgroundColor;
          if (rgb(c)[3] !== 0) return c;
        }
        return "rgb(255, 255, 255)";
      };
      const contrast = {};
      const walker = document.createTreeWalker(
        document.body,
        NodeFilter.SHOW_TEXT,
      );
      while (walker.nextNode()) {
        const el = walker.currentNode.parentElement;
        if (!walker.currentNode.textContent.trim()) continue;
        const fg = getComputedStyle(el).color;
        const bg = background(el);
        const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
        contrast[`${fg} on ${bg}`] = Number(
          ((hi + 0.05) / (lo + 0.05)).toFixed(2),
        );
      }
      const box = (el) => el.getBoundingClientRect();
      const buttons = [...document.querySelectorAll("button")];
      return {
        contrast,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        clipped: [
          ...document.querySelectorAll(
            "h1,h2,h3,p,li span:not(.watch),small,dt,dd,button",
          ),
        ]
          .filter(
            (el) => el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0,
          )
          .map((el) => el.textContent.trim()),
        buttons: buttons.length,
        enabled: buttons.filter((b) => !b.disabled).length,
        unexplained: buttons.filter((b) => !b.getAttribute("aria-describedby"))
          .length,
        smallest: Math.min(
          ...buttons.flatMap((b) => [box(b).width, box(b).height]),
        ),
        operational: document.querySelectorAll(
          "a,form,input,select,textarea,[href]:not(link)",
        ).length,
        tiles: [...document.querySelectorAll(".tile")].map(
          (t) => `${Math.round(box(t).width)}x${Math.round(box(t).height)}`,
        ),
        columns: [...document.querySelector(".columns").children].map((c) =>
          Math.round(box(c).width),
        ),
        fonts: [...document.fonts]
          .filter((f) => f.status === "loaded")
          .map((f) => f.family),
        storage:
          localStorage.length + sessionStorage.length + document.cookie.length,
      };
    });
    if (facts.overflow > 0) fail(`overflow ${facts.overflow}px`);
    if (facts.clipped.length) fail(`clipped: ${facts.clipped.join(" | ")}`);
    if (facts.buttons !== 11 || facts.enabled || facts.unexplained)
      fail("buttons not inert");
    if (width <= 600 && facts.smallest < 44) fail(`target ${facts.smallest}px`);
    if (facts.operational) fail("operational elements present");
    if (!facts.fonts.length) fail("bundled fonts did not load");
    if (facts.storage) fail("browser storage written");
    for (const [pair, ratio] of Object.entries(facts.contrast))
      if (ratio < 4.5) fail(`contrast ${ratio} for ${pair}`);

    // Keyboard: nothing on the page may take focus or act.
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press(i % 2 ? "Shift+Tab" : "Tab");
      const tag = await page.evaluate(() => document.activeElement.tagName);
      if (tag !== "BODY") fail(`focus reached ${tag}`);
    }
    await page.keyboard.press("Enter");
    await page.keyboard.press("Space");
    let chooser = false;
    page.on("filechooser", () => (chooser = true));
    for (const button of await page.locator("button").all()) {
      await button.scrollIntoViewIfNeeded();
      const b = await button.boundingBox();
      await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
      if (
        await button.evaluate(
          (el) => (el.focus(), document.activeElement === el),
        )
      )
        fail("button took focus");
    }

    // A real file drag over the dropzone and over the page margin.
    const cdp = await context.newCDPSession(page);
    await page.locator(".dropzone").scrollIntoViewIfNeeded();
    const zone = await page.locator(".dropzone button").boundingBox();
    for (const [x, y] of [
      [zone.x + 5, zone.y + 5],
      [2, 2],
    ])
      for (const type of ["dragEnter", "dragOver", "drop"])
        await cdp.send("Input.dispatchDragEvent", {
          type,
          x,
          y,
          data: { items: [], files: [dropped], dragOperationsMask: 1 },
        });
    await page.waitForTimeout(300);
    if (chooser) fail("file chooser opened");
    const drags = await page.evaluate(() => window.drags);
    const drops = drags.filter((d) => d === "drop:true").length;
    if (drops !== 2 || drags.some((d) => d.endsWith(":false")))
      fail(`drag events not cancelled: ${drags.join() || "none seen"}`);
    if (page.url() !== url) fail(`navigated to ${page.url()}`);
    if ((await page.content()) !== before)
      fail("page changed after interaction");

    const other = requests.filter(
      (u) => !/^file:.*\.(html|css|js|woff2)$/.test(u),
    );
    if (other.length) fail(`unexpected requests ${other.join(" ")}`);

    await page.mouse.move(0, 0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: join(out, `${name}.png`), fullPage: true });

    // axe runs last, in its own context that may inject scripts.
    const axeContext = await browser.newContext({
      viewport: { width, height },
      bypassCSP: true,
    });
    const axePage = await axeContext.newPage();
    await axePage.goto(url);
    const axe = await new AxeBuilder({ page: axePage })
      .setLegacyMode(true)
      .analyze();
    for (const v of axe.violations) fail(`axe ${v.id}: ${v.nodes.length}`);

    if (axe.incomplete.length)
      console.log(
        name,
        "axe incomplete:",
        axe.incomplete
          .map((r) => `${r.id} ${r.nodes.map((n) => n.target).join(" ")}`)
          .join("; "),
      );

    console.log(
      name,
      JSON.stringify({
        axe: `${axe.violations.length} violations, ${axe.passes.length} passes, ${axe.incomplete.length} incomplete`,
        requests: [...new Set(requests.map((u) => u.split(".").pop()))],
        overflow: facts.overflow,
        smallestTarget: facts.smallest,
        drags: drags.length,
        columns: facts.columns,
        tiles: facts.tiles[0],
        minContrast: Math.min(...Object.values(facts.contrast)),
        contrast: facts.contrast,
      }),
    );
    await axeContext.close();
    await context.close();
  }

  for (const width of extraWidths) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.goto(pathToFileURL(join(here, `${lang}.html`)).href);
    const over = await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    );
    if (over > 0) failures.push(`${lang} width ${width}: overflow ${over}px`);
    await page.close();
  }
}

await browser.close();
console.log(failures.length ? `FAIL\n${failures.join("\n")}` : "PASS");
console.log(`captures (keep private): ${out}`);
process.exitCode = failures.length ? 1 : 0;
