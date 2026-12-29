// Run with: node --test tests/ven-014-product-details.mjs
import { test } from "node:test";
import { embeddedApp } from "./fixtures/embedded-app.mjs";
import { checkVendorProduct } from "./fixtures/vendor-product-details.mjs";

test("VEN-014 reads one stored product of a vendor", async t => {
  const { admin, db, a, b } = await embeddedApp(t);
  await checkVendorProduct(t, { admin, db, a, b });
});
