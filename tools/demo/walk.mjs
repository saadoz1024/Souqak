// Clicks every rule of the demo in a real browser and reports which frames can be reached by clicking.
//   node tools/demo/walk.mjs <folder that holds demo-app> [--area=Website,Vendor] [--lang=ar,en] [--width=1440,390] [--frame=W001,W002] [--inventory=file.json]
// PASS means: the control was visible, was clicked with the mouse, and the wanted frame opened without a page error.
// A note for the design's reviewers that shows on opening or after a click is a FAIL too (notes.mjs).
import http from "node:http";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { extname, join, resolve } from "node:path";
import { aboutDemo, forReviewers, shownTexts } from "./notes.mjs";

const [folder, ...flags] = process.argv.slice(2);
const flag = (name, fallback) => flags.find((item) => item.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;
const areas = flag("area", "").split(",").filter(Boolean);
const langs = flag("lang", "ar,en").split(",");
const widths = flag("width", "1440").split(",").map(Number);
const root = resolve(folder);
let chromium;
for (const place of [process.env.PW_ROOT, process.cwd()].filter(Boolean)) {
  for (const name of ["playwright-core", "playwright", "@playwright/test"]) {
    try { chromium ??= createRequire(join(resolve(place), "x.js"))(name).chromium; } catch { /* try the next */ }
  }
}
if (!chromium) throw Error("Set PW_ROOT to a folder whose node_modules has playwright");
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp" };
const server = http.createServer((request, response) => {
  const file = resolve(root, `.${decodeURIComponent(request.url.split("?")[0])}`);
  if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) return response.writeHead(404).end();
  response.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: "chrome", headless: true });
const started = Date.now();
const results = [];
const inventory = {};

const ready = (page) => page.waitForFunction(() => window.SouqakDemo?.ready, null, { timeout: 8000 });
const openFrame = async (page, frame, lang) => {
  // Every rule starts from a clean demo, without what the last click saved.
  await page.evaluate(() => { try { sessionStorage.clear(); } catch { /* nothing kept yet */ } });
  await page.goto(origin + all.urls[lang][frame]);
  await ready(page);
};

const noNotes = async (page, opening) => {
  const note = (await page.evaluate(shownTexts)).find((text) => forReviewers(text) || (opening && aboutDemo(text)));
  if (note) throw Error(`a note for reviewers shows: ${note.replace(/\s+/g, " ").trim().slice(0, 120)}`);
};

const first = await browser.newPage();
await first.goto(`${origin}/demo-app/start-en.html`);
await ready(first);
const all = await first.evaluate(() => {
  const demo = window.SouqakDemo;
  return {
    urls: Object.fromEntries(["ar", "en"].map((lang) => [lang, Object.fromEntries(Object.keys(demo.frames).map((frame) => [frame, demo.address(frame, lang)]))])),
    frames: Object.fromEntries(Object.entries(demo.frames).map(([frame, item]) => [frame, item.area])),
    rules: demo.rules.map((rule, index) => ({ index, from: [].concat(rule.from), not: [].concat(rule.not ?? []), to: typeof rule.to === "function" ? null : rule.to, back: !!rule.back, native: !!rule.native, name: rule.name ?? `${rule.on} ${rule.text ?? ""}` })),
  };
});
await first.close();
const names = Object.keys(all.frames).filter((frame) => !areas.length || areas.includes(all.frames[frame]));
const only = flag("frame", "").split(",").filter(Boolean);
const jobs = [];
for (const width of widths) for (const lang of langs) for (const frame of only.length ? only : names) jobs.push({ width, lang, frame });

