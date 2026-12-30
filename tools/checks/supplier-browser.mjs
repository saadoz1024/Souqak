// What the browser checks of the supplier's pages share: signed-in windows, what is always looked at, and the runner.
// SOUQAK_SHOTS=<folder> keeps pictures. SOUQAK_STEPS=<pattern> runs only the cases with such a name, so that parts can run
// side by side on ports of their own. SOUQAK_TIMES=<n> runs each of them n times.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "@playwright/test";

export const out = process.env.SOUQAK_SHOTS;

/** Fonts are there, and React has taken over the page: a press before that would be lost. */
async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const marked = () => [...document.querySelectorAll("main *")].filter(e => Object.keys(e).some(k => k.startsWith("__reactFiber"))).length;
    for (let before = -1, now = 0, tries = 0; tries < 60 && (now === 0 || now !== before); tries++) {
      before = now;
      await new Promise(done => setTimeout(done, 60));
      now = marked();
    }
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
}

/** The controls in `where` that take a press on less than 44 x 44 px, with the size. Runs in the page. It asks the browser what a press hits,
 * from the middle outwards, because the drawn size says too little: a switch also takes the press around it, and what lies over a control takes its place. */
export function smallPresses(where) {
  const before = [document.scrollingElement, ...document.querySelectorAll("*")].map(e => [e, e.scrollLeft, e.scrollTop]);
  const small = [...document.querySelectorAll(["a", "button", "select", "input", "textarea"].map(kind => where + " " + kind).join())].filter(e => e.checkVisibility()).flatMap(e => {
    const whole = e.closest("label") ?? e;
    whole.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    const { left, top, width, height } = whole.getBoundingClientRect(), x = left + width / 2, y = top + height / 2;
    // In steps of half a pixel. The browser looks at the whole pixel right of and below a point, so towards the left and the top the point stands one further.
    const reach = (right, down) => { let n = 0; while (n < 88 && whole.contains(document.elementFromPoint(x + right * (n + 0.5) / 2 - (right < 0), y + down * (n + 0.5) / 2 - (down < 0)))) n++; return n / 2; };
    const wide = reach(-1, 0) + reach(1, 0), high = reach(0, -1) + reach(0, 1);
    return wide < 44 || high < 44 ? [`${wide} x ${high}: ${e.outerHTML.slice(0, 90)}`] : [];
  });
  for (const [e, left, top] of before) if (e.scrollLeft !== left || e.scrollTop !== top) e.scrollTo({ left, top, behavior: "instant" });
  return small;
}

export async function openBrowser({ origin, world }) {
  if (out) mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome" }), sessions = new Map();

  async function open(name, lang = "ar", width = 1440) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 900 : 844 }, reducedMotion: "reduce", acceptDownloads: true, ...(width < 500 && { isMobile: true, hasTouch: true }) });
    if (name && !sessions.has(name)) {
      const page = await context.newPage();
      await page.goto(origin + "/sign-in", { waitUntil: "load" });
      await settle(page);
      await page.fill("#email", world.people[name].email);
      await page.fill("#password", world.people[name].password);
      await page.press("#password", "Enter");
      await page.waitForURL(url => url.pathname !== "/sign-in");
      sessions.set(name, (await context.cookies()).filter(one => one.name !== "souqak-lang"));
      await page.close();
    }
    await context.addCookies([...(name ? sessions.get(name) : []), { name: "souqak-lang", value: lang, url: origin }]);
    const page = await context.newPage(), errors = [];
    page.setDefaultTimeout(12_000);
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
    // The loading page and the real one stand beside each other for a moment.
    const ready = async () => { await page.waitForFunction(() => document.querySelectorAll("main h1").length === 1 && !document.querySelector('main [aria-busy="true"]')); await settle(page); };
    const go = async path => { await page.goto(origin + path, { waitUntil: "load" }); await ready(); };
    return { context, page, errors, go, ready, drawer: page.locator("dialog[open]").first(), row: id => page.locator("#open-" + id) };
  }
  /** Longer than the pause of question.ts. */
  const rest = page => page.waitForTimeout(900);
  /** `shortened`: the only words that the drawing itself ends with "…". Everything else has to be there whole. */
  async function sound(page, width, where, shortened = "") {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    // In a page from the right, what runs out at the left does not always make it scroll.
    assert.deepEqual(await page.evaluate(where => [...document.querySelectorAll(`${where} a, ${where} button, ${where} select, ${where} input, ${where} textarea`)]
      .filter(e => e.checkVisibility()).filter(e => { const { left, right } = e.getBoundingClientRect(); return left < 0 || right > innerWidth; }).map(e => e.outerHTML.slice(0, 90)), where), [], "every control lies in the window");
    const cut = await page.evaluate(([where, shortened]) => [...document.querySelectorAll(where + " *")].filter(e => !(shortened && e.matches(shortened)) && e.checkVisibility() && !e.children.length && e.textContent.trim() && !e.closest(".spoken, thead, select")
      && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== "visible").map(e => e.textContent), [where, shortened]);
    assert.deepEqual(cut, [], "nothing is cut");
    // Where the table became cards, its head is one hidden pixel.
    assert.deepEqual(await page.evaluate(where => [...document.querySelectorAll(where + " thead")].filter(e => e.clientWidth > 1).flatMap(e => [...e.querySelectorAll("th")])
      .filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent), where), [], "every heading fits its column");
    if (width < 1100) assert.deepEqual(await page.evaluate(smallPresses, where), [], "a press lands on at least 44 x 44 px");
    const { violations } = await new AxeBuilder({ page }).include(where).analyze();
    assert.deepEqual(violations.map(v => v.id + ": " + v.nodes[0].html.slice(0, 140)), []);
  }
  const shot = async (page, name, fullPage = false) => { if (out) await page.screenshot({ path: `${out}/${name}.png`, fullPage }); };
  /** Two at a time: each case has a browser window and data of its own. `last` runs alone at the end. */
  async function run(cases, last = {}) {
    const wanted = new RegExp(process.env.SOUQAK_STEPS ?? ""), failures = [];
    const chosen = all => Object.entries(all).filter(([name]) => wanted.test(name)).flatMap(one => Array(Number(process.env.SOUQAK_TIMES ?? 1)).fill(one));
    let count = 0;
    async function one([name, work]) {
      const began = Date.now();
      try {
        const late = new Promise((_, stop) => setTimeout(stop, 60_000, Error("longer than a minute")).unref());
        const at = await Promise.race([work(), late]);
        if (at) { await at.context.close(); assert.deepEqual(at.errors, []); }
        count++;
        console.log(`ok   ${name} ${((Date.now() - began) / 1000).toFixed(1)}s`);
      } catch (error) {
        failures.push(name);
        const line = error.stack?.match(/checks\/[a-z-]+\.mjs:\d+/g)?.find(place => !place.includes("browser"));
        console.log(`FAIL ${name}, ${line}\n     ${error.message.split("\n").slice(0, 12).join("\n     ")}`);
      }
    }
    try {
      const queue = chosen(cases);
      await Promise.all([1, 2].map(async () => { for (let next; (next = queue.shift());) await one(next); }));
      for (const next of chosen(last)) await one(next);
    } finally { await browser.close(); }
    console.log(`${count} passed, ${failures.length} failed`);
    assert.deepEqual(failures, []);
  }
  return { open, rest, sound, shot, run, settle };
}
