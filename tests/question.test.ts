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

const shown = 10_000, press = (began: number, before = -Infinity): Press => ({ began, before });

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
});
