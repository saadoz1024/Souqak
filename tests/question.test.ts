import assert from "node:assert/strict";
import { test } from "node:test";
import { answers, hold, pause, pressed, type Press } from "../components/store/question.ts";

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

test("only a press that began on the open question answers it", () => {
  const shown = 10_000, press = (began: number, more: Partial<Press> = {}): Press => ({ began, key: null, x: 0, y: 0, end: null, repeated: false, spent: false, ...more });
  const mouse = (began: number, more: Partial<Press> = {}, count = 1, at = began + 80, by = "mouse") => answers(shown, { count, by, at }, press(began, more), null);
  assert.equal(mouse(shown + pause), true);
  assert.equal(mouse(shown - 1, {}, 1, shown + 9000), false, "held since before it was shown");
  assert.equal(mouse(shown + pause - 1), false, "too soon to have been read");
  assert.equal(mouse(shown + 5000, {}, 2), false, "the browser counts a double click");
  assert.equal(mouse(shown + 5000, { repeated: true }), false);
  assert.equal(mouse(shown + 5000, { spent: true }), false);
  // A slow page hands the click over long after the press. It never passes as the click of an aid.
  for (const by of ["mouse", "touch", ""]) assert.equal(mouse(shown - 50, {}, 1, shown + 9000, by), false);
  assert.equal(mouse(shown - 50, {}, 0, shown + 9000, "touch"), false);
  assert.equal(answers(shown, { count: 1, by: "touch", at: shown + 9000 }, null, null), false, "a finger without a press");
  assert.equal(answers(Infinity, { count: 1, by: "mouse", at: shown }, press(shown), null), false, "not painted yet");

  const typed = (began: number, more: Partial<Press> = {}, at = began) => answers(shown, { count: 0, by: "", at }, null, press(began, { key: "Enter", ...more }));
  assert.equal(typed(shown + 1), true, "the keyboard chooses its button first");
  assert.equal(typed(shown - 1, {}, shown + 5000), false, "Enter held since before");
  assert.equal(typed(shown + 1, { spent: true }), false, "Enter held clicks again and again");
  assert.equal(typed(shown - 500, { key: " ", end: shown + 3000 }, shown + 3001), false, "Space held since before");

  // A screen reader or voice control presses nothing.
  const aid = (at: number, before: Press | null = null) => answers(shown, { count: 0, by: "", at }, before, null);
  assert.deepEqual([aid(shown + pause - 1), aid(shown + pause), aid(shown + pause, press(shown - 50))], [false, true, true]);
  assert.equal(answers(Infinity, { count: 0, by: "", at: shown }, null, null), false);
});

test("a quick second press belongs to the first one", () => {
  const one = pressed(null, { began: 1000, key: null, x: 100, y: 100 });
  assert.equal(one.repeated, false);
  const at = (began: number, x: number, key: string | null = null) => pressed(one, { began, key, x, y: 100 }).repeated;
  assert.deepEqual([at(1300, 110), at(1499, 100), at(1500, 100), at(1300, 180), at(1300, 100, "Enter")], [true, true, false, false, false]);
  const enter = pressed(null, { began: 1000, key: "Enter", x: 0, y: 0 });
  assert.deepEqual(["Enter", "Tab"].map(key => pressed(enter, { began: 1300, key, x: 0, y: 0 }).repeated), [true, false]);
  assert.equal(pressed(pressed(one, { began: 1400, key: null, x: 100, y: 100 }), { began: 1800, key: null, x: 100, y: 100 }).repeated, true, "and so does the third");
});
