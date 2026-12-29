import assert from "node:assert/strict";
import { test } from "node:test";
import {
  changeQuote, checkForm, dayChoices, daysWords, formOf, offerOf, today,
  type Attempt, type Form, type Offer, type Quote, type Terms,
} from "../lib/supplier-quotes.ts";
import { changeQuote as changeQuoteOnServer } from "../lib/server/quotes.ts";
import type { Member } from "../lib/server/request.ts";

const accountId = "supplier-test-member";
const merchantId = "supplier-test-store";
const quoteId = "q-2027-00001";
const key = "00000000-0000-4000-8000-000000000006";
const beforeMidnight = Date.parse("2026-12-31T20:59:59.999Z");
const afterMidnight = Date.parse("2026-12-31T21:00:00.001Z");

function quoteForm(terms: Partial<Terms> = {}): Form {
  return {
    lines: [{ productId: "cup", optionId: null, nameAr: "كوب", nameEn: "Cup", quantity: "2", price: "10" }],
    terms: { validUntil: "2027-01-01", days: "3-5", shipping: "0", discount: "", notes: "", ...terms },
  };
}

const storedOffer: Offer = {
  version: 1, sentAt: null, notes: "",
  lines: [{
    productId: "cup", optionId: null, nameAr: "كوب", nameEn: "Cup",
    quantity: 2, unitPriceMinor: 1000, totalMinor: 2000,
  }],
  validUntil: "2026-12-31", deliveryDaysMin: 3, deliveryDaysMax: 5,
  subtotalMinor: 2000, discountMinor: 0, shippingMinor: 0, totalMinor: 2000,
};

const draftQuote: Quote = {
  id: quoteId, number: "Q-2027-00001", status: "draft", revision: "1", startedBy: "supplier",
  partner: null, createdAt: "2026-12-30T12:00:00Z", closedAt: null, closedBy: null,
  orderId: null, request: null, offers: [], draft: storedOffer,
};

const serverOffer = {
  lines: [{ productId: "cup", quantity: 2, unitPriceMinor: 1000 }],
  currency: "SAR", validUntil: "2027-01-01",
  deliveryDaysMin: 3, deliveryDaysMax: 5, shippingMinor: 0,
};

function member(permissions = ["supplier.quote.read", "supplier.quote.write", "supplier.quote.send"]) {
  const calls: unknown[][] = [];
  const who: Member = {
    accountId, merchantId,
    memberships: [{ userId: accountId, merchantId, active: true, permissions }],
    query: async (_sql, values = []) => {
      calls.push(values);
      return { rows: [{ answer: { outcome: "ok", quote: null } }], rowCount: 1 };
    },
    transaction: () => { throw Error("unexpected transaction"); },
  };
  return { who, calls };
}

const sendOnServer = (who: Member, offer: object) =>
  changeQuoteOnServer(who, "supplier", quoteId, { key, revision: "1", action: "send", offer });

test("today changes at Riyadh midnight while UTC is still on the previous day", () => {
  assert.equal(today(beforeMidnight), "2026-12-31");
  assert.equal(today(afterMidnight), "2027-01-01");
});

test("an offer can be sent on its last day in Riyadh", t => {
  t.mock.method(Date, "now", () => afterMidnight);
  assert.deepEqual(checkForm(quoteForm({ validUntil: "2027-01-01" }), true), {});
});

test("an elapsed last day blocks sending but allows saving a draft", t => {
  const form = quoteForm({ validUntil: "2026-12-31" });
  const clock = t.mock.method(Date, "now", () => beforeMidnight);
  assert.deepEqual(checkForm(form, true), {});
  clock.mock.mockImplementation(() => afterMidnight);
  assert.deepEqual(checkForm(form, true), { validUntil: "in_past" });
  assert.deepEqual(checkForm(form, false), {});
  assert.equal(offerOf(form).validUntil, "2026-12-31");
});

test("reopening an unsent draft keeps its elapsed last day", t => {
  t.mock.method(Date, "now", () => afterMidnight);
  assert.equal(formOf(draftQuote, []).terms.validUntil, "2026-12-31");
});

test("reopening an expired sent offer without a draft clears its last day", t => {
  t.mock.method(Date, "now", () => afterMidnight);
  const expired: Quote = {
    ...draftQuote, status: "expired", draft: null,
    offers: [{ ...storedOffer, sentAt: "2026-12-30T12:30:00Z" }],
  };
  const { terms } = formOf(expired, []);
  assert.equal(terms.validUntil, "");
  assert.equal(terms.days, "3-5");
});

