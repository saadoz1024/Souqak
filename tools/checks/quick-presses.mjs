// Random quick presses on a page with questions, with slow answers. Nothing may be deleted without a press that began on
// the open question. The page's own guard is not asked: this keeps its own log of the presses.
import assert from "node:assert/strict";

/** Before the page is opened. */
export const watch = context => context.addInitScript(() => {
  let opened = null, before = null;
  window.quick = { good: [], all: 0 };
  new MutationObserver(() => {
    const open = !!document.querySelector("dialog[open]");
    if (!open) opened = null; else opened ??= Date.now();
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
  addEventListener("pointerdown", ({ target }) => {
    const now = Date.now(), button = target.closest?.("dialog[open] button");
    // The start of the press before it, wherever that one was. The page asks for 0.8 s.
    const second = before && now - before < 700;
    window.quick.all++;
    // 0.7 s: well before the page lets a pointer through, so that a slow moment of this PC is no fault.
    if (button && opened !== null && now - opened >= 700 && !second) window.quick.good.push([now, button.textContent.trim()]);
    before = now;
  }, true);
});

/** Keeps the browser's own times of the presses of this page. `types`: also "keydown", for a run with the keyboard. */
export const timed = (page, types = ["pointerdown"]) => page.evaluate(types => { window.downs = []; for (const type of types) addEventListener(type, event => window.downs.push(event.timeStamp), true); }, types);
/** Keeps when these words left the page, by the same clock. */
export const leaving = (page, words) => page.evaluate(words => {
  window.left = null;
  new MutationObserver(() => { if (!document.querySelector("main").textContent.includes(words)) window.left ??= performance.now(); }).observe(document.body, { subtree: true, childList: true, characterData: true });
}, words);
/** The press `n` from the end came while somebody could still be reaching for what had left. A later one says nothing, as in `wasDouble`. */
export async function wasInTime(page, changed, n = 1) {
  const after = await page.evaluate(n => window.downs.at(-n) - window.left, n);
  if (!(after > 0 && after < 780)) throw Object.assign(Error(`the PC was too slow: pressed ${Math.round(after)} ms after it had left, it changed ${changed ? "something" : "nothing"}`), { late: true });
}
/** The last two presses (or `count`) were one double click. `changed`: whether this try changed something, only for the log. On a busy PC the second one can come too late, and then the page is right to take it:
 * such a try says nothing, and `patient` makes it again. */
export async function wasDouble(page, changed, count = 2) {
  const downs = await page.evaluate(count => window.downs.slice(-count), count), longest = Math.max(...downs.slice(1).map((at, i) => at - downs[i]));
  if (downs.length < count || !(longest < 780)) throw Object.assign(Error(`the PC was too slow for a double click: ${Math.round(longest)} ms, it changed ${changed ? "something" : "nothing"}`), { late: true });
}
export async function patient(work) {
  for (let n = 1; ; n++) try { return await work(); } catch (error) {
    if (!error.late || n === 6) throw error;
    console.log("     " + error.message + ", once more");
  }
}

/** Waits until a button lies still and the pause is over. Playwright's trial click would be a real press for the page. */
export async function calm(button) {
  await button.waitFor();
  await button.scrollIntoViewIfNeeded();
  await button.page().waitForFunction(() => !("hold" in document.documentElement.dataset));
  await button.page().waitForTimeout(60);
}

/** The same numbers for the same seed. */
export function dice(seed) {
  let state = seed * 2654435761 >>> 0;
  return () => { state = state + 0x6D2B79F5 | 0; let t = Math.imul(state ^ state >>> 15, 1 | state); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

/** `aims`: what may be pressed, each gives its place or null. `losses`: the times and names of the requests that delete. */
export async function pressAround({ page, random, aims, touch, presses = 45 }) {
  for (let n = 0; n < presses; n++) {
    const at = await aims[Math.floor(random() * aims.length)]();
    if (at) await (touch ? page.touchscreen.tap(...at) : page.mouse.click(...at));
    // Mostly quick, sometimes long enough to answer on purpose.
    await page.waitForTimeout(random() < .25 ? 900 : random() * 420);
  }
}
export const place = async found => { const box = await found.boundingBox({ timeout: 300 }).catch(() => null); return box && [box.x + box.width / 2, box.y + box.height / 2]; };

export async function asked(page, losses, words) {
  const { good, all } = await page.evaluate(() => window.quick);
  const without = losses.filter(({ at }) => !good.some(([press, said]) => words.includes(said) && press <= at + 50 && at - press < 3000));
  assert.deepEqual(without, [], "deleted without a press that began on the open question");
  return { presses: all, answers: good.length, deleted: losses.length };
}
