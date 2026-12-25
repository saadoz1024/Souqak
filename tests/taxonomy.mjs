// Categories, attributes, brands and tags on embedded PostgreSQL. Run with: node --test tests/taxonomy.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { listTerms } from "../lib/server/taxonomy.ts";
import { errors, form, people, shops, value } from "./fixtures/product-options.mjs";

test("categories, attributes, brands and tags", async t => {
  const shop = await shops(t);
  const { db, as, ask, change, newId, term, count } = shop;
  const read = (person, id, store) => ask(person, "read_term($1)", [id], store);
  const list = async (person, filters, store) => ask(person, "list_terms($1::jsonb)",
    [JSON.stringify({ size: 10, page: 1, ...filters })], store);

  await t.test("a category knows its path, and the first save leaves who, when and what", async () => {
    const top = await term("category", ["ملابس", "Clothes"]);
    const shirts = await term("category", ["قمصان", "Shirts"], { parentId: top.id, descriptionEn: "All shirts" });
    assert.deepEqual([top.slug, shirts.slug, shirts.revision, shirts.status], ["clothes", "shirts", "1", "published"]);
    assert.deepEqual(shirts.path, [{ id: top.id, nameAr: "ملابس", nameEn: "Clothes" }]);
    const { term: stored, uses, history } = await read("reader", shirts.id);
    assert.deepEqual([stored, uses], [shirts, 0]);
    assert.equal((await read("reader", top.id)).uses, 1);
    assert.deepEqual(history.map(line => [line.action, line.actor, line.revision, line.changes.nameEn]),
      [["create", "owner", "1", { from: null, to: "Shirts" }]]);
    assert.match(history[0].at, /^2\d{3}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  });

  await t.test("a second click on the same form saves one term", async () => {
    const id = newId();
    const fields = form("attribute", ["المقاس", "Size"], { values: [value("ص", "S"), value("م", "M")] });
    const first = await change("owner", id, null, "create", fields);
    const before = await count("souqak.catalog_history");
    assert.deepEqual(await change("owner", id, null, "create", fields), first);
    assert.deepEqual([await count("souqak.catalog_history"), first.outcome], [before, "ok"]);
    for (const other of [{ nameEn: "Sizes" }, { slug: "sizes" }, { values: [value("ص", "S")] }])
      assert.equal((await change("owner", id, null, "create", { ...fields, ...other })).outcome, "used", JSON.stringify(other));
    // The id of another store's term tells nothing and changes nothing.
    assert.deepEqual(await change("other", id, null, "create", fields), { outcome: "used" });
  });

  await t.test("a name is used once, however it is written", async () => {
    const top = await term("category", ["إلكترونيات", "Electronics"]);
    const save = (kind, name, extra) => change("owner", newId(), null, "create", form(kind, name, extra));
    assert.deepEqual(errors(await save("category", ["أخرى", " ELECTRONÍCS  "])), { nameEn: "taken" });
    assert.deepEqual(errors(await save("category", ["الكترونيات", "Devices"])), { nameAr: "taken" });
    assert.equal((await save("category", ["إلكترونيات", "Electronics"], { parentId: top.id })).term.slug, "electronics-2");
    assert.equal((await change("other", newId(), null, "create", form("category", ["إلكترونيات", "Electronics"]))).outcome, "ok");
    await term("brand", ["ديون", "Dune"], { slug: "dune" });
    assert.deepEqual(errors(await save("brand", ["دون", "Doon"], { slug: "dune" })), { slug: "taken" });
    assert.deepEqual(errors(await save("brand", ["ديون", "Dunes"])), { nameAr: "taken" });
    // Another kind of term is another list.
    assert.equal((await save("tag", ["ديون", "Dune"], { slug: "dune" })).outcome, "ok");
    // A name of marks only is no name.
    await assert.rejects(save("tag", ["ًٌ", "Marks"]), { code: "23514" });
  });

  await t.test("the tree has no circle, five levels and no foreign parent", async () => {
    const level = [await term("category", "L1")];
    for (let n = 2; n <= 5; n++) level.push(await term("category", "L" + n, { parentId: level.at(-1).id }));
    const under = (id, parentId, name, extra) => change("owner", id, id ? "1" : null, id ? "edit" : "create",
      form("category", name, { parentId, ...extra }));
    assert.deepEqual(errors(await change("owner", newId(), null, "create", form("category", "L6", { parentId: level[4].id }))),
      { parentId: "too_deep" });
    for (const parent of [level[0], level[2], level[4]])
      assert.deepEqual(errors(await under(level[0].id, parent.id, "L1")), { parentId: "circle" });
    // Moving a branch counts everything below it.
    const spare = await term("category", "Spare");
    assert.deepEqual(errors(await under(level[0].id, spare.id, "L1")), { parentId: "too_deep" });
    const moved = await under(level[1].id, spare.id, "L2");
    assert.deepEqual(moved.term.path.map(step => step.nameEn), ["Spare"]);
    assert.deepEqual((await read("owner", level[4].id)).term.path.map(step => step.nameEn), ["Spare", "L2", "L3", "L4"]);

    const foreign = await term("category", "Foreign", {}, "other");
    const brand = await term("brand", "Not a category");
    for (const parentId of [foreign.id, brand.id, newId()])
      for (const kind of ["category", "attribute", "tag"])
        assert.deepEqual(errors(await change("owner", newId(), null, "create", form(kind, "Lost", { parentId }))),
          { parentId: "missing" }, kind);
  });

  await t.test("each step has its permission, and only in the own store", async () => {
    const draft = await change("writer", newId(), null, "create", form("tag", "Summer", { status: "draft" }));
    assert.equal(draft.outcome, "ok");
    const { id } = draft.term;
    const edit = form("tag", "Summer sale", { status: "draft" });
    assert.equal((await change("writer", id, "1", "edit", edit)).term.revision, "2");
    // Whatever shoppers see needs the permission to publish.
    for (const [step, fields] of [["publish", null], ["publish", edit], ["delete", null]])
      assert.deepEqual(await change("writer", id, "2", step, fields), { outcome: "denied" }, step);
    assert.deepEqual(await change("writer", newId(), null, "create", form("tag", "Hot")), { outcome: "denied" });
    assert.equal((await change("owner", id, "2", "publish", null)).term.status, "published");
    for (const step of ["edit", "unpublish", "delete"])
      assert.deepEqual(await change("writer", id, "3", step, step === "edit" ? edit : null), { outcome: "denied" }, step);

    for (const person of ["reader", "counter", "nobody"])
      for (const [target, revision, step] of [[newId(), null, "create"], [id, "3", "edit"], [id, "3", "delete"], [id, "3", "erase"]])
        assert.deepEqual(await change(person, target, revision, step, edit), { outcome: "denied" }, `${person} ${step}`);
    // Another store: not under its own name, and not by naming this store.
    assert.deepEqual(await change("other", id, "3", "edit", edit), { outcome: "missing" });
    assert.deepEqual(await read("other", id), { outcome: "missing" });
    assert.deepEqual(await change("other", id, "3", "edit", edit, "shop-a"), { outcome: "denied" });
    for (const person of ["other", "counter", "nobody", null]) {
      assert.deepEqual(await read(person, id, "shop-a"), { outcome: "denied" }, person);
      assert.deepEqual(await list(person, { kind: "tag" }, "shop-a"), { outcome: "denied" }, person);
    }
    assert.equal((await read("owner", id)).term.nameEn, "Summer sale");
    // A withdrawn membership and a closed store end it at once.
    await db.exec("UPDATE souqak.memberships SET active=false WHERE user_id='writer'");
    assert.deepEqual(await change("writer", newId(), null, "create", form("tag", "Late", { status: "draft" })), { outcome: "denied" });
    await db.exec("UPDATE souqak.memberships SET active=true WHERE user_id='writer'; UPDATE souqak.stores SET active=false WHERE id='shop-a'");
    assert.deepEqual(await change("owner", newId(), null, "create", form("tag", "Closed")), { outcome: "denied" });
    await db.exec("UPDATE souqak.stores SET active=true WHERE id='shop-a'");
  });

  await t.test("the second editor gets a conflict, and saving nothing new is no new version", async () => {
    const brand = await term("brand", "Orbit", { website: "https://example.invalid/" });
    const edited = form("brand", "Orbit", { website: "https://example.invalid/new" });
    assert.equal((await change("owner", brand.id, "1", "edit", edited)).term.revision, "2");
    for (const step of ["edit", "publish", "unpublish", "delete"])
      assert.deepEqual(await change("owner", brand.id, "1", step, step === "edit" ? edited : null),
        { outcome: "stale", revision: "2" }, step);
    assert.equal((await change("owner", brand.id, "2", "edit", edited)).term.revision, "2");
    assert.equal((await change("owner", brand.id, "2", "publish", null)).term.revision, "2");
    const { history } = await read("owner", brand.id);
    assert.deepEqual(history.map(line => [line.action, line.changes]).slice(0, 1), [["edit",
      { website: { from: "https://example.invalid/", to: "https://example.invalid/new" } }]]);
    assert.equal(history.length, 2);
    // Publish saves what is on the screen as well.
    const draft = await term("brand", "Draft brand", { status: "draft" });
    const both = await change("owner", draft.id, "1", "publish", form("brand", "Ready brand", { status: "draft" }));
    assert.deepEqual([both.term.nameEn, both.term.status, both.term.revision], ["Ready brand", "published", "2"]);
    assert.deepEqual(errors(await change("owner", draft.id, "2", "edit", form("tag", "Now a tag"))), { kind: "invalid" });
  });

  await t.test("values keep their identity through renames, swaps and a new order", async () => {
    const colours = await term("attribute", ["اللون", "Colour"], { display: "swatches", values: [
      value("أزرق", "Blue", { colour: "#0000ff" }), value("أخضر", "Green"), value("أحمر", "Red")] });
    const [blue, green, red] = colours.values;
    assert.deepEqual([blue.slug, blue.colour, green.colour], ["blue", "#0000ff", null]);
    const save = (revision, values) => change("owner", colours.id, revision, "edit",
      form("attribute", ["اللون", "Colour"], { display: "swatches", values }));
    // Blue and green swap their names, red goes, two new ones with one address come.
    const saved = await save("1", [value("أزرق", "Blue", { id: green.id }), value("أخضر", "Green", { id: blue.id }),
      value("سي", "C"), value("سي بلس", "C++"), value("٤٠", "٤٠")]);
    assert.deepEqual(saved.term.values.map(v => [v.id === green.id || v.id === blue.id, v.nameEn, v.slug]),
      [[true, "Blue", "blue"], [true, "Green", "green"], [false, "C", "c"], [false, "C++", "c-2"], [false, "٤٠", "40"]]);
    assert.equal(saved.term.values[0].id, green.id);
    const { history } = await read("owner", colours.id);
    assert.ok(history[0].changes.values.from.some(v => v.id === red.id));

    const fields = saved.term.values.map(({ id, nameAr, nameEn, colour }) => ({ id, nameAr, nameEn, colour }));
    for (const [values, expected] of [
      [[...fields, value("ازرق", "Navy")], { "values.5.nameAr": "taken" }],
      [[...fields, value("كحلي", " BLUE")], { "values.5.nameEn": "taken" }],
      [[fields[0], { ...fields[1], id: fields[0].id }], { "values.1.id": "taken" }],
      [[{ ...fields[0], id: "a-00000000-0000-4000-8000-000000000000" }], { "values.0.id": "missing" }],
      [Array.from({ length: 101 }, (_, n) => value("v" + n)), { values: "too_many" }],
      [undefined, { values: "required" }],
    ]) assert.deepEqual(errors(await save("2", values)), expected);
    // Nothing of a refused save stays, not even the good lines before the bad one.
    assert.deepEqual((await read("owner", colours.id)).term, saved.term);
    assert.equal((await save("2", Array.from({ length: 100 }, (_, n) => value("v" + n)))).term.values.length, 100);
  });

  await t.test("lists: search, filters, pages, and nothing of another store", async () => {
    for (let n = 1; n <= 12; n++) await term("tag", ["وسم " + n, "Label " + n], { status: n % 3 ? "published" : "draft" });
    await term("tag", "Label of the other shop", {}, "other");
    const names = answer => answer.items.map(item => item.nameEn);
    const first = await list("reader", { kind: "tag", q: "label", size: 5 });
    assert.deepEqual([first.total, names(first)], [12, ["Label 12", "Label 11", "Label 10", "Label 9", "Label 8"]]);
    assert.deepEqual(names(await list("reader", { kind: "tag", q: "label", size: 5, page: 3 })), ["Label 2", "Label 1"]);
    assert.deepEqual([(await list("reader", { kind: "tag", q: "label", size: 5, page: 9 })).total], [12]);
    assert.deepEqual(names(await list("reader", { kind: "tag", q: "وَسم ١٢" })), ["Label 12"]);
    assert.equal((await list("reader", { kind: "tag", q: "label", status: "draft" })).total, 4);
    for (const q of ["%", "_", "\\"]) assert.equal((await list("reader", { kind: "tag", q })).total, 0, q);
    const top = await term("category", "Listed under");
    await term("attribute", "Fabric", { parentId: top.id, forOptions: false });
    await term("attribute", "Length", { parentId: top.id });
    assert.deepEqual(names(await list("reader", { kind: "attribute", parentId: top.id, forOptions: false })), ["Fabric"]);
    assert.equal((await list("reader", { kind: "attribute", parentId: top.id })).total, 2);
    assert.equal((await list("reader", { kind: "tag", until: "2020-01-01T00:00:00Z" })).total, 0);
    assert.equal((await list("reader", { kind: "tag", q: "label", from: "2020-01-01T00:00:00Z" })).total, 12);
    assert.deepEqual(names(await list("other", { kind: "tag", q: "label" })), ["Label of the other shop"]);
  });

  await t.test("the newest stands first or the oldest, as the page asks, and from page to page", async () => {
    const made = [];
    // The times are far apart, so that the order never hangs on two saves in one millisecond.
    for (const hours of [3, 2, 1]) {
      const { id } = await term("brand", `Sorted ${hours}`);
      await db.query("UPDATE souqak.catalog_terms SET created_at = now() - make_interval(hours => $2) WHERE id=$1", [id, hours]);
      made.push(id);
    }
    const [merchantId, permissions] = people.reader;
    const reader = { accountId: "reader", merchantId, memberships: [{ userId: "reader", merchantId, active: true, permissions }],
      query: (sql, values) => shop.as("reader", sql, values) };
    // Through the server, as the page asks: what it sends has to reach the order of the database.
    const page = async input => {
      const answer = await listTerms(reader, { kind: "brand", q: "sorted", ...input });
      assert.ok(answer.ok, JSON.stringify(answer));
      assert.equal(answer.value.total, 3);
      return answer.value.items.map(({ id }) => id);
    };
    assert.deepEqual(await page({}), made.toReversed());
    assert.deepEqual(await page({ sort: "oldest" }), made);
    for (const [at, id] of made.entries()) {
      assert.deepEqual(await page({ sort: "oldest", size: "1", page: String(at + 1) }), [id]);
      assert.deepEqual(await page({ size: "1", page: String(3 - at) }), [id]);
    }
  });

  await t.test("a term in use stays, an unused one goes and its history remains", async () => {
    const top = await term("category", "Garden");
    const child = await term("category", "Seeds", { parentId: top.id });
    assert.deepEqual(await change("owner", top.id, "1", "delete", null), { outcome: "in_use", id: top.id, uses: 1 });
    assert.deepEqual(await change("owner", child.id, "1", "delete", null), { outcome: "ok" });
    assert.deepEqual(await change("owner", child.id, "1", "delete", null), { outcome: "missing" });
    const gone = await read("owner", child.id);
    assert.deepEqual([gone.term, gone.history.map(line => line.action)], [null, ["delete", "create"]]);
    assert.deepEqual(gone.history[0].changes.nameEn, { from: "Seeds", to: null });
    assert.deepEqual(await change("owner", top.id, "1", "delete", null), { outcome: "ok" });
  });

  await t.test("the app reaches the terms only through the functions", async () => {
    for (const table of ["catalog_terms", "attribute_values", "catalog_history"])
      for (const sql of [`SELECT id FROM souqak.${table}`, `DELETE FROM souqak.${table}`])
        await assert.rejects(as("owner", sql), { code: "42501" }, sql);
    for (const call of ["read_term('t-x')", "list_terms('{}')", "change_term('t-x',1,'edit','{}')"]) {
      await db.exec("SET SESSION AUTHORIZATION guest_login");
      try { await assert.rejects(db.query(`SELECT souqak.${call}`), { code: "42501" }, call); }
      finally { await db.exec("SET SESSION AUTHORIZATION postgres"); }
    }
    assert.ok(Object.keys(people).length > 0);
  });
});
