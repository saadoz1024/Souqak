// Coupons on embedded PostgreSQL. Run with: node --test tests/coupons.mjs
// Two people taking the last use at the same moment need real connections: tests/coupons-native.mjs.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { pageinspect } from "@electric-sql/pglite/contrib/pageinspect";
import * as server from "../lib/server/coupons.ts";
import { open } from "./fixtures/coupons-reviews.mjs";

const all = ["vendor.coupon.read", "vendor.coupon.write", "vendor.coupon.publish"];
const people = {
  owner: { "shop-a": all }, writer: { "shop-a": ["vendor.coupon.read", "vendor.coupon.write"] },
  reader: { "shop-a": ["vendor.coupon.read"] }, other: { "shop-b": all }, sara: {}, omar: {},
};
// The server's `Result` in the words of the database, so one check reads both alike.
const flat = call => async (...args) => {
  const result = await call(...args);
  if (result.ok) return { outcome: "ok", ...result.value };
  const { ok, code, errors, ...rest } = result;
  return { outcome: code, ...(errors && { fields: errors }), ...rest };
};
const [changeCoupon, checkCoupon, createCoupon, listCoupons, listCouponUses, readCoupon] = [
  server.changeCoupon, server.checkCoupon, server.createCoupon, server.listCoupons, server.listCouponUses,
  server.readCoupon].map(flat);
// Runs today, whenever today is.
const form = {
  name: "عرض الربيع", code: "SPRING", kind: "percent", value: 20, currency: "SAR",
  startsOn: "2026-01-01", endsOn: "2099-12-31",
};
const noon = "2027-03-10T09:00:00Z";
const lines = (...items) => JSON.stringify(items.map(([productId, amountMinor], n) =>
  ({ line: String(n + 1), productId, amountMinor })));

