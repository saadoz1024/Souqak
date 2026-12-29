// Supplier draft terms through the form and quote service. Run with node --test.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { changeQuote, readQuote } from "../lib/server/quotes.ts";
import { checkForm, formOf, offerOf, totals } from "../lib/supplier-quotes.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

const terms = {
  validUntil: "2099-06-30",
  days: "5-7",
  shipping: "15.50",
  discount: "100",
  notes: "يرجى التغليف بعناية\nالتسليم صباحًا",
};

async function quoteOf(answer) {
  const result = await answer;
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.ok(result.value.quote);
  return result.value.quote;
}

test("supplier quote draft terms", async t => {
  const { admin, db, a } = await embeddedApp(t);
  const supplierRights = ["supplier.quote.read", "supplier.quote.write", "supplier.quote.send"];
  const vendorRights = ["vendor.quote.read", "vendor.quote.request"];
  await admin("INSERT INTO souqak.stores (id, active, kind) VALUES ('terms-mill',true,'supplier')");
  await admin("INSERT INTO souqak.identities (user_id) VALUES ('terms-maker')");
  await admin("INSERT INTO souqak.memberships VALUES ('terms-maker','terms-mill',true,$1)", [supplierRights]);
  await admin("UPDATE souqak.memberships SET permissions = permissions || $2::text[] WHERE user_id = $1 AND merchant_id = 'shop-a'",
    [a.id, vendorRights]);
  await admin(`INSERT INTO directory.profiles (merchant_id, kind, profile, active) VALUES
    ('terms-mill','supplier',$1,true)`, [JSON.stringify({
    id: "terms-supply", name: { ar: "مورد تجريبي", en: "Test supplier" },
    city: { ar: "جدة", en: "Jeddah" }, category: { ar: "منسوجات", en: "Textiles" },
    products: [], rating: 4, minimumHalalas: 0,
  })]);
  await admin("UPDATE directory.profiles SET listed = true, approved_revision = revision WHERE merchant_id = 'terms-mill'");
  await admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en,
    description_ar, description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
    VALUES ('terms-sheet','terms-mill','terms-sheet',true,'ملاءة','Sheet','وصف','Text','home','brand',6000,6000,4,'store',100)`);

  function member(accountId, merchantId, permissions) {
    const identity = { personId: accountId, businessId: merchantId };
    return {
      accountId, merchantId,
      memberships: [{ userId: accountId, merchantId, active: true, permissions }],
      query: (sql, values) => db.query(identity, sql, values),
    };
  }

  const supplier = member("terms-maker", "terms-mill", supplierRights);
  const trader = member(a.id, "shop-a", vendorRights);
  const reopen = id => quoteOf(readQuote(supplier, "supplier", id));

  async function request() {
    const { id } = await quoteOf(changeQuote(trader, "vendor", null, {
      action: "send", key: randomUUID(), supplierId: "terms-supply",
      request: {
        lines: [{ productId: "terms-sheet", quantity: 3 }],
        deliveryAddress: "Test warehouse", notes: "Trader request",
      },
    }));
    return reopen(id);
  }

  function fill(quote, price = "60") {
    const form = formOf(quote, []);
    form.lines[0].price = price;
    form.terms = { ...terms };
    return form;
  }

  async function save(quote, form) {
    assert.deepEqual(checkForm(form, false), {});
    await quoteOf(changeQuote(supplier, "supplier", quote.id, {
      action: "draft", key: randomUUID(), revision: quote.revision, offer: offerOf(form),
    }));
    return reopen(quote.id);
  }

  await t.test("reopens with the date, delivery range, amounts and multiline Arabic notes", async () => {
    const requested = await request();
    const reopened = await save(requested, fill(requested));
    assert.deepEqual(formOf(reopened, []).terms, terms);
    assert.equal(reopened.draft.totalMinor, 9550);
  });

  await t.test("reopens with all terms and no total while the price is missing", async () => {
    const requested = await request();
    const reopened = await save(requested, fill(requested, ""));
    const form = formOf(reopened, []);
    assert.deepEqual(form.terms, terms);
    assert.equal(form.lines[0].price, "");
    assert.equal(reopened.draft.totalMinor, null);
    assert.equal(totals(form).total, null);
  });

  await t.test("updates only the notes and then clears notes and delivery", async () => {
    const requested = await request();
    const first = await save(requested, fill(requested));
    const form = formOf(first, []);
    form.terms.notes = "التسليم مساءً";
    const second = await save(first, form);
    const edited = formOf(second, []);
    assert.deepEqual(edited.terms, { ...terms, notes: "التسليم مساءً" });

    edited.terms.notes = "";
    edited.terms.days = "";
    const cleared = await save(second, edited);
    assert.deepEqual(formOf(cleared, []).terms, { ...terms, notes: "", days: "" });
  });

  await t.test("keeps free shipping distinct from an empty shipping amount", async () => {
    const requested = await request();
    const form = fill(requested);
    form.terms.shipping = "0";
    const free = await save(requested, form);
    const edited = formOf(free, []);
    assert.equal(edited.terms.shipping, "0");
    assert.equal(free.draft.shippingMinor, 0);

    edited.terms.shipping = "";
    const empty = await save(free, edited);
    assert.equal(formOf(empty, []).terms.shipping, "");
    assert.equal(empty.draft.shippingMinor, null);
  });

  await t.test("keeps the saved draft and its terms private and sends no offer", async () => {
    const requested = await request();
    const before = await quoteOf(readQuote(trader, "vendor", requested.id));
    const reopened = await save(requested, fill(requested));
    assert.ok(reopened.draft);
    assert.equal(reopened.draft.sentAt, null);
    assert.deepEqual(reopened.offers, []);
    const after = await quoteOf(readQuote(trader, "vendor", requested.id));
    assert.deepEqual(after.draft, null);
    assert.deepEqual(after.offers, []);
    assert.equal(after.status, "requested");
    assert.deepEqual(after.request, before.request);
    const versions = await admin(
      "SELECT version, sent_at IS NOT NULL AS sent FROM sourcing.versions WHERE quote_id = $1 ORDER BY version",
      [requested.id],
    );
    assert.deepEqual(versions, [{ version: 0, sent: true }, { version: 1, sent: false }]);
  });
});
