import assert from "node:assert/strict";
import { test } from "node:test";
import { answers, hold, pause, reaches, type Press } from "../components/store/question.ts";

test("a pause only ever ends later, never earlier", async t => {
  const dataset: Record<string, string> = {}, held = () => "hold" in dataset;
  let now = 1000;
  Object.assign(globalThis, { document: { documentElement: { dataset } } });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(performance, "now", () => now);
  const wait = (ms: number) => { now += ms; t.mock.timers.tick(ms); };

  hold();
  wait(100);
  // The list of an earlier save arrives and asks for a shorter one.
  hold(50);
  hold(0);
  hold(-20);
  wait(200);
  assert.equal(held(), true, "the question is still protected");
  wait(pause - 301);
  assert.equal(held(), true);
  wait(1);
  assert.equal(held(), false, "and it ends");

  hold(50);
  wait(20);
  hold(300);
  wait(299);
  assert.equal(held(), true, "a later end counts");
  wait(1);
  assert.equal(held(), false);
});

const shown = 10_000, press = (began: number, before = -Infinity, since = began): Press => ({ began, before, since });

test("only a press that began on the open question, and no quick one, answers it", () => {
  const mouse = (began: number, before?: number, count = 1, at = began + 80, by = "mouse") => answers(shown, { count, by, at }, press(began, before), null);
  assert.equal(mouse(shown + pause), true);
  assert.equal(mouse(shown - 1, undefined, 1, shown + 9000), false, "held since before it was shown");
  assert.equal(mouse(shown + pause - 1), false, "too soon to have been read");
  const later = shown + 5000;
  assert.deepEqual([mouse(later, later - pause + 1), mouse(later, later - pause)], [false, true], "the press before it, wherever that was");
  assert.equal(mouse(later, undefined, 2), false, "the browser counts a double click");
  // A slow page hands the click over long after the press. It never passes as the click of an aid.
  for (const by of ["mouse", "touch", ""]) assert.equal(mouse(shown - 50, undefined, 1, shown + 9000, by), false);
  assert.equal(mouse(shown - 50, undefined, 0, shown + 9000, "touch"), false);
  assert.equal(answers(shown, { count: 1, by: "touch", at: shown + 9000 }, null, null), false, "a finger without a press");
  assert.equal(answers(Infinity, { count: 1, by: "mouse", at: shown }, press(shown), null), false, "not painted yet");

  const typed = (began: number, before?: number, at = began) => answers(shown, { count: 0, by: "", at }, null, press(began, before));
  assert.equal(typed(shown + 1), true, "the keyboard chooses its button first");
  assert.equal(typed(shown + 1, shown - 100), false, "the second of two quick ones");
  assert.equal(typed(shown - 1, undefined, shown + 5000), false, "held since before");
  assert.equal(typed(-Infinity, -Infinity, shown + 5000), false, "held since before the page had the keyboard");

  // A screen reader or voice control presses nothing, and no press from before speaks against it.
  const aid = (at: number, before: Press | null = null) => answers(shown, { count: 0, by: "", at }, before, null);
  assert.deepEqual([aid(shown + pause - 1), aid(shown + pause), aid(shown + pause, press(shown + pause - 5))], [false, true, true]);
  assert.equal(answers(Infinity, { count: 0, by: "", at: shown }, null, null), false);
});

test("after another change only the first moment counts, so quick presses on + still work", () => {
  assert.equal(reaches(shown, press(shown - 1)), false, "it began on what was there before");
  assert.equal(reaches(shown, press(shown + 200, shown - 100)), false, "the second press of a double click");
  assert.equal(reaches(shown, press(shown + 200)), true, "a press of its own");
  assert.equal(reaches(shown, press(shown + pause, shown + pause - 100)), true, "later quick presses are fine");
  assert.equal(reaches(-Infinity, press(5, 1)), true, "nothing has changed yet");
  assert.equal(reaches(Infinity, press(shown)), false, "not painted yet");
  // The fifth of them, or the fiftieth: all go on with a press from before the change.
  for (const later of [pause, pause + 1, 10 * pause]) assert.equal(reaches(shown, press(shown + later, shown + later - 250, shown - 1)), false, `${later} ms after it, and there was no pause`);
});

/** A page without a browser: what lies where, the topmost first, and presses at exact times. The real listeners, in a copy of the file that finds a page. */
async function openPage(t: { mock: typeof import("node:test").mock }) {
  type Part = { place: [left: number, top: number, right: number, bottom: number]; element: Element; pressed: number };
  const listeners: Record<string, ((event: unknown) => void)[]> = {}, dataset: Record<string, string> = {}, body = { closest: () => null };
  let now = 5000, frames: (() => void)[] = [], parts: Part[] = [];
  Object.assign(globalThis, {
    document: { documentElement: { dataset } }, HTMLElement: class {},
    addEventListener: (type: string, listener: (event: unknown) => void) => { (listeners[type] ??= []).push(listener); },
    requestAnimationFrame: (work: () => void) => { frames.push(work); },
  });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(performance, "now", () => now);
  const copy = "../components/store/question.ts?" + now + Math.random();
  const page: typeof import("../components/store/question.ts") = await import(copy);
  const wait = (ms: number) => { now += ms; t.mock.timers.tick(ms); };
  const tell = (type: string, event: object) => { let taken = false; for (const listener of listeners[type] ?? []) listener({ timeStamp: now, preventDefault: () => { taken = true; }, stopImmediatePropagation() {}, ...event }); return !taken; };
  const part = (...place: Part["place"]): Part => {
    const element = { closest: () => element, getBoundingClientRect: () => ({ left: place[0], top: place[1], right: place[2], bottom: place[3] }) } as unknown as Element;
    return { place, element, pressed: 0 };
  };
  return {
    page, wait, part,
    lie: (...now: Part[]) => { parts = now; },
    /** Two frames, 16 ms each. */
    draw() { for (let n = 0; n < 2; n++) { wait(16); for (const work of frames.splice(0)) work(); } },
    press(x: number, y: number) {
      // As in base.css: while the page is held nothing on it lies under the pointer.
      const on = "hold" in dataset ? undefined : parts.find(({ place: [left, top, right, bottom] }) => x >= left && x <= right && y >= top && y <= bottom), target = on?.element ?? body;
      tell("pointerdown", { x, y, target });
      if (tell("click", { detail: 1, pointerType: "mouse", target }) && on) on.pressed++;
    },
    /** Enter on what has the keyboard's place, or another key. */
    type(on: Part, key = "Enter") {
      tell("keydown", { key, target: body });
      if (key === "Enter" && tell("click", { detail: 0, pointerType: "", target: body })) on.pressed++;
      tell("keyup", { key });
    },
  };
}