test("every delivery choice passes through the offer and back into the form", () => {
  const ranges = [
    ["1-2", 1, 2], ["3-5", 3, 5], ["5-7", 5, 7],
    ["7-14", 7, 14], ["14-21", 14, 21], ["21-30", 21, 30],
  ] as const;
  assert.deepEqual(dayChoices, ranges.map(([days]) => days));
  for (const [days, min, max] of ranges) {
    const { deliveryDaysMin, deliveryDaysMax } = offerOf(quoteForm({ days }));
    assert.deepEqual([deliveryDaysMin, deliveryDaysMax], [min, max], days);
    const draft = { ...storedOffer, deliveryDaysMin: min, deliveryDaysMax: max };
    assert.equal(formOf({ ...draftQuote, draft }, []).terms.days, days);
  }
});

test("stored delivery ranges outside the choices are preserved", () => {
  for (const [min, max, days] of [[4, 9, "4-9"], [2, 2, "2-2"]] as const) {
    const draft = { ...storedOffer, deliveryDaysMin: min, deliveryDaysMax: max };
    const form = formOf({ ...draftQuote, draft }, []);
    assert.equal(form.terms.days, days);
    const { deliveryDaysMin, deliveryDaysMax } = offerOf(form);
    assert.deepEqual([deliveryDaysMin, deliveryDaysMax], [min, max]);
  }
});

test("the server refuses a delivery maximum below the minimum", async () => {
  const { who, calls } = member();
  assert.deepEqual(await sendOnServer(who, { ...serverOffer, deliveryDaysMin: 6, deliveryDaysMax: 5 }),
    { ok: false, code: "invalid", errors: { deliveryDaysMax: "below_minimum" } });
  assert.equal(calls.length, 0);
});

test("delivery ranges use the Arabic unit for the upper end", () => {
  assert.equal(daysWords(3, 5, "ar"), "3 - 5 أيام");
  assert.equal(daysWords(7, 14, "ar"), "7 - 14 يومًا");
});

const notesAtLimit = "أ".repeat(1000) + "\n" + "ب".repeat(999);
const notesOverLimit = notesAtLimit + "ب";

test("the form accepts 2,000 characters of Arabic notes and rejects 2,001", t => {
  t.mock.method(Date, "now", () => afterMidnight);
  const withSpaces = quoteForm({ notes: "  " + notesAtLimit + "  " });
  assert.deepEqual(checkForm(withSpaces, true), {});
  assert.equal(offerOf(withSpaces).notes, notesAtLimit);
  assert.deepEqual(checkForm(quoteForm({ notes: notesOverLimit }), true), { notes: "too_long" });
});

test("the server accepts 2,000 characters of Arabic notes and preserves the internal newline", async () => {
  const { who, calls } = member();
  const offer = { ...serverOffer, notes: "  " + notesAtLimit + "  " };
  assert.deepEqual(await sendOnServer(who, offer), { ok: true, value: { quote: null } });
  assert.equal(calls.length, 1);
  assert.equal(JSON.parse(calls[0]![6] as string).notes, notesAtLimit);
});

test("the server refuses notes over 2,000 characters or with a control character", async () => {
  const { who, calls } = member();
  assert.deepEqual(await sendOnServer(who, { ...serverOffer, notes: notesOverLimit }),
    { ok: false, code: "invalid", errors: { notes: "too_long" } });
  assert.deepEqual(await sendOnServer(who, { ...serverOffer, notes: "قبل\u0007بعد" }),
    { ok: false, code: "invalid", errors: { notes: "invalid" } });
  assert.equal(calls.length, 0);
});

const attempt: Attempt = { id: quoteId, body: { key, revision: "1", action: "draft", offer: offerOf(quoteForm()) } };

test("the quote client returns the stated refusal for a stale revision or withdrawn permission", async () => {
  for (const [status, error] of [[409, "stale"], [403, "denied"]] as const) {
    assert.deepEqual(await changeQuote(accountId, merchantId, attempt,
      async () => Response.json({ error }, { status })), { ok: false, refusal: error });
  }
});

test("the quote client reports a lost reply as unconfirmed", async () => {
  assert.deepEqual(await changeQuote(accountId, merchantId, attempt, async () => {
    throw new TypeError("reply lost");
  }), { ok: false, refusal: "unconfirmed" });
});

test("the server denies a member without quote write permission before any query", async () => {
  const { who, calls } = member(["supplier.quote.read", "supplier.quote.send"]);
  const save = { key, revision: "1", action: "draft", offer: serverOffer };
  assert.deepEqual(await changeQuoteOnServer(who, "supplier", quoteId, save), { ok: false, code: "denied" });
  assert.deepEqual(await sendOnServer(who, serverOffer), { ok: false, code: "denied" });
  assert.equal(calls.length, 0);
});
