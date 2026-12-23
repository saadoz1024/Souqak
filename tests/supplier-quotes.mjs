// S002 to S007 on embedded PostgreSQL: what the pages read and send. Run with: node --test tests/supplier-quotes.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { changeQuote as change, listProducts, listQuotes, listTraders } from "../lib/server/quotes.ts";
import { amountText, askedStates, changeQuote, checkForm, countOf, formOf, lineOf, minorOf, months, offerOf, quotesAddress, readQuotes, readTraders, statuses, tabNames, tabOf, tabs, today, totals } from "../lib/supplier-quotes.ts";
import { addSuppliers } from "./fixtures/supplier-people.mjs";
import { openTestPeople } from "./fixtures/test-people.mjs";

const asked = given => new URLSearchParams(given);
const terms = { validUntil: today(Date.now() + 5 * 86_400_000), days: "5-7", shipping: "١٥٫٥", discount: "10", notes: " شكرًا " };

test("the supplier's quotes", async t => {
  const home = await openTestPeople();
  t.after(() => home.close());
  const world = await addSuppliers(home), quotes = await world.addQuotes();
  const seller = world.member("supplier", "sup-one"), writer = world.member("supplierWriter", "sup-one");
  const send = (member, id, body) => change(member, "supplier", id, { key: randomUUID(), ...body });
  const products = (await listProducts(seller, "supplier", null, asked({ size: "50" }))).value.products;

  await t.test("the four tabs together hold every quote once, with the counts of the server", async () => {
    const all = (await listQuotes(seller, "supplier", asked({ size: "1" }))).value;
    let sum = 0;
    for (const tab of tabNames) {
      const { total, counts } = (await listQuotes(seller, "supplier", asked({ status: askedStates({ tab, status: "" }) }))).value;
      assert.equal(total, tabs[tab].holds.reduce((n, one) => n + (counts[one] ?? 0), 0));
      sum += total;
    }
    assert.equal(sum, all.total);
    assert.deepEqual([all.counts.requested, all.counts.offered, all.counts.expired, all.counts.declined, all.counts.draft, all.counts.accepted], [14, 1, 1, 1, 1, 12]);
    assert.deepEqual([...statuses].sort(), tabNames.flatMap(tab => tabs[tab].holds).sort());
    const month = (await listQuotes(seller, "supplier", asked({ month: months()[0] }))).value;
    assert.equal(month.total, all.total);
  });

  await t.test("a request becomes an offer with the form's own content", async () => {
    const id = await world.quote("requested", 3), before = await world.readQuote(id), form = formOf(before, products);
    assert.deepEqual(form.lines.map(line => [line.productId, line.quantity, line.price, line.available, line.minimum]), [["oak-chair", "12", "240", 420, 10], ["linen-sheet", "30", "90.50", 20, 1]]);
    const filled = { lines: [{ ...form.lines[0], price: "199.99" }, form.lines[1]], terms };
    assert.deepEqual(checkForm(filled, true), {});
    const answer = await send(seller, id, { action: "send", revision: before.revision, offer: offerOf(filled) });
    assert.ok(answer.ok, JSON.stringify(answer));
    const [offer] = answer.value.quote.offers, sum = totals(filled);
    assert.deepEqual([offer.subtotalMinor, offer.discountMinor, offer.shippingMinor, offer.totalMinor], [sum.subtotal, sum.discount, sum.shipping, sum.total]);
    assert.deepEqual([offer.deliveryDaysMin, offer.deliveryDaysMax, offer.notes, answer.value.quote.status], [5, 7, "شكرًا", "offered"]);
    // What was sent fills the form again.
    assert.deepEqual(formOf(answer.value.quote, products).terms, { validUntil: terms.validUntil, days: "5-7", shipping: "15.50", discount: "10", notes: "شكرًا" });
  });

  await t.test("a draft without prices is saved, continued and deleted", async () => {
    const chair = lineOf(products.find(({ id }) => id === "oak-chair")), form = { lines: [{ ...chair, price: "" }], terms: { validUntil: "", days: "", shipping: "", discount: "", notes: "" } };
    assert.equal(chair.quantity, "10", "it starts with the minimum");
    assert.deepEqual(checkForm(form, false), {});
    assert.deepEqual(Object.keys(checkForm(form, true)).sort(), ["deliveryDaysMin", "lines.0.unitPriceMinor", "shippingMinor", "validUntil"]);
    const made = await send(writer, null, { action: "draft", traderId: "trader-2", offer: offerOf(form) });
    assert.ok(made.ok, JSON.stringify(made));
    const { quote } = made.value;
    assert.equal(formOf(quote, products).lines[0].price, "");
    assert.equal((await send(writer, quote.id, { action: "send", revision: quote.revision, offer: offerOf({ lines: [chair], terms }) })).code, "denied");
    const gone = await send(writer, quote.id, { action: "delete", revision: quote.revision });
    assert.deepEqual([gone.ok, gone.value.quote], [true, null]);
  });

  await t.test("a product with options is offered by its option", async () => {
    const lamp = products.find(({ id }) => id === "lamp-02");
    assert.equal(lamp.options.length, 2);
    const lines = lamp.options.map(option => lineOf(lamp, option));
    assert.deepEqual(lines.map(line => [line.price, line.optionEn]), [["300", "S"], ["400", "M"]]);
    const answer = await send(seller, null, { action: "send", traderId: "trader-1", offer: offerOf({ lines, terms }) });
    assert.ok(answer.ok, JSON.stringify(answer));
    assert.deepEqual(answer.value.quote.offers[0].lines.map(line => line.optionId), lamp.options.map(({ id }) => id));
    const bare = await send(seller, null, { action: "send", traderId: "trader-1", offer: offerOf({ lines: [lineOf(lamp)], terms }) });
    assert.deepEqual(bare.errors, { "lines.0.optionId": "required" });
  });

  await t.test("only traders that asked before, and nothing without the right", async () => {
    const { traders, total } = (await listTraders(seller, asked({ size: "12" }))).value;
    assert.deepEqual([traders.length, total], [12, 14]);
    assert.equal((await listTraders(world.member("supplierEmpty", "sup-empty"), asked({}))).value.total, 0);
    assert.equal((await send(seller, null, { action: "send", traderId: "test-one", offer: offerOf({ lines: [lineOf(products[0])], terms }) })).errors.traderId, "not_found");
    const reader = world.member("supplierWithout", "sup-one");
    assert.equal((await listQuotes(reader, "supplier", asked({}))).ok, true);
    assert.equal((await listTraders(reader, asked({}))).code, "denied");
    assert.equal((await send(reader, quotes.requested, { action: "decline", revision: "1" })).code, "denied");
    assert.equal((await listQuotes(world.member("supplierReads", "sup-one"), "supplier", asked({}))).code, "denied");
  });
});

