import assert from "node:assert/strict";
import { test } from "node:test";
import { formatSupplierAmount } from "../components/dashboards/supplier-home-amount.ts";

test("Supplier Home amounts preserve both halalas at the safe integer limit", () => {
  for (const [lang, currency] of [["ar", "ر.س"], ["en", "SAR"]] as const) {
    for (const [halalas, sar] of [
      [9_007_199_254_740_991, "90,071,992,547,409.91"],
      [21_600, "216"],
      [450, "4.5"],
      [0, "0"],
    ] as const) {
      assert.equal(formatSupplierAmount(halalas, lang), `${sar} ${currency}`);
    }
  }
});
