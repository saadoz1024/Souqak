// The supplier's home against the stored rights and the stored stock. Run with: node --test tests/supplier-home.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { homeRights, readSupplierHome } from "../lib/server/supplier-home.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";
import { form, value } from "./fixtures/product-options.mjs";
import { addSuppliers } from "./fixtures/supplier-people.mjs";

const store = "sup-one", other = "sup-empty";
const lists = { "supplier.quote.read": "sourcing.list_quotes", "supplier.order.read": "souqak.find_wholesale", "supplier.catalog.read": "souqak.list_supplier_stock" };

test("supplier home", async t => {
  const { admin, db } = await embeddedApp(t);
  const { member } = await addSuppliers({ as: (_identity, sql, values) => admin(sql, values), database: db });
  /** The stored rights of a person in a store, and the person as the server sees them then. */
  async function holding(name, at, permissions) {
    const who = member(name, at);
    await admin("UPDATE souqak.memberships SET permissions=$3 WHERE user_id=$1 AND merchant_id=$2", [who.accountId, at, permissions]);
    return { ...who, memberships: [{ ...who.memberships[0], permissions }] };
  }

  const keeper = member("keeper", store);
  const save = async (sql, values) => {
    const { rows: [{ answer }] } = await keeper.query(`SELECT ${sql} AS answer`, values);
    assert.equal(answer.outcome, "ok", JSON.stringify(answer));
    return answer;
  };
  // Three of one size, and nobody counted the other. Three would be low, unknown is not.
  const { term: size } = await save("souqak.change_term($1,NULL,'create',$2::jsonb)", ["t-" + randomUUID(), JSON.stringify(form("attribute", "Size", { values: [value("S"), value("M")] }))]);
  await save("souqak.save_product_options($1,0,$2::jsonb)", ["desk-lamp", JSON.stringify({ options: [size.id],
    combinations: size.values.map((one, n) => ({ valueIds: [one.id], sku: null, priceMinor: 1000, originalPriceMinor: 1000, ...(n === 0 && { onHand: 3 }) })) })]);
  for (const id of ["oak-chair", "linen-sheet"]) await admin("INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ($1,$2,4,1)", [id, store]);
  await admin("INSERT INTO souqak.stock_thresholds (merchant_id, units) VALUES ($1,5)", [store]);

  const names = ["supplier", "supplierTwo"], ids = Object.fromEntries(names.map(name => [name, member(name, store).accountId]));
  for (const [at, people] of [[store, names], [other, ["supplierTwo"]]]) {
    await admin("INSERT INTO team_private.state (merchant_id, payload) VALUES ($1,$2)", [at, JSON.stringify({ members: people.map(name => [ids[name], { membershipVersion: "v1" }]), pending: [], events: [] })]);
    for (const name of people) await admin("INSERT INTO inventory.entitlements VALUES ($1,$2,'v1','inventory.read')", [ids[name], at]);
  }

  await t.test("an archived product and one with an uncounted size are not low", async () => {
    const who = await holding("supplier", store, homeRights);
    const before = (await readSupplierHome(who)).stock;
    assert.deepEqual([before.low, before.unknown, before.items.map(({ id }) => id).sort()], [2, true, ["linen-sheet", "oak-chair"]]);
    await admin("UPDATE souqak.products SET published=false, archived_at=now() WHERE id='linen-sheet'");
    const after = (await readSupplierHome(who)).stock;
    assert.deepEqual([after.low, after.items.map(({ id }) => id)], [1, ["oak-chair"]]);
  });

  await t.test("a right withdrawn between the first list and the last refuses the home", async () => {
    for (const right of homeRights) {
      const who = await holding("supplier", store, homeRights);
      assert.equal(typeof await readSupplierHome(who), "object", "with all of them the home opens");
      const answered = [];
      let gone;
      const withdrawn = new Promise(done => { gone = done; });
      // The list of this right answers, then the right goes, then the two others are asked and still allowed.
      const query = async (sql, values) => {
        const own = sql.includes(lists[right]), name = Object.values(lists).find(one => sql.includes(one));
        if (!own) await withdrawn;
        const result = await who.query(sql, values);
        if (name) answered.push([name, result.rows[0].answer.outcome]);
        if (own) { await holding("supplier", store, homeRights.filter(one => one !== right)); gone(); }
        return result;
      };
      assert.equal(await readSupplierHome({ ...who, query }), "denied", right);
      assert.equal(answered[0][0], lists[right]);
      assert.deepEqual(answered.map(([, outcome]) => outcome), ["ok", "ok", "ok"], "each list alone was allowed");
    }
  });

  await t.test("rights split over two stores open neither home", async () => {
    for (const [here, there] of [[homeRights.slice(0, 2), homeRights.slice(2)], [homeRights.slice(2), homeRights.slice(0, 2)]]) {
      const people = [await holding("supplierTwo", store, here), await holding("supplierTwo", other, there)];
      for (const who of people) {
        assert.equal(await readSupplierHome(who), "denied");
        // Also when the server were wrong about the rights.
        assert.equal(await readSupplierHome({ ...who, memberships: [{ ...who.memberships[0], permissions: homeRights }] }), "denied");
      }
    }
  });
});
