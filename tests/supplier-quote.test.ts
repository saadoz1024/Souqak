import assert from "node:assert/strict";
import { test } from "node:test";
import { createSupplierQuoteCalculator } from "../lib/server/supplier-quote.ts";

const scope = {
  accountId: "synthetic-supplier",
  merchantId: "synthetic-merchant",
  quoteId: "synthetic-quote",
};

function fixture() {
  return {
    selection: { ...scope, accountActive: true, membershipVersion: "v1" },
    grant: {
      accountId: scope.accountId,
      merchantId: scope.merchantId,
      area: "supplier",
      active: true,
      membershipVersion: "v1",
      permission: "supplier.quote.calculate",
    },
    quote: {
      ...scope,
      source: "synthetic",
      lines: [
        { ...scope, id: "line-a", quantity: 3, unitPriceHalalas: 125,
          quantityEditable: true, unitPriceEditable: true },
        { ...scope, id: "line-b", quantity: 2, unitPriceHalalas: 11,
          quantityEditable: false, unitPriceEditable: false },
      ],
    },
  };
}

const empty = { edits: [] };
const denied = { status: "denied" };
const invalid = { status: "invalid" };
const overflow = { status: "overflow" };

test("calculates every scoped line and sums exact integer SAR halalas", () => {
  const calculate = createSupplierQuoteCalculator(fixture);
  assert.deepEqual(calculate(empty), {
    status: "calculated",
    lines: [
      { id: "line-a", quantity: 3, unitPriceHalalas: 125, lineTotalHalalas: 375 },
      { id: "line-b", quantity: 2, unitPriceHalalas: 11, lineTotalHalalas: 22 },
    ],
    totalHalalas: 397,
  });
});

test("applies only explicitly editable values and leaves the source and request untouched", () => {
  const current = fixture();
  for (const line of current.quote.lines) Object.freeze(line);
  Object.freeze(current.quote.lines);
  Object.freeze(current.quote);
  const edit = Object.freeze({ lineId: "line-a", quantity: 4, unitPriceHalalas: 103 });
  const calculate = createSupplierQuoteCalculator(() => current);
  assert.deepEqual(calculate(Object.freeze({ edits: Object.freeze([edit]) })), {
    status: "calculated",
    lines: [
      { id: "line-a", quantity: 4, unitPriceHalalas: 103, lineTotalHalalas: 412 },
      { id: "line-b", quantity: 2, unitPriceHalalas: 11, lineTotalHalalas: 22 },
    ],
    totalHalalas: 434,
  });
  assert.deepEqual(calculate(empty), createSupplierQuoteCalculator(fixture)(empty));
  for (const values of [{ quantity: 4 }, { unitPriceHalalas: 103 }]) {
    assert.deepEqual(calculate({ edits: [{ lineId: "line-b", ...values }] }), denied);
  }
});

test("flags a missing price and accepts an explicitly entered zero", () => {
  const current = fixture();
  const [line] = current.quote.lines;
  current.quote.lines = [line];
  const calculate = createSupplierQuoteCalculator(() => ({
    ...current,
    quote: { ...current.quote, lines: [{ ...line, unitPriceHalalas: null }] },
  }));
  assert.deepEqual(calculate(empty), { status: "missing-price" });
  assert.deepEqual(calculate({ edits: [{ lineId: line.id, unitPriceHalalas: 0 }] }), {
    status: "calculated",
    lines: [{ id: line.id, quantity: 3, unitPriceHalalas: 0, lineTotalHalalas: 0 }],
    totalHalalas: 0,
  });
});

test("accepts the largest safe line and aggregate, including an explicit zero line", () => {
  const current = fixture();
  const [first, second] = current.quote.lines;
  first.quantity = Number.MAX_SAFE_INTEGER;
  first.unitPriceHalalas = 1;
  second.unitPriceHalalas = 0;
  const calculate = createSupplierQuoteCalculator(() => current);
  const expected = {
    status: "calculated",
    lines: [
      { id: first.id, quantity: Number.MAX_SAFE_INTEGER, unitPriceHalalas: 1,
        lineTotalHalalas: Number.MAX_SAFE_INTEGER },
      { id: second.id, quantity: 2, unitPriceHalalas: 0, lineTotalHalalas: 0 },
    ],
    totalHalalas: Number.MAX_SAFE_INTEGER,
  };
  assert.deepEqual(calculate(empty), expected);
  first.quantity = 1;
  first.unitPriceHalalas = Number.MAX_SAFE_INTEGER;
  assert.deepEqual(calculate(empty), {
    ...expected, lines: [{ ...expected.lines[0], quantity: 1, unitPriceHalalas: Number.MAX_SAFE_INTEGER },
      expected.lines[1]],
  });
});