async function one({ width, lang, frame }) {
  const phone = width < 700;
  const context = await browser.newContext({ viewport: { width, height: phone ? 844 : 1024 }, hasTouch: phone });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  const at = `${lang} ${width} ${frame}`;
  try {
    await openFrame(page, frame, lang);
    const shown = await page.evaluate(() => ({ frame: window.SouqakDemo.frame, lang: window.SouqakDemo.lang }));
    if (shown.frame !== frame || shown.lang !== lang) results.push({ at, ok: false, why: `opened as ${shown.frame} ${shown.lang}` });
    if (errors.length) results.push({ at, ok: false, why: `error on opening: ${errors[0]}` });
    await noNotes(page, true).catch((error) => results.push({ at, ok: false, why: error.message }));
    if (flag("inventory", "")) {
      inventory[`${frame} ${lang} ${width}`] = await page.evaluate(() =>
        [...document.querySelectorAll("a[href],button,summary,[role=button],[role=tab],[role=menuitem],input[type=submit]")]
          .filter((element) => !element.closest("#souqak-demo-guide") && element.getClientRects().length)
          .map((element) => `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ""}${typeof element.className === "string" && element.className ? `.${element.className.trim().split(/\s+/).join(".")}` : ""} "${window.SouqakDemo.label(element).slice(0, 60)}"${element.disabled || element.getAttribute("aria-disabled") === "true" ? " [unavailable]" : ""}${element.getAttribute("href") ? ` -> ${element.getAttribute("href").slice(0, 70)}` : ""}`));
    }
    const mine = await page.evaluate(() => window.SouqakDemo.rules.map((rule, index) => (window.SouqakDemo.applies(rule) ? index : -1)).filter((index) => index >= 0));
    for (const index of mine) {
      const rule = all.rules[index];
      errors.length = 0;
      await openFrame(page, frame, lang);
      const prepare = ([at, bare]) => page.evaluate(async ([at, bare]) => {
        const demo = window.SouqakDemo;
        const rule = demo.rules[at];
        if (rule.widths && !(innerWidth >= rule.widths[0] && innerWidth <= rule.widths[1])) return { skip: true };
        for (const step of bare ? [] : rule.setup ?? []) {
          if (typeof step === "function") step(demo);
          else document.querySelector(step)?.click();
          await new Promise((done) => setTimeout(done, 120));
        }
        if (rule.back && !bare && !demo.applies(rule)) return { closed: true };
        const seen = (element) => { const box = element.getBoundingClientRect(); return box.width > 1 && box.height > 1 && getComputedStyle(element).visibility !== "hidden"; };
        const element = demo.elements(rule).find(seen);
        document.querySelectorAll("[data-demo-target]").forEach((old) => old.removeAttribute("data-demo-target"));
        if (!element) return { missing: true };
        element.setAttribute("data-demo-target", "1");
        return { to: typeof rule.to === "function" ? rule.to(element, demo) : rule.to, see: rule.see, lang: rule.lang };
      }, [at, bare]);
      let goal = await prepare([index, false]);
      /* The set-up closed the very window that this control leaves, so the control is pressed with the window open. */
      if (goal.closed) {
        await openFrame(page, frame, lang);
        goal = await prepare([index, true]);
      }
      const record = { at, rule: rule.name, from: frame, to: goal.to ?? "" };
      if (goal.skip) continue;
      if (goal.missing) { results.push({ ...record, ok: false, why: "control not visible" }); continue; }
      try {
        const wanted = goal.lang === "other" ? (lang === "ar" ? "en" : "ar") : lang;
        await page.locator("[data-demo-target]").first().click({ timeout: 4000 });
        if (goal.see) await page.locator(goal.see).first().waitFor({ state: "visible", timeout: 4000 });
        else if (goal.to) await page.waitForFunction(([frame, lang]) => window.SouqakDemo?.ready && window.SouqakDemo.frame === frame && window.SouqakDemo.lang === lang, [goal.to, wanted], { timeout: 6000 }).catch((error) => { if (goal.lang !== "other") throw error; });
        else await page.waitForTimeout(150);
        const language = await page.evaluate(() => window.SouqakDemo?.lang);
        if (language !== wanted) throw Error(goal.lang === "other" ? `language stayed ${language}` : `language changed to ${language}`);
        if (errors.length) throw Error(`page error: ${errors[0]}`);
        await noNotes(page);
        results.push({ ...record, ok: true });
      } catch (error) {
        const now = await page.evaluate(() => window.SouqakDemo?.frame).catch(() => "?");
        results.push({ ...record, ok: false, why: `${error.message.split("\n")[0]} (now ${now})` });
      }
    }
  } catch (error) {
    results.push({ at, ok: false, why: error.message.split("\n")[0] });
  } finally {
    await context.close();
  }
}
const lanes = Number(flag("lanes", "4"));
await Promise.all(Array.from({ length: lanes }, async () => { while (jobs.length) await one(jobs.shift()); }));
await browser.close();
server.close();

const bad = results.filter((item) => !item.ok);
for (const item of bad) console.log(`FAIL ${item.at}${item.rule ? ` | ${item.rule} -> ${item.to}` : ""} | ${item.why}`);
for (const lang of langs) for (const width of widths) {
  const start = `${lang} ${width} `;
  const edges = results.filter((item) => item.ok && item.to && item.at.startsWith(start));
  const reached = new Set(["W001"]);
  for (let size = -1; size !== reached.size; ) { size = reached.size; for (const edge of edges) if (reached.has(edge.from)) reached.add(edge.to); }
  const entered = new Set(edges.filter((edge) => edge.from !== edge.to).map((edge) => edge.to));
  const missing = names.filter((frame) => !(areas.length ? entered : reached).has(frame) && frame !== "W001");
  console.log(`${lang} ${width}: ${names.length - missing.length} of ${names.length} frames ${areas.length ? "have a tested way in" : "reached by clicking from W001"}${missing.length ? `; not reached: ${missing.join(" ")}` : ""}`);
}
console.log(`${results.length - bad.length} passed, ${bad.length} failed, ${Math.round((Date.now() - started) / 1000)} s`);
if (flag("inventory", "")) writeFileSync(flag("inventory", ""), JSON.stringify(inventory, null, 1));
process.exitCode = bad.length ? 1 : 0;
