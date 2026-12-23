// Coupons on embedded PostgreSQL. Run with: node --test tests/coupons.mjs
// Two people taking the last use at the same moment need real connections: tests/coupons-native.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { pageinspect } from "@electric-sql/pglite/contrib/pageinspect";
import { open } from "./fixtures/coupons-reviews.mjs";

const people = { sara: {}, omar: {} };
const noon = "2027-03-10T09:00:00Z";
const lines = (...items) => JSON.stringify(items.map(([productId, amountMinor], n) =>
  ({ line: String(n + 1), productId, amountMinor })));

test("coupons", async t => {
  const pglite = new PGlite({ extensions: { pageinspect } });
  const { admin, person } = await open(t, pglite, people);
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

  await t.test("only the functions meant for the app can be called", async () => {
    await admin("CREATE ROLE outsider");
    const callable = async role => (await admin(`SELECT p.proname AS name FROM pg_proc p
      WHERE p.pronamespace = 'souqak'::regnamespace AND p.proname ~ 'coupon|riyadh|utc' AND p.proname <> 'place_test_order'
        AND has_function_privilege($1, p.oid, 'EXECUTE') ORDER BY 1`, [role])).map(row => row.name);
    for (const role of ["outsider", "sq_guest", "sq_shopper", "sq_member"]) assert.deepEqual(await callable(role), [], role);
    assert.deepEqual(await callable("sq_app"),
      ["change_coupon", "check_coupon", "create_coupon", "list_coupon_uses", "list_coupons", "read_coupon"]);
  });
});
