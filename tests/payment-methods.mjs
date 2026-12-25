// What 2027-01-10-11-account.sql brings, on embedded PostgreSQL: the cards that a payment company keeps for a shopper,
// the name of an address and the picture of the person. Run with: node --test tests/payment-methods.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { changeMethod, readMethods } from "../lib/server/payment-methods.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

const home = { country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null,
  building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000", fullAddress: "Example street 1" };

test("the shopper's account", async t => {
  const { admin, db, a, b } = await embeddedApp(t);
  await admin("CREATE ROLE payments_login LOGIN IN ROLE sq_payments");
  const ask = async (person, call, values = []) =>
    (await db.query({ personId: person.id }, `SELECT souqak.${call} AS answer`, values)).rows[0].answer;
  /** As the payments login, which is no superuser and no member of sq_app. */
  const pays = async (call, ...values) =>
    (await admin(`SELECT souqak.${call} AS answer`, values, "payments_login"))[0].answer;
  const done = answer => {
    assert.equal(answer.outcome, "ok", JSON.stringify(answer));
    return answer;
  };

  /** One cup of the person's own shop. Paid through the pretended payment, whose company is called "simulated". */
  async function order(person, shop, paid = true) {
    const address = { id: randomUUID(), revision: "1" };
    done(await ask(person, "add_address($1,$2::jsonb,false,20)", [address.id, JSON.stringify(home)]));
    await admin("INSERT INTO souqak.shopper_baskets (account_id) VALUES ($1) ON CONFLICT DO NOTHING", [person.id]);
    await admin(`INSERT INTO souqak.shopper_items
      (account_id, slug, quantity, saved, product_id, merchant_id, legacy_selection)
      VALUES ($1,$2,1,false,$2,$3,false)`, [person.id, shop + "-cup", shop]);
    const choice = JSON.stringify({ delivery: "standard", method: "card", address });
    const { review } = done(await ask(person, "review_checkout($1::jsonb)", [choice]));
    const { order: { id } } = done(await ask(person, "place_order($1,$2,$3::jsonb)", [randomUUID(), review.review, choice]));
    if (paid) done(await ask(person, "settle_simulated_payment($1,'succeeded')", [id]));
    return id;
  }
  const paid = await order(a, "shop-a");
  const theirs = await order(b, "shop-b");

  const card = { company: "simulated", brand: "visa", lastFour: "4242", expires: "2030-05" };
  async function keep(orderId, token, other = {}) {
    const { company, brand, lastFour, expires } = { ...card, ...other };
    return (await pays("keep_payment_method($1,$2,$3,$4,$5,$6)", orderId, company, token, brand, lastFour, expires)).outcome;
  }
  const shopper = ({ id }) => ({ accountId: id, query: (sql, values) => db.query({ personId: id }, sql, values) });
  async function methods(person = a) {
    const answer = await readMethods(shopper(person), "simulated");
    assert.ok(answer.ok, JSON.stringify(answer));
    return answer.value.methods;
  }
  const change = (method, action, person = a) =>
    changeMethod(shopper(person), "simulated", method.id, action, method.revision);
  const short = list => list.map(({ lastFour, revision, isDefault }) => [lastFour, revision, isDefault]);
  const next = (company = "simulated") => pays("next_method_to_forget($1)", company);
  const forgotten = token => pays("method_forgotten('simulated',$1)", token);
  // Every case starts without a card, also after a case that failed.
  t.afterEach(() => admin("TRUNCATE souqak.payment_methods, souqak.payment_methods_to_forget"));

  await t.test("only a paid order of that company keeps a card, for its buyer, and no answer holds the token", async () => {
    const unpaid = await order(a, "shop-a", false);
    assert.equal(await keep("no-such-order", "tok-1"), "missing");
    assert.equal(await keep(unpaid, "tok-1"), "missing", "not paid");
    assert.equal(await keep(paid, "tok-1", { company: "another" }), "missing", "paid through another company");
    assert.deepEqual(await methods(), []);
    assert.equal(await keep(paid, "tok-1"), "ok");
    const [kept] = await methods();
    assert.deepEqual(kept, { ...card, id: kept.id, revision: "1", isDefault: true });
    assert.deepEqual(await methods(b), []);
  });

  await t.test("the same card again is one card with its new last month, and never moves to another person", async () => {
    for (const expires of ["2030-05", "2030-05"]) assert.equal(await keep(paid, "tok-1", { expires }), "ok");
    assert.deepEqual(short(await methods()), [["4242", "1", true]], "nothing new, so the same version");
    assert.equal(await keep(paid, "tok-1", { expires: "2031-01" }), "ok");
    const [renewed] = await methods();
    assert.deepEqual([renewed.expires, renewed.revision], ["2031-01", "2"]);
    assert.equal(await keep(theirs, "tok-1", { expires: "2032-01" }), "conflict");
    assert.deepEqual([await methods(), await methods(b)], [[renewed], []]);
  });

  await t.test("there is one default, and the newest card takes the place of a removed one", async () => {
    for (const lastFour of ["0001", "0002", "0003"]) assert.equal(await keep(paid, "tok-" + lastFour, { lastFour }), "ok");
    const [first, third, second] = await methods();
    assert.deepEqual(short([first, third, second]), [["0001", "1", true], ["0003", "1", false], ["0002", "1", false]],
      "the default, then the newest");
    for (const seen of [second, { ...second }]) {
      const moved = await change(seen, "default");
      assert.deepEqual(short(moved.value.methods), [["0002", "1", true], ["0003", "1", false], ["0001", "1", false]]);
    }
    await assert.rejects(admin("UPDATE souqak.payment_methods SET is_default=true"), { code: "23505" });
    assert.deepEqual(short((await change(first, "remove")).value.methods), [["0002", "1", true], ["0003", "1", false]]);
    assert.equal(await keep(paid, "tok-0004", { lastFour: "0004" }), "ok");
    assert.deepEqual(short((await change(second, "remove")).value.methods), [["0004", "1", true], ["0003", "1", false]]);
  });

  await t.test("a change of an older version is refused, and so is one of another person", async () => {
    assert.equal(await keep(paid, "tok-1"), "ok");
    const [seen] = await methods();
    assert.equal(await keep(paid, "tok-1", { expires: "2031-01" }), "ok");
    for (const action of ["default", "remove"]) {
      assert.deepEqual(await change(seen, action), { ok: false, code: "stale", revision: "2" });
      assert.deepEqual(await change({ ...seen, revision: "2" }, action, b), { ok: false, code: "missing" });
    }
    assert.deepEqual((await methods()).map(({ id, expires }) => [id, expires]), [[seen.id, "2031-01"]]);
  });

  await t.test("without a person or without the permission nothing opens", async () => {
    assert.equal(await keep(paid, "tok-1"), "ok");
    const [mine] = await methods();
    const refused = { ok: false, code: "denied" };
    // An account that was never confirmed has no identity, whatever the server believes.
    for (const who of [{ id: randomUUID() }, { id: "" }])
      assert.deepEqual([await readMethods(shopper(who), "simulated"), await change(mine, "remove", who)], [refused, refused]);
    assert.equal((await ask(a, "change_payment_method($1,1,'sell')", [mine.id])).outcome, "denied", "an unknown step");
    const invalid = errors => ({ ok: false, code: "invalid", errors });
    assert.deepEqual([await change(mine, "sell"), await change({ ...mine, revision: "0" }, "remove"),
      await change({ ...mine, id: "x" }, "remove")],
    [invalid({ action: "invalid" }), invalid({ revision: "invalid" }), { ok: false, code: "missing" }]);
    await admin("DELETE FROM souqak.permissions WHERE name='shopper.payment-method.own'");
    assert.deepEqual([await readMethods(shopper(a), "simulated"), await change(mine, "remove")], [refused, refused]);
    await admin("INSERT INTO souqak.permissions VALUES ('shopper.payment-method.own','shopper')");
    assert.deepEqual(await methods(), [mine]);
  });

  await t.test("the company is told to forget a removed card, whoever removed it", async () => {
    for (const token of ["tok-1", "tok-2"]) assert.equal(await keep(paid, token), "ok");
    assert.equal(await next(), null);
    for (let [first] = await methods(); first; [first] = await methods()) await change(first, "remove");
    assert.equal(await next(), "tok-1", "the one that was removed first");
    assert.equal(await next("another"), null);
    // Kept again after a new payment: this one must not be forgotten any more.
    assert.equal(await keep(paid, "tok-1"), "ok");
    assert.equal(await next(), "tok-2");
    await forgotten("tok-2");
    assert.equal(await next(), null);

    const gone = randomUUID();
    await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", [gone]);
    await admin(`INSERT INTO souqak.payment_methods (account_id, is_default, company, token, brand, last_four, expires)
      VALUES ($1,true,'simulated','tok-3','mada','0003','2030-05')`, [gone]);
    await admin("DELETE FROM souqak.identities WHERE user_id=$1", [gone]);
    assert.equal(await next(), "tok-3", "the account ended");
  });

  await t.test("the table refuses what could be a card number, and what no card has", async () => {
    assert.equal(await keep(paid, "tok-1"), "ok");
    const before = await methods();
    for (const token of ["4111111111111111", "4111 1111 1111 1111", "4111-1111-1111-1111", "", "t".repeat(201)])
      await assert.rejects(keep(paid, token), { code: "23514" }, token);
    for (const wrong of [{ lastFour: "42424" }, { lastFour: "٤٢٤٢" }, { expires: "2030-13" },
      { expires: "05/30" }, { brand: "VISA" }])
      await assert.rejects(keep(paid, "tok-2", wrong), { code: "23514" }, JSON.stringify(wrong));
    assert.deepEqual(await methods(), before);
  });

  await t.test("the history says who and which fields, and keeps nothing of the card", async () => {
    await admin("TRUNCATE souqak.shopper_history");
    assert.equal(await keep(paid, "tok-1"), "ok");
    assert.equal(await keep(paid, "tok-1", { expires: "2031-01" }), "ok");
    const [mine] = await methods();
    assert.ok((await change(mine, "remove")).ok);
    const line = (actor, action, ...fields) => ({ account_id: a.id, actor, record_id: mine.id, action, fields });
    assert.deepEqual(await admin(`SELECT account_id, actor, record_id, action, fields FROM souqak.shopper_history
      WHERE record='payment-method' ORDER BY id`),
    [line("payments_login", "create"), line("payments_login", "edit", "expires"), line(a.id, "delete")]);
    const [{ all }] = await admin("SELECT json_agg(h)::text AS all FROM souqak.shopper_history h");
    for (const word of ["tok-1", "4242", "2031-01"]) assert.ok(!all.includes(word), word);
  });

  await t.test("a shopper cannot say that a company keeps a card, and the payments login sees nobody's cards", async () => {
    const closed = ["SELECT * FROM souqak.payment_methods", "SELECT * FROM souqak.payment_methods_to_forget",
      `SELECT souqak.payment_methods_of('${a.id}')`, `SELECT souqak.address_book('${a.id}')`];
    for (const sql of [...closed, `SELECT souqak.keep_payment_method('${paid}','simulated','tok-9','visa','4242','2030-05')`,
      "SELECT souqak.next_method_to_forget('simulated')", "SELECT souqak.method_forgotten('simulated','tok-9')"])
      await assert.rejects(shopper(a).query(sql), { code: "42501" }, sql);
    for (const sql of [...closed, "SELECT souqak.read_payment_methods()",
      `SELECT souqak.change_payment_method('${randomUUID()}',1,'remove')`])
      await assert.rejects(admin(sql, [], "payments_login"), { code: "42501" }, sql);
    assert.deepEqual(await admin(`SELECT p.oid::regprocedure::text AS open FROM pg_proc p
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) given
      WHERE p.pronamespace = 'souqak'::regnamespace AND given.grantee = 0`), [], "no function is open to PUBLIC");
  });

  await t.test("a right on the tables given by mistake opens no card and no token", async () => {
    const tables = "souqak.payment_methods, souqak.payment_methods_to_forget";
    assert.equal(await keep(paid, "tok-1"), "ok");
    const [first] = await methods();
    assert.equal(await keep(paid, "tok-2", { lastFour: "1111" }), "ok");
    assert.ok((await change(first, "remove")).ok);
    const held = () => admin(`SELECT token FROM souqak.payment_methods
      UNION ALL SELECT 'to forget ' || token FROM souqak.payment_methods_to_forget ORDER BY 1`);
    const before = await held();
    assert.deepEqual(before.map(({ token }) => token), ["to forget tok-1", "tok-2"]);
    // Neither login is a superuser or the owner of the tables, so only the row rules stand between them and the cards.
    await admin(`GRANT SELECT, INSERT, UPDATE, DELETE ON ${tables} TO sq_app, sq_payments`);
    try {
      for (const login of ["souqak_app", "payments_login"]) for (const table of tables.split(", ")) {
        assert.deepEqual(await admin(`SELECT token FROM ${table}`, [], login), [], `${login} reads ${table}`);
        await admin(`UPDATE ${table} SET token = 'taken'`, [], login);
        await admin(`DELETE FROM ${table}`, [], login);
        await assert.rejects(admin(table.endsWith("forget") ? `INSERT INTO ${table} (company, token) VALUES ('simulated','tok-9')`
          : `INSERT INTO ${table} (account_id, is_default, company, token, brand, last_four, expires)
            VALUES ('${b.id}',true,'simulated','tok-9','visa','4242','2030-05')`, [], login), /row-level security/, `${login} writes ${table}`);
      }
      assert.deepEqual(await held(), before);
    } finally {
      await admin(`REVOKE ALL ON ${tables} FROM sq_app, sq_payments`);
    }
  });

  const book = async () => done(await ask(a, "read_addresses()")).addresses;
  const add = (id, name, fields = home) =>
    ask(a, "add_named_address($1,$2::jsonb,false,$3)", [id, JSON.stringify(fields), name]);
  const edit = (id, revision, name, fields = home) =>
    ask(a, "edit_named_address($1,$2,$3::jsonb,NULL,$4)", [id, revision, JSON.stringify(fields), name]);
  const named = async id => (await book()).filter(address => address.id === id)
    .map(({ label, revision, city }) => [label, revision, city]);

  await t.test("the address book answers the name of every address, and one click adds one", async () => {
    assert.ok((await book()).every(({ label }) => label === null), "older addresses have none, and the book says so");
    const [work, plain] = [randomUUID(), randomUUID()];
    const clicks = await Promise.all([add(work, "العمل"), add(work, "العمل")]);
    assert.deepEqual(clicks[0], clicks[1]);
    assert.deepEqual(clicks[0].addresses, await book(), "the answer is the whole book");
    assert.deepEqual(await named(work), [["العمل", "1", "Riyadh"]]);
    assert.deepEqual(await add(work, "Office"), { outcome: "used", revision: "1" });
    done(await add(plain, null));
    assert.deepEqual([await named(work), await named(plain)], [[["العمل", "1", "Riyadh"]], [[null, "1", "Riyadh"]]]);
    const before = await book();
    for (const name of ["", "  ", "n".repeat(41)]) await assert.rejects(add(randomUUID(), name), { code: "23514" }, name);
    assert.deepEqual(await book(), before, "no address is left without the name that was refused");
    // No order keeps it, so no store reads it.
    const { address } = done(await ask(a, "copy_delivery('shipping',$1,1,$1,1)", [work]));
    assert.deepEqual([address.city, "label" in address], ["Riyadh", false]);
  });

  await t.test("a new name changes no version, and a late edit changes nothing", async () => {
    const id = randomUUID();
    done(await add(id, "Home"));
    assert.deepEqual((await edit(id, 1, "Mother")).addresses, await book());
    assert.deepEqual(await named(id), [["Mother", "1", "Riyadh"]]);
    done(await edit(id, 1, "Mother", { ...home, city: "Abha" }));
    assert.deepEqual(await edit(id, 1, "Office"), { outcome: "stale", revision: "2" });
    assert.deepEqual(await named(id), [["Mother", "2", "Abha"]]);
    done(await edit(id, 2, null, { ...home, city: "Abha" }));
    assert.deepEqual(await named(id), [[null, "2", "Abha"]]);
    const values = [id, JSON.stringify(home)];
    assert.equal((await ask(b, "edit_named_address($1,2,$2::jsonb,NULL,'Mine')", values)).outcome, "missing");
    for (const call of ["add_named_address($1,$2::jsonb,false,'Mine')", "edit_named_address($1,2,$2::jsonb,NULL,'Mine')"])
      assert.equal((await ask({ id: randomUUID() }, call, values)).outcome, "denied", call);
  });

  await t.test("a person has one picture of their own, and nobody else can open or change it", async () => {
    const content = { name: "me.png", mediaType: "image/png", bytes: 1000, width: 400, height: 400, sha256: "a".repeat(64) };
    async function upload(person, extra = {}) {
      const [key, click] = [randomUUID(), randomUUID()];
      const begun = await ask(person, "begin_upload($1,$2,NULL,'profile-picture',NULL,1000)", [key, click]);
      if (begun.outcome !== "ok") return begun;
      return ask(person, "finish_upload($1,$2,NULL,'profile-picture',NULL,$3,$4::jsonb)",
        [key, click, "f-" + randomUUID(), JSON.stringify({ ...content, ...extra })]);
    }
    const place = (person, owner, ...files) => ask(person, "arrange_files(NULL,'profile-picture',$1,$2,$3)",
      [owner.id, files.map(({ id }) => id), files.map(({ revision }) => revision)]);
    const seen = (person, owner) => ask(person, "read_files(NULL,'profile-picture',$1)", [owner.id]);

    const { file } = done(await upload(a));
    assert.equal((await place(a, b, file)).outcome, "denied", "the account of somebody else");
    done(await place(a, a, file));
    assert.deepEqual(done(await seen(a, a)).files.map(({ id }) => id), [file.id]);
    assert.equal((await seen(b, a)).outcome, "denied");
    assert.deepEqual(await ask(b, "open_file($1)", [file.id]), { outcome: "missing" });
    const { file: second } = done(await upload(a));
    const [placed] = done(await seen(a, a)).files;
    assert.deepEqual(await place(a, a, placed, second), { outcome: "too_many" }, "one picture for each person");
    assert.deepEqual(await upload(a, { width: 199 }), { outcome: "too_small" });
    for (const mediaType of ["image/gif", "application/pdf"])
      assert.deepEqual(await upload(a, { mediaType }), { outcome: "wrong_type" }, mediaType);
    assert.equal((await ask(a, "read_files('shop-a','profile-picture',$1)", [a.id])).outcome, "denied", "no store has one");
    assert.deepEqual(done(await seen(a, a)).files.map(({ id }) => id), [file.id]);
  });
});
