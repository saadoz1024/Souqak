// Opens approved gallery pages in Chrome, as they should look in the real app: without the reviewers'
// notes and without the "unavailable in this preview" marks on buttons and fields.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

export const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".woff2": "font/woff2", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png",
};

/** Serves public/ and, under /_made/, pages that look.mjs has drawn. */
export async function serve(made = new Map()) {
  const server = createServer(async (request, response) => {
    const path = decodeURIComponent(new URL(request.url, "http://local").pathname);
    try {
      const body = made.has(path) ? made.get(path)
        : await readFile(join(root, "public", normalize(path).replace(/^([/\\]*\.\.)+/, "")));
      response.writeHead(200, { "Content-Type": types[extname(path)] ?? "application/octet-stream" }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  return { origin: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

const manifest = JSON.parse(readFileSync(join(root, "public/review-gallery/manifest.json"), "utf8"));

/** The approved address of a frame. A folder with several frames names each page after its frame. */
export function address(frame, lang) {
  const screen = manifest.screens.find(s => s.frames.includes(frame));
  if (!screen) throw Error(`No approved page for ${frame}`);
  const pages = screen.pages.filter(p => p.lang === lang);
  const page = screen.frames.length === 1 ? pages[0]
    : pages.find(p => JSON.stringify(p).includes(`"${frame} `)) ?? pages[screen.frames.indexOf(frame)];
  return page.href;
}

export const launch = () => chromium.launch({ channel: "chrome" });

/** `clicks` are selectors to press first, for a state that the page does not start with. */
export async function openFrame(browser, origin, frame, lang, width, { clicks = [], height = 1024 } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" });
  await page.goto(origin + address(frame, lang), { waitUntil: "load" });
  await settle(page);
  for (const click of clicks) {
    await page.locator(click).first().click({ force: true });
    await page.waitForTimeout(150);
  }
  const notes = await page.evaluate(clean);
  await settle(page);
  return { page, notes };
}

export async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    // Compiled pages take over their own markup first; changing it earlier would be undone.
    if (document.querySelector('script[src*="/_next/"]')) {
      const marked = () => [...document.querySelectorAll("main *")]
        .filter(e => Object.keys(e).some(k => k.startsWith("__reactFiber"))).length;
      for (let before = -1, now = 0, tries = 0; tries < 60 && (now === 0 || now !== before); tries++) {
        before = now;
        await new Promise(done => setTimeout(done, 60));
        now = marked();
      }
    }
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
}

/** Runs in the page. Returns the removed notes, so the builder can see what was taken out. */
export function clean() {
  const preview = /\b(in|of) (this|the) (\w+ )?preview\b|\bpreview\s*:|هذه المعاينة|في المعاينة|معاينة\s*:|sample data|بيانات تجريبية/i;
  const controls = "a,button,input,select,textarea,[role]";
  const removed = [];
  const off = e => e.matches(":disabled") || e.getAttribute("aria-disabled") === "true" || e.hasAttribute("readonly");
  for (const control of document.querySelectorAll("[aria-describedby]")) {
    const ids = control.getAttribute("aria-describedby").split(/\s+/).filter(Boolean);
    const gone = ids.filter(id => {
      const note = document.getElementById(id);
      return note && (note.dataset.previewNote || preview.test(note.textContent)
        || (off(control) && /unavailable|not available|غير متاح/i.test(note.textContent)));
    });
    if (!gone.length) continue;
    for (const id of gone) document.getElementById(id).dataset.previewNote = "1";
    const rest = ids.filter(id => !gone.includes(id));
    if (rest.length) control.setAttribute("aria-describedby", rest.join(" "));
    else control.removeAttribute("aria-describedby");
    control.disabled = false;
    for (const name of ["disabled", "aria-disabled", "readonly"]) control.removeAttribute(name);
  }
  for (const e of document.body.querySelectorAll("p,small,span,div,footer,li")) {
    if (e.isConnected && !e.dataset.previewNote && !e.querySelector(controls) && !e.children.length
      && preview.test(e.textContent)) e.dataset.previewNote = "1";
  }
  for (const e of document.querySelectorAll("[data-preview-note]")) {
    removed.push(e.textContent.replace(/\s+/g, " ").trim());
    const parent = e.parentElement;
    e.remove();
    if (parent?.matches("footer,.preview-note") && !parent.children.length && !parent.textContent.trim()) parent.remove();
  }
  return removed;
}