test("coupons", async t => {
  const pglite = new PGlite({ extensions: { pageinspect } });
  const { admin, guest, person, member } = await open(t, pglite, people);
  // Called by full name below: the clean-up after each request resets the search path.
  await admin("CREATE EXTENSION pageinspect SCHEMA public");

  // What the orders piece will do: its own function, run by the owner, calls ours inside its transaction.
  await pglite.exec(`SET ROLE sq_owner;
    CREATE TABLE souqak.test_orders (id text PRIMARY KEY, answer jsonb);
    CREATE FUNCTION souqak.place_test_order(new_order text, code text, lines jsonb, moment timestamptz)
    RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    DECLARE
        answer jsonb := CASE WHEN moment IS NULL THEN souqak.use_coupon(new_order, code, lines)
            ELSE souqak.use_coupon_at(new_order, code, lines, moment) END;
    BEGIN
        INSERT INTO souqak.test_orders VALUES (new_order, answer) ON CONFLICT DO NOTHING;
        RETURN answer;
    END $$;
    GRANT EXECUTE ON FUNCTION souqak.place_test_order(text,text,jsonb,timestamptz) TO sq_app;
    RESET ROLE`);

  let made = 0;
  async function coupon(code, fields = {}) {
    const row = {
      id: `c-${++made}`, merchant_id: "shop-a", name: "Offer", code, kind: "percent", value: 20, currency: "SAR",
      minimum_minor: null, use_limit: null, person_limit: null, every_product: true,
      starts_on: "2027-03-01", ends_on: "2027-03-31", state: "active", ...fields,
    };
    await admin(`INSERT INTO souqak.coupons SELECT * FROM jsonb_populate_record(NULL::souqak.coupons,
      $1::jsonb || '{"revision":1,"created_at":"2027-01-01"}')`, [JSON.stringify(row)]);
    return row.id;
  }
  let orders = 0;
  const order = () => `order-${++orders}`;
  async function use(name, id, code, basket, moment = noon) {
    const { rows } = await person(name).query("SELECT souqak.place_test_order($1,$2,$3::jsonb,$4::timestamptz) AS answer",
      [id, code, basket, moment]);
    return rows[0].answer;
  }
  const outcome = async (...args) => (await use(...args)).outcome;
  const uses = async id => (await admin("SELECT order_id, released_at IS NOT NULL AS released FROM souqak.coupon_uses "
    + "WHERE coupon_id=$1 ORDER BY id", [id])).map(row => row.order_id + (row.released ? " released" : ""));

  await t.test("the discount per line equals a separate calculation, for many random baskets", async () => {
    // Written again from the rule in words, with BigInt and without a line of the SQL.
    function expected(kind, value, amounts) {
      const total = amounts.reduce((sum, amount) => sum + amount, 0n);
      const discount = kind === "percent" ? (total * value * 2n + 100n) / 200n : value < total ? value : total;
      if (total === 0n) return amounts.map(() => 0n);
      const parts = amounts.map((amount, at) =>
        ({ at, whole: discount * amount / total, rest: discount * amount % total }));
      let left = discount - parts.reduce((sum, part) => sum + part.whole, 0n);
      for (const part of parts.toSorted((x, y) => (x.rest === y.rest ? x.at - y.at : x.rest > y.rest ? -1 : 1)))
        if (left > 0n) { part.whole++; left--; }
      return parts.map(part => part.whole);
    }
    // A fixed series, so that a failure can be repeated.
    let seed = 20261223;
    const random = below => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return Math.floor((seed / 2 ** 32) * below);
    };
    const limits = [3, 100, 5000, 1e7, 9007199254740991 / 12];
    const cases = [
      ["percent", 50n, [1n]], ["percent", 49n, [1n]], ["percent", 100n, [7n, 0n, 3n]], ["percent", 33n, [1n, 1n, 1n]],
      ["amount", 1n, [1n, 1n, 1n]], ["amount", 500n, [100n, 200n]], ["amount", 5n, [0n, 0n]],
      ["amount", 9007199254740991n, [9007199254740990n, 1n]], ["percent", 99n, [9007199254740991n]],
    ];
    while (cases.length < 2000) {
      const kind = random(2) ? "percent" : "amount";
      const limit = limits[random(limits.length)];
      cases.push([kind, BigInt(1 + random(kind === "percent" ? 100 : limit * 2)),
        Array.from({ length: 1 + random(12) }, () => BigInt(random(limit)))]);
    }
    const rows = await admin(`SELECT souqak.coupon_shares(x->>0, (x->>1)::bigint,
        ARRAY(SELECT a::bigint FROM jsonb_array_elements_text(x->2) WITH ORDINALITY AS a(a, n) ORDER BY n))::text[] AS shares
      FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS y(x, n) ORDER BY n`,
      [JSON.stringify(cases, (_, value) => typeof value === "bigint" ? String(value) : value)]);
    assert.equal(rows.length, cases.length);
    cases.forEach(([kind, value, amounts], at) => {
      const shares = rows[at].shares.map(BigInt);
      const label = `${kind} ${value} of ${amounts}`;
      assert.deepEqual(shares, expected(kind, value, amounts), label);
      assert.ok(shares.every((share, n) => share >= 0n && share <= amounts[n]), label);
    });
  });

  await t.test("a code is read the same way however it is typed", async () => {
    const typed = { "save20": "SAVE20", "  Save20 ": "SAVE20", "ＳＡＶＥ２０": "SAVE20", "save٢٠": "SAVE20",
      "SAVE۲۰": "SAVE20", "\u200fsave20\u200e": "SAVE20", "\u202b SAVE20 \u202c": "SAVE20", "$gkt$": "$GKT$",
      "ab": null, "": null, "SAVE 20": null, "خصم٢٠": null, "SAVE20'": null, ["X".repeat(31)]: null };
    for (const [text, code] of Object.entries(typed))
      assert.deepEqual(await admin("SELECT souqak.coupon_code($1) AS code", [text]), [{ code }], JSON.stringify(text));
  });

  await t.test("an order gets the discount per line, and the same order again gets the same answer", async () => {
    const id = await coupon("SAVE20");
    const first = order();
    const answer = await use("sara", first, " save٢٠", lines(["p-1", 2100], ["q-1", 5000], ["p-2", 999]));
    assert.deepEqual(answer, {
      outcome: "ok", discountMinor: 620, currency: "SAR",
      lines: [{ line: "1", discountMinor: 420 }, { line: "2", discountMinor: 0 }, { line: "3", discountMinor: 200 }],
      coupons: [{ id, merchantId: "shop-a", code: "SAVE20", kind: "percent", value: 20, discountMinor: 620 }],
    });
    // The coupon changes and ends. The order keeps what it got.
    await admin("UPDATE souqak.coupons SET value=50, state='stopped' WHERE id=$1", [id]);
    assert.deepEqual(await use("sara", first, "SAVE20", lines(["p-1", 2100], ["q-1", 5000], ["p-2", 999])), answer);
    assert.deepEqual(await uses(id), [first]);
    // One order never has a second code, and no other person can ask for it.
    await coupon("OTHER");
    assert.equal(await outcome("sara", first, "OTHER", lines(["p-1", 2100])), "invalid");
    assert.equal(await outcome("omar", first, "SAVE20", lines(["p-1", 2100])), "invalid");
    assert.deepEqual(await uses(id), [first]);
  });

  await t.test("two stores with one code: each coupon counts once, for its own lines", async () => {
    const [a, b] = [await coupon("BOTH", { value: 10 }), await coupon("BOTH", { merchant_id: "shop-b", kind: "amount", value: 700 })];
    const both = await use("sara", order(), "BOTH", lines(["q-1", 5000], ["p-1", 2100]));
    assert.deepEqual(both.lines, [{ line: "1", discountMinor: 700 }, { line: "2", discountMinor: 210 }]);
    assert.equal(both.discountMinor, 910);
    assert.deepEqual(both.coupons.map(c => [c.id, c.merchantId, c.discountMinor]), [[a, "shop-a", 210], [b, "shop-b", 700]]);
    // One of the two no longer applies: the other still does, and only that one is counted.
    await admin("UPDATE souqak.coupons SET state='stopped' WHERE id=$1", [a]);
    const one = await use("sara", order(), "BOTH", lines(["q-1", 5000], ["p-1", 2100]));
    assert.deepEqual([one.discountMinor, one.coupons.map(c => c.id)], [700, [b]]);
    assert.equal((await uses(a)).length, 1);
    assert.equal((await uses(b)).length, 2);
    // None applies: the answer is the reason that is closest to working.
    await admin("UPDATE souqak.coupons SET minimum_minor=6000 WHERE id=$1", [b]);
    assert.deepEqual(await use("sara", order(), "BOTH", lines(["q-1", 5000], ["p-1", 2100])),
      { outcome: "below_minimum", minimumMinor: 6000, basketMinor: 5000 });
  });

  await t.test("each reason to refuse has its own answer and counts nothing", async () => {
    const basket = lines(["p-1", 2100], ["p-2", 999]);
    const cases = {
      unknown: {}, denied: {}, invalid: {}, stopped: { state: "stopped" },
      used_up: { use_limit: 1 }, used_by_you: { person_limit: 1 },
      below_minimum: { minimum_minor: 3100 }, not_applicable: { every_product: false },
    };
    const id = await coupon("REASON");
    for (const [reason, fields] of Object.entries(cases)) {
      await admin(`UPDATE souqak.coupons SET state='active', use_limit=NULL, person_limit=NULL, minimum_minor=NULL,
        every_product=true WHERE id=$1`, [id]);
      if (reason === "used_up") assert.equal(await outcome("omar", order(), "REASON", basket), "ok");
      if (reason === "used_by_you") assert.equal(await outcome("sara", order(), "REASON", basket), "ok");
      const before = await uses(id);
      for (const [column, value] of Object.entries(fields))
        await admin(`UPDATE souqak.coupons SET ${column}=$2 WHERE id=$1`, [id, value]);
      const answer = reason === "denied" ? await use("nobody", order(), "REASON", basket)
        : await use("sara", order(), reason === "unknown" ? "REASONS" : "REASON", reason === "invalid" ? "[]" : basket);
      assert.equal(answer.outcome, reason);
      if (reason === "below_minimum") assert.deepEqual([answer.minimumMinor, answer.basketMinor], [3100, 3099]);
      assert.deepEqual(await uses(id), before, reason);
    }
    // A draft is a secret of the store.
    await admin("UPDATE souqak.coupons SET state='draft' WHERE id=$1", [id]);
    assert.equal(await outcome("sara", order(), "REASON", basket), "unknown");
  });

  await t.test("wrong lines are refused, and a discount of nothing wastes no use", async () => {
    const id = await coupon("LINES", { value: 1 });
    for (const wrong of [
      [{ line: "1", productId: "p-1", amountMinor: -1 }], [{ line: "1", productId: "nothing", amountMinor: 1 }],
      [{ line: "1", productId: "p-1" }], [{ productId: "p-1", amountMinor: 5 }],
      [{ line: "1", productId: "p-1", amountMinor: 5 }, { line: "1", productId: "p-2", amountMinor: 5 }],
      [{ line: "1", productId: "p-1", amountMinor: 9007199254740991 }, { line: "2", productId: "p-2", amountMinor: 1 }],
    ]) assert.equal(await outcome("sara", order(), "LINES", JSON.stringify(wrong)), "invalid", JSON.stringify(wrong));
    // 1% of 49 halalas is nothing, of 50 it is one.
    assert.equal(await outcome("sara", order(), "LINES", lines(["p-3", 49])), "not_applicable");
    assert.equal((await use("sara", order(), "LINES", lines(["p-3", 50]))).discountMinor, 1);
    assert.equal(await outcome("sara", order(), "LINES", lines(["p-4", 0])), "not_applicable");
    assert.equal((await uses(id)).length, 1);
  });

  await t.test("a coupon for some products changes only their lines, and the whole store counts for the minimum", async () => {
    const id = await coupon("SOME", { kind: "amount", value: 5000, every_product: false, minimum_minor: 3000 });
    await admin("INSERT INTO souqak.coupon_products VALUES ($1,'shop-a','p-2'),($1,'shop-a','p-3')", [id]);
    const answer = await use("sara", order(), "SOME", lines(["p-1", 2100], ["p-2", 999], ["p-3", 1]));
    assert.deepEqual(answer.lines.map(line => line.discountMinor), [0, 999, 1], "never more than the lines it is for");
    // Another store's lines do not help to reach the minimum.
    assert.deepEqual(await use("sara", order(), "SOME", lines(["p-2", 999], ["q-1", 5000])),
      { outcome: "below_minimum", minimumMinor: 3000, basketMinor: 999 });
    assert.equal(await outcome("sara", order(), "SOME", lines(["p-1", 9000])), "not_applicable");
    await assert.rejects(admin("INSERT INTO souqak.coupon_products VALUES ($1,'shop-a','q-1')", [id]), { code: "23503" });
    await assert.rejects(admin("INSERT INTO souqak.coupon_products VALUES ($1,'shop-b','q-1')", [id]), { code: "23503" });
  });

  await t.test("the first and the last day are whole days in Riyadh", async () => {
    await coupon("DAYS", { starts_on: "2027-03-10", ends_on: "2027-03-11" });
    for (const [moment, expected] of [
      ["2027-03-09T20:59:59.999Z", "not_started"], ["2027-03-09T21:00:00Z", "ok"],
      ["2027-03-11T20:59:59.999Z", "ok"], ["2027-03-11T21:00:00Z", "ended"],
    ]) assert.equal(await outcome("sara", order(), "DAYS", lines(["p-1", 2100]), moment), expected, moment);
  });

  await t.test("both limits hold, and a released use can be taken again", async () => {
    const id = await coupon("LIMITS", { use_limit: 3, person_limit: 2 });
    const basket = lines(["p-1", 2100]);
    const [one, two, three] = [order(), order(), order()];
    const take = (name, id) => outcome(name, id, "LIMITS", basket);
    assert.deepEqual([await take("sara", one), await take("sara", two), await take("sara", order())],
      ["ok", "ok", "used_by_you"]);
    assert.deepEqual([await take("omar", three), await take("omar", order())], ["ok", "used_up"]);

    const release = order => admin("SELECT souqak.release_coupon($1)", [order]);
    await release(one);
    await release(one);
    await release("no-such-order");
    assert.deepEqual(await uses(id), [one + " released", two, three]);
    assert.equal(await take("sara", one), "ok", "the same order may take it again");
    assert.deepEqual(await uses(id), [one + " released", two, three, one]);
    assert.equal(await take("omar", order()), "used_up");
    await release(one);
    assert.equal(await take("omar", order()), "ok");
    assert.equal(await take("sara", one), "used_up", "with all the checks of a new order");
  });

  await t.test("nothing is left when a later step of the order fails", async () => {
    const id = await coupon("LATER", { use_limit: 1 });
    const failed = order();
    await assert.rejects(person("sara").transaction(async query => {
      const { rows } = await query("SELECT souqak.place_test_order($1,'LATER',$2::jsonb,$3) AS answer",
        [failed, lines(["p-1", 2100]), noon]);
      assert.equal(rows[0].answer.outcome, "ok");
      throw Error("payment step");
    }), /payment step/);
    assert.deepEqual(await uses(id), []);
    assert.deepEqual(await admin("SELECT id FROM souqak.test_orders WHERE id=$1", [failed]), []);
    assert.equal(await outcome("omar", order(), "LATER", lines(["p-1", 2100])), "ok", "the last use is still there");
  });

  await t.test("using a code locks its coupon, also when the answer is no", async () => {
    // One connection cannot race, so this looks at the lock itself. The race is in coupons-native.mjs.
    const id = await coupon("LOCKED", { use_limit: 1 });
    assert.equal(await outcome("sara", order(), "LOCKED", lines(["p-1", 2100])), "ok");
    const flags = await person("omar").transaction(async query => {
      const { rows } = await query("SELECT souqak.place_test_order($1,'LOCKED',$2::jsonb,$3) AS answer",
        [order(), lines(["p-1", 2100]), noon]);
      assert.equal(rows[0].answer.outcome, "used_up", "nothing is saved, so no other lock explains the mark");
      // Still inside the open transaction, the administrator reads the mark on the row.
      await pglite.exec("SET SESSION AUTHORIZATION postgres");
      const found = await pglite.query(`SELECT f.raw_flags FROM souqak.coupons c
        CROSS JOIN public.heap_page_items(public.get_raw_page('souqak.coupons', (c.ctid::text::point)[0]::int)) h
        CROSS JOIN public.heap_tuple_infomask_flags(h.t_infomask, h.t_infomask2) f
        WHERE c.id = $1 AND h.t_ctid = c.ctid AND c.xmax = pg_current_xact_id()::xid`, [id]);
      await pglite.exec("SET SESSION AUTHORIZATION souqak_app");
      return found.rows[0]?.raw_flags;
    });
    // An exclusive row lock: two orders cannot hold it together, as they could a shared one.
    assert.ok(flags?.includes("HEAP_XMAX_LOCK_ONLY") && flags.includes("HEAP_XMAX_EXCL_LOCK")
      && !flags.includes("HEAP_XMAX_KEYSHR_LOCK"), String(flags));
  });

  await t.test("the app login reaches neither the tables nor the two functions of the order", async () => {
    for (const sql of ["SELECT * FROM souqak.coupons", "SELECT * FROM souqak.coupon_uses", "SELECT * FROM souqak.coupon_products",
      "SELECT souqak.use_coupon('x','SAVE20','[]')", "SELECT souqak.use_coupon_at('x','SAVE20','[]',now())",
      "SELECT souqak.release_coupon('order-1')", "SELECT souqak.weigh_coupons('{}','x','[]',now())"])
      await assert.rejects(person("sara").query(sql), { code: "42501" }, sql);
    // The real function uses the clock.
    await coupon("CLOCK", { starts_on: "2098-01-01", ends_on: "2098-01-02" });
    const { rows } = await person("sara").query("SELECT souqak.place_test_order($1,'CLOCK',$2::jsonb,NULL) AS answer",
      [order(), lines(["p-1", 2100])]);
    assert.equal(rows[0].answer.outcome, "not_started");
  });

  const owner = member("owner");
  const create = (fields = {}, who = owner, key = randomUUID()) => createCoupon(who, { key, coupon: { ...form, ...fields } });
  async function started(fields) {
    const made = await create(fields);
    assert.equal(made.outcome, "ok", JSON.stringify(made));
    return (await changeCoupon(owner, made.coupon.id, { action: "start", revision: "1" })).coupon;
  }
  const change = (who, { id, revision }, action, coupon) => changeCoupon(who, id, { action, revision, coupon });
  const rows = async () => (await admin(`SELECT (SELECT count(*) FROM souqak.coupons) || '/' ||
    (SELECT count(*) FROM souqak.coupon_history) || '/' || (SELECT count(*) FROM souqak.coupon_products) AS n`))[0].n;

  await t.test("a store makes a coupon, starts it, sees its use and stops it", async () => {
    const { coupon: draft } = await create({ code: " spring٢٠ ", minimumMinor: 1000, products: ["p-2", "p-1"] });
    assert.deepEqual(draft, { ...form, id: draft.id, code: "SPRING20", minimumMinor: 1000, useLimit: null, personLimit: null,
      products: ["p-1", "p-2"], status: "draft", used: 0, discountedMinor: 0, revision: "1" });
    const basket = lines(["p-1", 2100], ["p-3", 1]);
    assert.equal(await outcome("sara", order(), "SPRING20", basket, null), "unknown", "a draft is a secret of the store");
    const { coupon: running } = await change(owner, draft, "start");
    assert.deepEqual([running.status, running.revision], ["running", "2"]);
    assert.equal((await change(owner, running, "start")).outcome, "active");
    assert.equal((await use("sara", order(), "SPRING20", basket, null)).discountMinor, 420);
    const { coupon: used } = await readCoupon(owner, draft.id);
    assert.deepEqual([used.used, used.discountedMinor, used.revision], [1, 420, "2"]);
    const { coupon: stopped } = await change(owner, used, "stop");
    assert.equal(stopped.status, "stopped");
    assert.equal(await outcome("sara", order(), "SPRING20", basket, null), "stopped");
    assert.equal((await change(owner, stopped, "stop")).outcome, "inactive");
    assert.equal((await change(owner, stopped, "start")).coupon.status, "running");
    const { history } = await readCoupon(owner, draft.id);
    assert.deepEqual(history.map(line => [line.action, line.actor, line.revision]),
      [["start", "owner", "4"], ["stop", "owner", "3"], ["start", "owner", "2"], ["create", "owner", "1"]]);
    assert.deepEqual(history.at(-1).changes, { ...form, code: "SPRING20", minimumMinor: 1000, products: ["p-1", "p-2"] });
    assert.match(history[0].at, /^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
  });

  await t.test("a double click makes one coupon", async () => {
    const key = randomUUID();
    const before = await rows();
    const [one, two] = await Promise.all([create({ code: "TWICE" }, owner, key), create({ code: "TWICE" }, owner, key)]);
    assert.equal(one.outcome, "ok");
    assert.deepEqual(two, one);
    const [coupons, history] = before.split("/").map(Number);
    assert.equal(await rows(), `${coupons + 1}/${history + 1}/${before.split("/")[2]}`);
    // Late, after the coupon was changed: still the same coupon, as it is now.
    await change(owner, one.coupon, "edit", { ...form, code: "TWICE", value: 30 });
    const late = await create({ code: "TWICE" }, owner, key);
    assert.deepEqual([late.coupon.id, late.coupon.value, late.coupon.revision], [one.coupon.id, 30, "2"]);
    // The same key for something else is a mistake, and another store learns nothing from it.
    assert.deepEqual(await create({ code: "ELSE" }, owner, key), { outcome: "conflict" });
    assert.deepEqual(await create({ code: "TWICE" }, member("other"), key), { outcome: "conflict" });
  });

  await t.test("the second editor gets a conflict, and an edit says what changed", async () => {
    const { coupon } = await create({ code: "EDIT", products: ["p-1"] });
    const first = await change(member("writer"), coupon, "edit", { ...form, code: "EDIT", value: 25, useLimit: 9, products: ["p-2"] });
    assert.deepEqual([first.coupon.value, first.coupon.useLimit, first.coupon.products, first.coupon.revision], [25, 9, ["p-2"], "2"]);
    for (const [action, fields] of [["edit", { ...form, code: "EDIT" }], ["start"], ["stop"]])
      assert.deepEqual(await change(owner, coupon, action, fields), { outcome: "stale", revision: "2" });
    const { coupon: kept, history } = await readCoupon(owner, coupon.id);
    assert.equal(kept.value, 25);
    assert.deepEqual([history[0].actor, history[0].changes], ["writer", {
      value: { from: 20, to: 25 }, useLimit: { from: null, to: 9 }, products: { from: ["p-1"], to: ["p-2"] } }]);
    // Saving without a change adds no version and no line.
    const same = await change(owner, kept, "edit", { ...form, code: "edit", value: 25, useLimit: 9, products: ["p-2"] });
    assert.equal(same.coupon.revision, "2");
    assert.equal((await readCoupon(owner, coupon.id)).history.length, 2);
    // From some products back to every product.
    assert.equal((await change(owner, kept, "edit", { ...form, code: "EDIT" })).coupon.products, null);
    assert.deepEqual(await admin("SELECT * FROM souqak.coupon_products WHERE coupon_id=$1", [coupon.id]), []);
  });

  await t.test("the database names the wrong field, and nothing is half saved", async () => {
    const { coupon } = await create({ code: "MINE", products: ["p-1", "p-2"] });
    const before = await rows();
    const wrong = (fields, expected) => async write => assert.deepEqual(await write(fields), { outcome: "invalid", fields: expected });
    for (const check of [
      wrong({ code: "TWICE" }, { code: "taken" }), wrong({ code: "کوپن" }, { code: "invalid" }),
      wrong({ code: "NEW", products: ["p-1", "q-1"] }, { products: "unknown" }),
      wrong({ code: "NEW", products: ["no-such-product"] }, { products: "unknown" }),
      wrong({ code: "a", products: ["q-1"] }, { code: "invalid", products: "unknown" }),
    ]) {
      await check(fields => create(fields));
      await check(fields => change(owner, coupon, "edit", { ...form, products: ["p-3"], ...fields }));
    }
    assert.equal(await rows(), before);
    assert.deepEqual((await readCoupon(owner, coupon.id)).coupon, coupon);
    // Two stores may use the same code.
    assert.equal((await create({ code: "MINE" }, member("other"))).outcome, "ok");
    // Past the server's check the table still refuses.
    for (const fields of [{ value: 101 }, { currency: "USD" }, { endsOn: "2025-12-31" }, { useLimit: 0 }])
      await assert.rejects(owner.query("SELECT souqak.create_coupon($1,$2::jsonb)",
        [randomUUID(), JSON.stringify({ ...form, code: "RAW", ...fields })]), { code: "23514" }, JSON.stringify(fields));
    assert.equal((await admin("SELECT count(*)::int AS n FROM souqak.coupons WHERE code='RAW'"))[0].n, 0);
  });

  await t.test("a deleted draft product does not lock its coupon", async () => {
    await admin(`INSERT INTO souqak.products (id, merchant_id, slug, name_ar, name_en, description_ar, description_en,
      category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
      VALUES ('p-gone','shop-a','p-gone','أ','A','أ','A','cat','brand',1,1,0,'store',0)`);
    const { coupon } = await create({ code: "GONE", products: ["p-1", "p-gone"] });
    await admin("DELETE FROM souqak.products WHERE id='p-gone'");
    const edited = await change(owner, coupon, "edit", { ...form, code: "GONE", value: 5, products: ["p-1", "p-gone"] });
    assert.deepEqual([edited.outcome, edited.coupon.products], ["ok", ["p-1", "p-gone"]]);
  });

  await t.test("another store and a member without the permission are refused twice", async () => {
    const { coupon } = await create({ code: "PRIVATE" });
    const before = await rows();
    const steps = who => [
      create({ code: "THEIRS" }, who), change(who, coupon, "edit", { ...form, code: "PRIVATE", value: 21 }), change(who, coupon, "start"),
      change(who, coupon, "stop"), readCoupon(who, coupon.id), listCoupons(who, {}), listCouponUses(who, {}),
    ];
    const outcomes = async who => (await Promise.all(steps(who))).map(answer => answer.outcome);
    // The database refuses even when the server's own list of rights is wrong.
    assert.deepEqual(await outcomes(member("other", { "shop-a": all })), Array(7).fill("denied"), "wrong store");
    assert.deepEqual(await outcomes(member("sara", { "shop-a": all })), Array(7).fill("denied"), "no membership");
    assert.deepEqual(await outcomes(member("reader", { "shop-a": all })),
      ["denied", "denied", "denied", "denied", "ok", "ok", "ok"], "reader");
    assert.deepEqual((await outcomes(member("writer", { "shop-a": all }))).slice(2, 4), ["denied", "denied"], "writer");
    assert.equal(await rows(), `${Number(before.split("/")[0]) + 1}/${Number(before.split("/")[1]) + 2}/${before.split("/")[2]}`,
      "only the writer's coupon and edit");

    // In their own store: this coupon does not exist, and no use of shop A shows.
    const other = member("other");
    assert.equal((await readCoupon(other, coupon.id)).outcome, "missing");
    assert.equal((await change(other, coupon, "stop")).outcome, "missing");
    assert.ok((await listCoupons(other, { size: "100" })).coupons.every(c => c.id !== coupon.id));

    // Changing what shoppers can use now is publishing too.
    const live = await started({ code: "LIVE" });
    assert.equal((await change(member("writer"), live, "edit", { ...form, code: "LIVE", value: 90 })).outcome, "denied");
    assert.equal((await change(owner, live, "edit", { ...form, code: "LIVE", value: 30 })).coupon.value, 30);

    await admin("UPDATE souqak.memberships SET active=false WHERE user_id='owner'");
    assert.deepEqual(new Set(await outcomes(owner)), new Set(["denied"]), "no longer a member");
    await admin("UPDATE souqak.memberships SET active=true WHERE user_id='owner'");
    await admin("UPDATE souqak.stores SET active=false WHERE id='shop-a'");
    assert.equal((await create({ code: "CLOSED" })).outcome, "denied", "a closed store changes nothing");
    await admin("UPDATE souqak.stores SET active=true WHERE id='shop-a'");
  });

  await t.test("the list shows what a coupon does today, by page, state and search", async () => {
    await admin("DELETE FROM souqak.coupon_uses");
    await admin("DELETE FROM souqak.coupon_history");
    await admin("DELETE FROM souqak.coupon_products");
    await admin("DELETE FROM souqak.coupons");
    const wanted = {
      DRAFT: ["draft", { state: "draft" }], LATER1: ["scheduled", { starts_on: "2098-01-01", ends_on: "2098-01-02" }],
      NOW: ["running", {}], FULL: ["used_up", { use_limit: 1 }], OVER: ["ended", { ends_on: "2026-01-02" }], HALT: ["stopped", { state: "stopped" }],
    };
    for (const [code, [, fields]] of Object.entries(wanted))
      await coupon(code, { name: code === "NOW" ? "Summer 50% off" : "Offer", starts_on: "2026-01-01", ends_on: "2099-12-31", ...fields });
    await coupon("NOW", { merchant_id: "shop-b", starts_on: "2026-01-01", ends_on: "2099-12-31" });
    assert.equal(await outcome("sara", order(), "FULL", lines(["p-1", 2100]), null), "ok");

    const list = (input = {}) => listCoupons(member("reader"), input);
    const everything = await list();
    assert.deepEqual([everything.total, everything.page, everything.size], [6, 1, 10]);
    assert.deepEqual(Object.fromEntries(everything.coupons.map(c => [c.code, c.status])),
      Object.fromEntries(Object.entries(wanted).map(([code, [status]]) => [code, status])));
    for (const [code, [status]] of Object.entries(wanted))
      assert.deepEqual((await list({ status })).coupons.map(c => c.code), [code]);
    for (const search of ["now", "summer", "50%", "R 5"]) assert.deepEqual((await list({ search })).coupons.map(c => c.code), ["NOW"], search);
    assert.equal((await list({ search: "%" })).total, 1, "a percent sign is only a character");
    const pages = [];
    for (const page of ["1", "2", "3", "4"]) pages.push((await list({ page, size: "2" })).coupons.map(c => c.id));
    assert.deepEqual(pages.map(page => page.length), [2, 2, 2, 0]);
    assert.deepEqual(pages.flat(), everything.coupons.map(c => c.id));
  });

  await t.test("the uses show the price before and after, for this store only", async () => {
    const [sold, later] = [order(), order()];
    await use("sara", sold, "NOW", lines(["p-1", 2100], ["q-1", 5000], ["p-2", 999]), null);
    await use("omar", later, "NOW", lines(["p-1", 2100]), null);
    await admin("SELECT souqak.release_coupon($1)", [later]);
    const list = (input = {}, who = member("reader")) => listCouponUses(who, input);
    const { uses: found, total } = await list();
    assert.equal(total, 3);
    assert.deepEqual(found.map(u => [u.orderId, u.beforeMinor, u.discountMinor, u.afterMinor, u.released]).slice(0, 2),
      [[later, 2100, 420, 1680, true], [sold, 3099, 620, 2479, false]]);
    assert.deepEqual(Object.keys(found[0]).sort(), ["afterMinor", "beforeMinor", "code", "couponId", "currency", "discountMinor",
      "kind", "orderId", "released", "usedAt", "value"], "no person's id");
    assert.deepEqual((await list({ search: sold })).uses.map(u => u.orderId), [sold]);
    assert.equal((await list({ search: "full" })).total, 1);
    assert.equal((await list({ coupon: found[0].couponId })).total, 2);
    assert.deepEqual((await list({ page: "2", size: "2" })).uses.length, 1);
    const theirs = await list({}, member("other"));
    assert.deepEqual(theirs.uses.map(u => [u.orderId, u.beforeMinor, u.discountMinor]), [[sold, 5000, 1000]]);
    assert.equal((await list({ coupon: found[0].couponId }, member("other"))).total, 0);
  });

  await t.test("a shopper checks a code against the own basket and today's prices", async () => {
    const put = (name, slug, quantity, saved = false) => admin(`INSERT INTO souqak.shopper_items
      (account_id, slug, quantity, saved, product_id, merchant_id, legacy_selection)
      VALUES ($1,$2,$3,$4,$2,CASE WHEN $2 LIKE 'q%' THEN 'shop-b' ELSE 'shop-a' END,false)`, [name, slug, quantity, saved]);
    for (const name of ["sara", "omar"]) await admin("INSERT INTO souqak.shopper_baskets (account_id) VALUES ($1)", [name]);
    const before = await admin("SELECT count(*)::int AS n FROM souqak.coupon_uses");
    const check = (input, name = "sara") => checkCoupon(person(name), input);
    assert.deepEqual(await check({ code: "NOW" }), { outcome: "unknown" }, "an empty basket");
    await put("sara", "p-1", 2);
    await put("sara", "p-2", 1);
    await put("sara", "p-3", null, true);
    await put("sara", "q-1", 1);
    await put("omar", "p-2", 1);

    const answer = await check({ code: " now " });
    assert.deepEqual(answer, { outcome: "ok", discountMinor: 2040, currency: "SAR",
      lines: [["p-1", 840], ["p-2", 200], ["q-1", 1000]].map(([slug, discountMinor]) => ({ slug, optionId: null, discountMinor })),
      coupons: [{ code: "NOW", kind: "percent", value: 20, discountMinor: 1040 }, { code: "NOW", kind: "percent", value: 20, discountMinor: 1000 }] },
      "no internal id of a coupon or a store");
    const same = await use("sara", order(), "NOW", lines(["p-1", 4200], ["p-2", 999], ["q-1", 5000]), null);
    assert.deepEqual(same.lines.map(l => l.discountMinor), answer.lines.map(l => l.discountMinor), "the order gets what the check said");
    assert.deepEqual((await check({ code: "NOW", lines: [{ slug: "p-2" }, { slug: "not-in-the-basket" }] })).lines,
      [{ slug: "p-2", optionId: null, discountMinor: 200 }]);
    assert.equal((await check({ code: "NOW" }, "omar")).discountMinor, 200, "each person's own basket");

    // A chosen option has its own price, and two options of one product are two lines.
    const [small, large] = ["v-00000000-0000-4000-8000-00000000000a", "v-00000000-0000-4000-8000-00000000000b"];
    for (const [id, price, position] of [[small, 500, 1], [large, 700, 2]])
      await admin(`INSERT INTO souqak.product_combinations (id, product_id, merchant_id, value_key,
        price_halalas, original_halalas, currency, on_hand, position)
        VALUES ($1,'p-4','shop-a',$1,$2,$2,'SAR',9,$3)`, [id, price, position]);
    await admin(`INSERT INTO souqak.shopper_items
      (account_id, slug, option_id, quantity, saved, product_id, merchant_id, legacy_selection)
      VALUES ('omar','p-4',$1,1,false,'p-4','shop-a',false), ('omar','p-4',$2,2,false,'p-4','shop-a',false)`,
      [small, large]);
    const chosen = await check({ code: "NOW", lines: [{ slug: "p-4", optionId: small }, { slug: "p-4", optionId: large }] },
      "omar");
    assert.deepEqual([chosen.discountMinor, chosen.lines], [380,
      [{ slug: "p-4", optionId: small, discountMinor: 100 }, { slug: "p-4", optionId: large, discountMinor: 280 }]]);
    assert.equal((await check({ code: "NOW", lines: [{ slug: "p-4", optionId: large }] }, "omar")).discountMinor, 280,
      "one option of two");

    // The price of today, and nothing for a product that has left the shop.
    await admin("UPDATE souqak.products SET price_halalas=1000 WHERE id='p-1'");
    await admin("UPDATE souqak.products SET published=false WHERE id='p-2'");
    assert.deepEqual((await check({ code: "NOW", lines: [{ slug: "p-1" }, { slug: "p-2" }] })).lines,
      [{ slug: "p-1", optionId: null, discountMinor: 400 }]);
    await admin("UPDATE souqak.products SET price_halalas=2100 WHERE id='p-1'");
    await admin("UPDATE souqak.products SET published=true WHERE id='p-2'");
    for (const [code, expected] of [["OVER", "ended"], ["HALT", "stopped"], ["LATER1", "not_started"], ["FULL", "used_up"], ["DRAFT", "unknown"]])
      assert.deepEqual(await check({ code }), { outcome: expected });
    assert.deepEqual(await admin("SELECT count(*)::int AS n FROM souqak.coupon_uses"), [{ n: before[0].n + 2 }], "a check counts nothing");
    assert.equal((await check({ code: "NOW" }, "nobody")).outcome, "denied");
    await assert.rejects(guest("SELECT souqak.coupon_basket(NULL)"), { code: "42501" });
  });

  await t.test("only the functions meant for the app can be called", async () => {
    await admin("CREATE ROLE outsider");
    const callable = async role => (await admin(`SELECT p.proname AS name FROM pg_proc p
      WHERE p.pronamespace = 'souqak'::regnamespace AND p.proname ~ 'coupon|riyadh|utc' AND p.proname <> 'place_test_order'
        AND has_function_privilege($1, p.oid, 'EXECUTE') ORDER BY 1`, [role])).map(row => row.name);
    assert.deepEqual(await callable("outsider"), []);
    assert.deepEqual(await callable("sq_guest"), []);
    assert.deepEqual(await callable("sq_shopper"), ["check_coupon"]);
    assert.deepEqual(await callable("sq_member"),
      ["change_coupon", "create_coupon", "list_coupon_uses", "list_coupons", "read_coupon"]);
  });
});
