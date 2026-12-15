import assert from "node:assert/strict";
import test from "node:test";
import { formatQuoteTotal, parseQuoteQuantity, parseQuoteTotal } from "../components/dashboards/factory-quote-values.ts";

test("Factory parses explicit SAR totals into exact integer halalas", () => {
  for (const value of ["12.30", "١٢٫٣٠", "۱۲٫۳۰", " 12.3 ", "١٢.٣"]) {
    assert.equal(parseQuoteTotal(value), 1230);
  }
  assert.equal(parseQuoteTotal("0.01"), 1);
  assert.equal(parseQuoteTotal("١٢"), 1200);
  assert.equal(parseQuoteTotal("90071992547409.91"), Number.MAX_SAFE_INTEGER);
  assert.equal(formatQuoteTotal(Number.MAX_SAFE_INTEGER, "en"), "90,071,992,547,409.91");
  assert.equal(formatQuoteTotal(1230, "ar"), "١٢٫٣٠");
});

test("Factory rejects ambiguous or invalid totals and never rounds overflow", () => {
  for (const value of ["", "0", "٠٫٠٠", "-1", "+1", "1e2", "1,25", "١٬٠٠٠", "SAR 1", "1.", ".1", "1.001", "90071992547409.92"]) {
    assert.equal(parseQuoteTotal(value), null, value);
  }
});

test("Factory accepts positive whole units within the safe integer range", () => {
  for (const value of ["500", "٥٠٠", "۵۰۰", " 0500 "]) {
    assert.equal(parseQuoteQuantity(value), 500);
  }
  assert.equal(parseQuoteQuantity("9007199254740991"), Number.MAX_SAFE_INTEGER);
  for (const value of ["", "0", "-1", "2.0", "٢٫٠", "1,000", "1e2", "9007199254740992"]) {
    assert.equal(parseQuoteQuantity(value), null, value);
  }
});
