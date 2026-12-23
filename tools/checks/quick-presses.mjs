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