test("quick presses from before a change never reach what is there now, until there is a pause", async t => {
  const { page, wait, part, lie, draw, press, type } = await openPage(t);
  // "Next" and "Send" are the same button of the page, so it cannot be told apart by itself.
  const next = part(100, 100, 200, 140), plus = part(300, 100, 340, 140);
  lie(next, plus);
  press(150, 120);
  assert.equal(next.pressed, 1);
  page.changed();
  draw();
  for (let n = 0; n < 12; n++) { wait(250); press(150, 120); }
  assert.equal(next.pressed, 1, "none of twelve more, over three seconds");
  // Somewhere else a press was aimed, and quick ones count there.
  for (let n = 0; n < 3; n++) { wait(100); press(320, 120); }
  assert.equal(plus.pressed, 3);
  wait(pause);
  press(150, 120);
  assert.equal(next.pressed, 2, "after a pause it was meant");

  wait(pause);
  type(next);
  page.changed();
  draw();
  for (let n = 0; n < 12; n++) { wait(250); type(next); }
  assert.equal(next.pressed, 3, "the same with the keyboard");
  // Who walks to another button with it has looked.
  for (let n = 0; n < 3; n++) { wait(150); type(plus, "Tab"); wait(100); type(plus); }
  assert.equal(plus.pressed, 6, "and quick work goes on");
  wait(pause);
  type(next);
  assert.equal(next.pressed, 4);
  // From the mouse to the keyboard: a key goes on with the quick presses at the mouse's newest place. Those on Next began before the
  // change, and those on + after it.
  for (const [x, more] of [[150, 0], [320, 1]] as const) {
    wait(pause);
    press(150, 120);
    page.changed();
    draw();
    wait(300);
    press(x, 120);
    wait(600);
    const before: number = next.pressed;
    type(next);
    assert.equal(next.pressed - before, more, `after a press at ${x}`);
    wait(pause);
    type(next);
    assert.equal(next.pressed - before, more + 1, "after a pause it was meant");
  }

  // Where nothing changed its meaning quick presses all count, also when something moved.
  wait(pause);
  for (let n = 0; n < 6; n++) { if (n === 2) { page.moved(); draw(); } press(320, 120); wait(150); }
  assert.equal(plus.pressed, 12);
  // When another button came to the same place they do not go over to that one.
  const other = part(300, 100, 340, 140);
  lie(next, other);
  page.moved();
  draw();
  for (let n = 0; n < 12; n++) { press(320, 120); wait(250); }
  assert.equal(other.pressed, 0);
  wait(pause);
  press(320, 120);
  assert.equal(other.pressed, 1);
});

test("what leaves by itself holds back the pointer at its own place, and nothing else", async t => {
  const { page, wait, part, lie, draw, press, type } = await openPage(t);
  const box = part(100, 500, 400, 550), row = part(0, 400, 600, 600), far = part(0, 100, 600, 200), keys = part(0, 0, 0, 0);
  const leave = () => { lie(box, row, far); page.leaves(box.element); lie(row, far); };
  const pressed = () => [row, far, keys].map(({ pressed }) => pressed);
  leave();
  press(250, 520);
  draw();
  wait(300);
  press(250, 520);
  assert.deepEqual(pressed(), [0, 0, 0], "it was meant for the button that has left");
  // At once somewhere else, beside its place, and with the keyboard.
  press(250, 150);
  press(450, 520);
  type(keys);
  type(keys);
  assert.deepEqual(pressed(), [1, 1, 2], "everything else goes on");

  wait(pause);
  leave();
  draw();
  for (let n = 0; n < 12; n++) { wait(250); press(250, 520); }
  assert.equal(row.pressed, 1, "quick presses that began in the first moment are still meant for it");
  wait(pause);
  press(250, 520);
  assert.equal(row.pressed, 2, "after a pause it was meant");

  leave();
  draw();
  wait(pause);
  press(250, 520);
  assert.equal(row.pressed, 3, "and so is a press after the first moment");

  // It gets smaller first, and leaves when the first moment of that is not over.
  wait(pause);
  const small = part(200, 500, 300, 550);
  leave();
  draw();
  wait(400);
  page.leaves(small.element);
  draw();
  wait(100);
  press(380, 520);
  assert.equal(row.pressed, 3, "the place of the larger one is still held");
});
