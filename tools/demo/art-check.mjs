// Checks every mapped picture box in a real browser: the picture is in, the box kept its size and place, no page error.
//   node tools/demo/art-check.mjs <built with art> <built without art> [--frame=W001,W022] [--lang=ar,en] [--width=1440,390]
// Both folders hold a demo-app made by build.mjs. Without --frame it takes every frame that has its own map entry.
// --open prints the grey boxes that no map fills yet. --shots=<dir> saves a full-page picture of every run.
import http from "node:http";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const [withArt, without, ...flags] = process.argv.slice(2);
const flag = (name, fallback) => flags.find((item) => item.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;
const { chromium } = createRequire(join(resolve(process.env.PW_ROOT ?? "."), "x.js"))("playwright");
const maps = {};
for (const name of readdirSync(join(here, "art")).filter((item) => item.endsWith(".json"))) {
  for (const [frame, entries] of Object.entries(JSON.parse(readFileSync(join(here, "art", name), "utf8")).frames)) (maps[frame] ??= []).push(...entries);
}
for (const name of readdirSync(join(here, "art")).filter((item) => item.endsWith(".json"))) {
  for (const frame of Object.keys(JSON.parse(readFileSync(join(here, "art", name), "utf8")).like ?? {})) maps[frame] ??= [];
}
const only = flag("frame", "").split(",").filter(Boolean);
const frames = only.length ? only : Object.keys(maps).filter((frame) => /^[A-Z]\d+$/.test(frame)).sort();
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };
const serve = async (folder) => {
  const root = resolve(folder);
  const server = http.createServer((request, response) => {
    const file = resolve(root, `.${decodeURIComponent(request.url.split("?")[0])}`);
    if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) return response.writeHead(404).end();
    response.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
};
const sites = [await serve(withArt), await serve(without)];
const shots = flag("shots", "");
if (shots) mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const totals = { runs: 0, boxes: 0, filled: 0, moved: 0, errors: 0, empty: 0 };
const problems = [];

async function open(site, width, lang, frame) {
  const context = await browser.newContext({ viewport: { width, height: width < 700 ? 844 : 1024 }, hasTouch: width < 700 });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => message.type() === "error" && !message.location().url.endsWith("favicon.ico") && errors.push(`${message.text()} ${message.location().url}`));
  await page.goto(`${site.origin}/demo-app/en.html`);
  await page.waitForFunction(() => window.SouqakDemo?.ready);
  const address = await page.evaluate(([f, l]) => window.SouqakDemo.address(f, l), [frame, lang]);
  /* The start page only gives the address. Errors count from the frame under test. */
  errors.length = 0;
  await page.goto(site.origin + address);
  await page.waitForFunction(() => window.SouqakDemo?.ready);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(400);
  return { context, page, errors };
}

/* Every mapped box in the order art.js sees it, with its size, place and picture. */
const measure = (page) => page.evaluate(() => {
  const demo = window.SouqakDemo;
  const all = window.SOUQAK_ART.frames;
  const area = demo.frames[demo.frame].area;
  const seen = new Set();
  const boxes = [];
  for (const entry of [...(all[demo.frame] ?? []), ...(all[`*${area}`] ?? []), ...(all["*"] ?? [])]) {
    [...document.querySelectorAll(entry.on)].forEach((element, index) => {
      if (seen.has(element)) return;
      seen.add(element);
      const keys = [].concat(entry.art);
      const rect = element.getBoundingClientRect();
      if (!keys[index % keys.length] || !rect.width || !rect.height) return;
      boxes.push({
        on: entry.on,
        filled: element.dataset.artKey === keys[index % keys.length] && element.style.backgroundImage.startsWith("url("),
        rect: [rect.x, rect.y + scrollY, rect.width, rect.height].map(Math.round).join(","),
      });
    });
  }
  const grey = [...document.querySelectorAll("body *")].filter((element) => {
    if (element.dataset.art || element.closest("#souqak-demo-guide,[data-art]") || element.querySelector("[data-art]") || element.textContent.trim()) return false;
    const rect = element.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return false;
    const names = typeof element.className === "string" ? element.className : "";
    return /(^|[\s_-])(ph|art|avatar|pic|photo|shot|thumb|cover|logo|img|image)([\s_-]|$)/i.test(names);
  }).map((element) => `${element.parentElement.className || element.parentElement.tagName} > .${element.className.trim().split(/\s+/).join(".")}`);
  return { boxes, grey, height: document.documentElement.scrollHeight };
});

for (const width of flag("width", "1440,390").split(",").map(Number)) {
  for (const lang of flag("lang", "ar,en").split(",")) {
    for (const frame of frames) {
      const at = `${lang} ${width} ${frame}`;
      const first = await open(sites[0], width, lang, frame);
      const second = await open(sites[1], width, lang, frame);
      const full = await measure(first.page);
      const plain = await measure(second.page);
      totals.runs++;
      totals.boxes += full.boxes.length;
      totals.filled += full.boxes.filter((box) => box.filled).length;
      for (const box of full.boxes.filter((item) => !item.filled)) problems.push(`${at}: no picture in ${box.on} ${box.rect}`);
      const moved = full.boxes.length !== plain.boxes.length ? full.boxes.length || 1 : full.boxes.filter((box, i) => box.rect !== plain.boxes[i].rect).length;
      if (moved) problems.push(`${at}: ${moved} boxes changed size or place, ${full.boxes.find((box, i) => box.rect !== plain.boxes[i]?.rect)?.on}`);
      if (full.height !== plain.height) problems.push(`${at}: page height ${plain.height} became ${full.height}`);
      totals.moved += moved + (full.height !== plain.height ? 1 : 0);
      for (const error of first.errors) problems.push(`${at}: ${error}`);
      totals.errors += first.errors.length;
      if (!full.boxes.length) { totals.empty++; problems.push(`${at}: no mapped box on the page`); }
      if (flags.includes("--open") && full.grey.length) console.log(`${at} still grey: ${[...new Set(full.grey)].map((name) => `${name} x${full.grey.filter((item) => item === name).length}`).join("; ")}`);
      if (shots) {
        await first.page.addStyleTag({ content: "#souqak-demo-guide{display:none!important}" }).catch(() => {});
        await first.page.screenshot({ path: join(shots, `${frame}-${lang}-${width}.png`), fullPage: true });
      }
      await first.context.close();
      await second.context.close();
    }
  }
}
await browser.close();
for (const site of sites) site.server.close();
for (const line of problems) console.log(line);
console.log(`${totals.runs} runs: ${totals.filled}/${totals.boxes} boxes filled, ${totals.moved} moved, ${totals.errors} page errors, ${totals.empty} runs with no mapped box`);
if (totals.filled !== totals.boxes || totals.moved || totals.errors) process.exit(1);