test("rejects line and aggregate overflow independently", () => {
  const current = fixture();
  const calculate = createSupplierQuoteCalculator(() => current);
  current.quote.lines[0].unitPriceHalalas = Number.MAX_SAFE_INTEGER;
  assert.deepEqual(calculate(empty), overflow);
  current.quote.lines[0].quantity = 1;
  assert.deepEqual(calculate(empty), overflow);
});

test("rejects unsafe or ambiguous quantities and prices without coercion", () => {
  const calculate = createSupplierQuoteCalculator(fixture);
  const badNumbers = [-0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, "1", 1n, null, undefined];
  for (const number of badNumbers) {
    assert.deepEqual(calculate({ edits: [{ lineId: "line-a", quantity: number }] }), invalid);
    assert.deepEqual(calculate({ edits: [{ lineId: "line-a", unitPriceHalalas: number }] }), invalid);
  }
  assert.deepEqual(calculate({ edits: [{ lineId: "line-a", quantity: 0 }] }), invalid);
});

test("rejects malformed edits, duplicate line edits, client totals and scope fields", () => {
  const calculate = createSupplierQuoteCalculator(fixture);
  const validEdit = { lineId: "line-a", quantity: 2 };
  const inheritedEdit = Object.create(validEdit);
  const forged = [
    null, [], {}, { edits: null }, { edits: Array(1) },
    { edits: [null] }, { edits: [{}] }, { edits: [{ lineId: "line-a" }] },
    { edits: [{ lineId: " line-a ", quantity: 2 }] }, { edits: [inheritedEdit] },
    { edits: [{ lineId: "line-a", get quantity() { throw Error("accessor"); } }] },
    { edits: [validEdit, validEdit] },
    { edits: [{ ...validEdit, lineTotalHalalas: 1 }] },
    { edits: [{ ...validEdit, merchantId: scope.merchantId }] },
    { edits: [], quoteId: scope.quoteId },
    { edits: [], totalHalalas: 1 },
    { edits: [], permission: "supplier.quote.calculate" },
  ];
  for (const input of forged) assert.deepEqual(calculate(input), invalid);
  assert.deepEqual(calculate({ edits: [{ ...validEdit, lineId: "other-line" }] }), denied);
});

test("defaults to denied and ignores caller-supplied authority", () => {
  const current = fixture();
  const calculate = createSupplierQuoteCalculator(() => null);
  assert.deepEqual(calculate(empty), denied);
  assert.deepEqual(calculate({ edits: [], ...current }), denied);
  assert.deepEqual(
    createSupplierQuoteCalculator(() => { throw Error("private source details"); })(empty),
    denied,
  );
});

test("requires an active supplier grant for the current account and merchant", () => {
  const current = fixture();
  for (const override of [
    { active: false }, { area: "vendor" }, { area: "admin" },
    { permission: "demo.supplier.quotes.list" }, { permission: undefined },
    { accountId: "other-account" }, { merchantId: "other-merchant" },
  ]) {
    const calculate = createSupplierQuoteCalculator(() => ({
      ...current, grant: { ...current.grant, ...override },
    }));
    assert.deepEqual(calculate(empty), denied);
  }
});

test("rechecks current authority on each calculation, including revocation and stale membership", () => {
  const current = fixture();
  const calculate = createSupplierQuoteCalculator(() => current);
  assert.equal(calculate(empty).status, "calculated");
  current.selection.accountActive = false;
  assert.deepEqual(calculate(empty), denied);
  current.selection.accountActive = true;
  current.grant.active = false;
  assert.deepEqual(calculate(empty), denied);
  current.grant.active = true;
  current.grant.membershipVersion = "v2";
  assert.deepEqual(calculate(empty), denied);
});

test("denies wrong, live, missing or ambiguous quote sources uniformly", () => {
  const current = fixture();
  const [first, second] = current.quote.lines;
  for (const quote of [
    null,
    { ...current.quote, accountId: "other-account" },
    { ...current.quote, merchantId: "other-merchant" },
    { ...current.quote, quoteId: "other-quote" },
    { ...current.quote, source: "live" },
    { ...current.quote, lines: [] },
    { ...current.quote, lines: [first, first] },
    { ...current.quote, lines: [first, { ...second, merchantId: "other-merchant" }] },
    { ...current.quote, lines: [first, { ...second, accountId: "other-account" }] },
    { ...current.quote, lines: [first, { ...second, quoteId: "other-quote" }] },
  ]) {
    assert.deepEqual(createSupplierQuoteCalculator(() => ({ ...current, quote }))(empty), denied);
  }
});

test("rejects malformed source amounts and denies malformed source edit grants", () => {
  const current = fixture();
  const [line] = current.quote.lines;
  for (const values of [{ quantity: 0 }, { quantity: 2.5 }, { unitPriceHalalas: "125" }]) {
    const calculate = createSupplierQuoteCalculator(() => ({
      ...current, quote: { ...current.quote, lines: [{ ...line, ...values }] },
    }));
    assert.deepEqual(calculate(empty), invalid);
  }
  const calculate = createSupplierQuoteCalculator(() => ({
    ...current, quote: { ...current.quote, lines: [{ ...line, unitPriceEditable: "true" }] },
  }));
  assert.deepEqual(calculate({ edits: [{ lineId: line.id, unitPriceHalalas: 1 }] }), denied);
});

