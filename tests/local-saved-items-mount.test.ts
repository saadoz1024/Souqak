import assert from "node:assert/strict";
import test from "node:test";
import { createLocalSavedItemsMount } from "../lib/server/local-saved-items-mount.ts";

const origin = "http://127.0.0.1:4381";
const headers = new Headers({ host: "127.0.0.1:4381" });

test("the account mount stays hidden unless enabled on the loopback review origin", async () => {
  const binding = {
    origin,
    auth: { resolve: () => assert.fail("unexpected session lookup") },
    permits: () => assert.fail("unexpected permission check"),
    poolForAccount: () => assert.fail("unexpected account connection"),
  };
  assert.deepEqual(await createLocalSavedItemsMount(binding)(headers, "fixture"), { status: "hidden" });
  const load = createLocalSavedItemsMount({ ...binding, enabled: true });
  assert.deepEqual(await load(new Headers({ host: "example.invalid" }), "fixture"), { status: "hidden" });
  assert.deepEqual(await load(headers, null), { status: "denied" });
});

test("the account mount distinguishes saved rows, an empty account, revocation and read failure", async () => {
  let allowed = true;
  let outage = false;
  const load = createLocalSavedItemsMount({
    enabled: true,
    origin,
    auth: {
      resolve: session => session === "fixture-a" || session === "fixture-b"
        ? { accountId: session, expiresAt: Number.MAX_SAFE_INTEGER }
        : null,
    },
    permits: (_account, permission) => allowed && permission === "shopper.basket.own",
    poolForAccount: account => ({
      async connect() {
        if (outage) throw new Error("Synthetic database failure");
        return {
          async query(sql) {
            if (sql.includes("shopper_id()")) return { rows: [{ id: account }] };
            if (!sql.includes("shopper_baskets") || account === "fixture-b") return { rows: [] };
            return { rows: [
              { slug: "saved", quantity: null, saved: true, product_id: "old", merchant_id: "shop", price: null },
              { slug: "cart", quantity: 1, saved: false, product_id: "other", merchant_id: "shop", price: "250" },
            ] };
          },
          release() {},
        };
      },
    }),
  });
  assert.deepEqual(await load(headers, "fixture-a"), {
    status: "ready",
    items: [{ slug: "saved", selection: { productId: "old", merchantId: "shop" }, priceHalalas: null }],
  });
  assert.deepEqual(await load(headers, "fixture-b"), { status: "empty" });
  allowed = false;
  assert.deepEqual(await load(headers, "fixture-a"), { status: "denied" });
  allowed = true;
  outage = true;
  assert.deepEqual(await load(headers, "fixture-a"), { status: "error" });
});
