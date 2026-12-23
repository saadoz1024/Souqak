import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { checkPilotPins } from "./fixtures/pilot-migrations.mjs";

const pins = JSON.parse(readFileSync(new URL("../db/pilot/migrations.json", import.meta.url), "utf8"));
const later = ["2099-01-01-later.sql", "0".repeat(64)];

test("today's list and one more migration pass", () => {
  checkPilotPins(pins);
  checkPilotPins([...pins, later]);
});

test("a second fixture, a moved position and a lost step fail", () => {
  assert.throws(() => checkPilotPins([...pins, [...later, "fixture"]]), /Only real migrations/);
  const swapped = [...pins];
  [swapped[15], swapped[16]] = [swapped[16], swapped[15]];
  assert.throws(() => checkPilotPins(swapped));
  assert.throws(() => checkPilotPins(pins.toSpliced(3, 1)));
});
