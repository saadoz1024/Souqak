import assert from "node:assert/strict";
import test from "node:test";
import { choiceLimit, choiceValue, chosenNumbers, numbersIn, readInPart, withChoice, writtenChoice } from "../app/(dash)/[area]/home/vendor-product-choice-address.ts";

const mine = "0123456789abcdef", other = "fedcba9876543210";

test("a choice is read back under its own holder only", () => {
  const value = choiceValue(mine, [100002, 100001]);
  assert.equal(value, mine + ".100002.100001");
  assert.deepEqual(chosenNumbers(value, mine), [100002, 100001]);
  assert.deepEqual(chosenNumbers(value, other), []);
  assert.deepEqual(chosenNumbers(value, ""), []);
  assert.equal(choiceValue(mine, []), "");
});

test("everything that is not one written choice is none", () => {
  for (const value of [undefined, "", mine, mine + ".", mine + ".0", mine + ".01", mine + ".-1", mine + ".1e3", mine + ".1..2", mine + ".1,2",
    mine + ".1 ", " " + mine + ".1", mine + ".1\n", mine.toUpperCase() + ".1", "100001", mine + ".9999999999999999",
    mine + ".test-two-product-1", [mine + ".1"], [mine + ".1", mine + ".2"], { a: 1 }]) {
    assert.equal(writtenChoice(value), "", JSON.stringify(value));
    assert.deepEqual(chosenNumbers(value, mine), []);
  }
});

test("each number counts once, and no more than the limit", () => {
  assert.deepEqual(numbersIn(`${mine}.5.7.5`), [5, 7]);
  const many = Array.from({ length: choiceLimit + 5 }, (_, n) => n + 1);
  assert.deepEqual(numbersIn(choiceValue(mine, many)), many.slice(0, choiceLimit));
});

test("the choice takes its own place in an address and leaves the rest", () => {
  const address = "/vendor/home?tab=products&store=s&search=a+%26+b&choose=old&status=draft";
  const query = (to: string) => Object.fromEntries(new URLSearchParams(to.split("?")[1]));
  assert.deepEqual(query(withChoice(address, mine + ".1")), { tab: "products", store: "s", search: "a & b", status: "draft", choose: mine + ".1" });
  assert.deepEqual(query(withChoice(address, "")), { tab: "products", store: "s", search: "a & b", status: "draft" });
});

test("an address with more numbers than are read says so, for its own holder only", () => {
  const numbers = Array.from({ length: choiceLimit + 1 }, (_, n) => n + 1);
  assert.equal(readInPart(choiceValue(mine, numbers), mine), true);
  assert.equal(readInPart(choiceValue(mine, numbers), other), false);
  assert.equal(readInPart(choiceValue(mine, numbers.slice(1)), mine), false);
  assert.equal(readInPart(choiceValue(mine, [...numbers.slice(1), 2]), mine), false, "the same number twice is one");
  assert.equal(readInPart(choiceValue(mine, numbers) + ".x", mine), false, "a damaged address is no choice at all");
  assert.equal(readInPart(undefined, mine), false);
});