const missingPrice = { status: "missing-price" };

for (const unpricedFirst of [false, true]) {
  const position = unpricedFirst ? "first" : "last";

  test("requires a price before multiplying a line when the unpriced line is " + position, () => {
    const current = fixture();
    const [priced, unpriced] = current.quote.lines;
    priced.quantity = 2;
    priced.unitPriceHalalas = Number.MAX_SAFE_INTEGER;
    const missing = { ...unpriced, unitPriceHalalas: undefined };
    const lines = unpricedFirst ? [missing, priced] : [priced, missing];
    const calculate = createSupplierQuoteCalculator(() => ({
      ...current, quote: { ...current.quote, lines },
    }));
    assert.deepEqual(calculate(empty), missingPrice);
  });

  test("requires a price before adding lines when the unpriced line is " + position, () => {
    const current = fixture();
    const [maximum, one] = current.quote.lines;
    maximum.quantity = 1;
    maximum.unitPriceHalalas = Number.MAX_SAFE_INTEGER;
    one.quantity = 1;
    one.unitPriceHalalas = 1;
    const missing = { ...one, id: "line-c", unitPriceHalalas: null };
    const lines = unpricedFirst ? [missing, maximum, one] : [maximum, one, missing];
    const calculate = createSupplierQuoteCalculator(() => ({
      ...current, quote: { ...current.quote, lines },
    }));
    assert.deepEqual(calculate(empty), missingPrice);
  });
}

test("calculates after an edit prices the last line at zero and rejects a sum overflow at one", () => {
  const current = fixture();
  const [unpriced, maximum] = current.quote.lines;
  unpriced.quantity = 1;
  maximum.quantity = 1;
  maximum.unitPriceHalalas = Number.MAX_SAFE_INTEGER;
  const calculate = createSupplierQuoteCalculator(() => ({
    ...current, quote: { ...current.quote, lines: [maximum, { ...unpriced, unitPriceHalalas: null }] },
  }));
  assert.deepEqual(calculate(empty), missingPrice);
  assert.deepEqual(calculate({ edits: [{ lineId: unpriced.id, unitPriceHalalas: 0 }] }), {
    status: "calculated",
    lines: [
      { id: maximum.id, quantity: 1, unitPriceHalalas: Number.MAX_SAFE_INTEGER,
        lineTotalHalalas: Number.MAX_SAFE_INTEGER },
      { id: unpriced.id, quantity: 1, unitPriceHalalas: 0, lineTotalHalalas: 0 },
    ],
    totalHalalas: Number.MAX_SAFE_INTEGER,
  });
  assert.deepEqual(calculate({ edits: [{ lineId: unpriced.id, unitPriceHalalas: 1 }] }), overflow);
});

test("rejects line overflow when an edit prices the last unpriced line", () => {
  const current = fixture();
  const [line] = current.quote.lines;
  const calculate = createSupplierQuoteCalculator(() => ({
    ...current, quote: { ...current.quote, lines: [{ ...line, quantity: 2, unitPriceHalalas: null }] },
  }));
  assert.deepEqual(calculate(empty), missingPrice);
  assert.deepEqual(
    calculate({ edits: [{ lineId: line.id, unitPriceHalalas: Number.MAX_SAFE_INTEGER }] }),
    overflow,
  );
});

test("rejects invalid or unauthorized edits before reporting a missing price", () => {
  const current = fixture();
  const [unpriced, locked] = current.quote.lines;
  const calculate = createSupplierQuoteCalculator(() => ({
    ...current, quote: { ...current.quote, lines: [{ ...unpriced, unitPriceHalalas: null }, locked] },
  }));
  assert.deepEqual(calculate({ edits: [{ lineId: unpriced.id, quantity: 0 }] }), invalid);
  assert.deepEqual(calculate({ edits: [{ lineId: locked.id, unitPriceHalalas: 0 }] }), denied);
  assert.deepEqual(calculate({ edits: [{ lineId: "other-line", quantity: 1 }] }), denied);
  current.grant.active = false;
  assert.deepEqual(calculate(empty), denied);
});

test("rejects an invalid source amount before an earlier missing price", () => {
  const current = fixture();
  const [unpriced, invalidLine] = current.quote.lines;
  const calculate = createSupplierQuoteCalculator(() => ({
    ...current,
    quote: { ...current.quote, lines: [
      { ...unpriced, unitPriceHalalas: null }, { ...invalidLine, quantity: 0 },
    ] },
  }));
  assert.deepEqual(calculate(empty), invalid);
});