test("amounts, addresses and lost answers", async () => {
  assert.deepEqual(["24.5", "٢٤٫٥٠", "1,250", "0", "", "24.505", "-1", "x"].map(minorOf), [2450, 2450, 125000, 0, null, null, null, null]);
  assert.deepEqual([2450, 2400, 5, null].map(amountText), ["24.50", "24", "0.05", ""]);
  assert.deepEqual(["1", "٣٠", "0", "1.5", "1000000", "1000001"].map(countOf), [1, 30, null, null, 1000000, null]);
  assert.deepEqual(months(Date.UTC(2026, 0, 31, 22)).slice(0, 3), ["2026-02", "2026-01", "2025-12"]);
  const line = { productId: "a", optionId: null, quantity: "2", price: "5" }, form = (more) => ({ lines: [line], terms: { ...terms, ...more } });
  assert.deepEqual(checkForm(form({ discount: "10.01" }), true), { discountMinor: "above_subtotal" });
  assert.deepEqual(checkForm(form({ validUntil: "2020-01-01" }), true), { validUntil: "in_past" });
  assert.deepEqual(checkForm({ lines: [], terms }, false), { lines: "required" });

  const read = text => readQuotes(asked(text));
  assert.deepEqual(read("tab=x&status=flying&month=2026-13&page=0&size=7&quote=../x"), { search: "", tab: "new", status: "", month: "", page: "1", size: "10", quote: "" });
  assert.equal(read("tab=new&status=accepted").tab, "done");
  for (const status of statuses) assert.equal(read(quotesAddress("s", read(""), { tab: tabOf(status), status }).split("?")[1]).status, status);
  assert.equal(quotesAddress("s", read("page=3&tab=done"), { page: "3", quote: "q-2026-00001" }), "/supplier/quotes?store=s&tab=done&page=3&quote=q-2026-00001");

  const reply = (status, body) => async () => new Response(body, { status }), step = { id: "q-2026-00001", body: { action: "draft", key: "k", revision: "1" } };
  const refusal = async (send, attempt = step) => (await changeQuote("me", "s", attempt, send)).refusal;
  assert.equal(await refusal(async () => { throw Error("offline"); }), "unconfirmed");
  assert.equal(await refusal(reply(502, "<html>")), "unconfirmed");
  assert.equal(await refusal(reply(200, "<html>")), "unconfirmed", "the sign-in page of a hotel is no answer");
  assert.equal(await refusal(reply(200, '{"result":{"quote":{"id":"q-2026-00002","status":"draft"}}}')), "unconfirmed", "another quote is no answer");
  assert.equal(await refusal(reply(409, '{"error":"stale","revision":"2"}')), "stale");
  assert.equal(await refusal(reply(503, '{"error":"unavailable"}')), "failed");
  assert.deepEqual((await changeQuote("me", "s", step, reply(400, '{"error":"invalid","fields":{"validUntil":"in_past"}}'))).fields, { validUntil: "in_past" });
  assert.equal((await changeQuote("me", "s", { ...step, body: { ...step.body, action: "delete" } }, reply(200, '{"result":{"quote":null}}'))).ok, true);
  assert.equal(await readTraders("me", "s", "", 1, reply(200, "<html>")), null);
  assert.equal(await readTraders("me", "s", "", 1, reply(409, '{"error":"other_account"}')), "other_account");
});
