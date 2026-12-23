import assert from "node:assert/strict";
import { test } from "node:test";
import { hold, pause } from "../components/store/question.ts";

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
