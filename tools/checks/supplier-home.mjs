// The supplier's home: every figure and every bar against the list that it opens, refusals, a failed read and another store.
// After a build: node tools/app-local.mjs <free port> tools/checks/supplier-home.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { changeSellerOrder, readSellerOrder } from "../../lib/server/fulfilment.ts";
import { statuses, statusWords } from "../../lib/supplier-quotes.ts";
import { addSuppliers } from "../../tests/fixtures/supplier-people.mjs";
import { openBrowser } from "./supplier-browser.mjs";

const home = "/supplier/overview", store = "sup-one", threshold = 20;
const denied = { ar: /ليست لديك صلاحية لفتح هذه الصفحة/, en: /You do not have the right to open this page/ };
const rights = ["supplier.quote.read", "supplier.order.read", "supplier.catalog.read"];
const lists = { quotes: "sourcing.list_quotes(text,jsonb)", orders: "souqak.find_wholesale(text,text,date,date,text,integer,integer)", stock: "souqak.list_supplier_stock(text,text,integer,integer)" };

export default async function check({ origin, as, database, addPerson }) {
  const admin = (sql, values) => as(null, sql, values);
  const world = await addSuppliers({ as, database }), { people } = world;
  // Quotes: 14 requested, 3 offered, 4 accepted, 2 expired, 1 declined, 1 draft. Of the 4 orders one is accepted.
  await world.addQuotes();
  for (const [state, more] of [["offered", 2], ["accepted", 3], ["expired", 1]]) for (let n = 0; n < more; n++) await world.quote(state, n + 2);
  const seller = world.member("supplier", store), [{ order_id: taken }] = await admin("SELECT order_id FROM souqak.wholesale_orders ORDER BY order_id LIMIT 1");
  const { value: { revision } } = await readSellerOrder(seller, "supplier", taken);
  assert.equal((await changeSellerOrder(seller, "supplier", taken, { action: "accept", revision, key: randomUUID() })).ok, true);

  // The stock right belongs to one version of a membership.
  const works = { [store]: ["supplier", "supplierTwo", "supplierWithout"], "sup-empty": ["supplierEmpty", "supplierTwo"] };
  for (const name of [...rights, "inventory.read"]) {
    const id = "without-" + name.replaceAll(".", "-");
    people[id] = await addPerson(id);
    await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [people[id].accountId, store, rights.filter(one => one !== name)]);
    works[store].push(id);
  }
  for (const [at, names] of Object.entries(works)) {
    await admin("INSERT INTO team_private.state (merchant_id, payload) VALUES ($1,$2)", [at,
      JSON.stringify({ members: names.map(name => [people[name].accountId, { membershipVersion: "v1" }]), pending: [], events: [] })]);
    for (const name of names) {
      if (["supplier", "supplierTwo", "supplierEmpty"].includes(name))
        await admin("UPDATE souqak.memberships SET permissions=array_append(permissions,'supplier.catalog.read') WHERE user_id=$1 AND merchant_id=$2", [people[name].accountId, at]);
      if (name !== "without-inventory-read") await admin("INSERT INTO inventory.entitlements VALUES ($1,$2,'v1','inventory.read')", [people[name].accountId, at]);
    }
  }
  await admin("INSERT INTO souqak.stock_thresholds (merchant_id, units) VALUES ($1,$2)", [store, threshold]);

  // What is stored, counted without the functions that the pages use.
  const stored = { new: 3, low: 2, requested: 14, offered: 3, accepted: 4, expired: 2, declined: 1, draft: 1 };
  assert.equal((await admin("SELECT count(*)::int AS n FROM souqak.wholesale_orders WHERE supplier_id=$1 AND status='new'", [store]))[0].n, stored.new);
  assert.equal((await admin("SELECT count(*)::int AS n FROM sourcing.quotes WHERE supplier_id=$1", [store]))[0].n, statuses.reduce((sum, one) => sum + stored[one], 0));
  const facts = async () => JSON.stringify([await admin("SELECT to_jsonb(q) AS row FROM sourcing.quotes q ORDER BY id"), await admin("SELECT to_jsonb(w) AS row FROM souqak.wholesale_orders w ORDER BY order_id"), await admin("SELECT * FROM inventory.stock ORDER BY product_id")]);
  const before = await facts();

  const { open, rest, sound, shot, run, settle } = await openBrowser({ origin, world });
  const card = (page, name) => page.locator(`main li[data-card="${name}"]`), bar = (page, status) => page.locator(`main li[data-status="${status}"]`);
  const nothingOf = async page => {
    assert.equal(await page.locator("main [data-card], main [data-status], main [data-quote], main [data-product]").count(), 0);
    const sent = await page.evaluate(async () => (await fetch(location.href, { cache: "no-store" })).text());
    for (const part of ["data-card", "data-quote", "Linen sheet", "ملاءة كتان", "Najd Home", "Q-20", "Illustrative data", "بيانات توضيحية"]) assert.ok(!sent.includes(part), "the server must not send " + part);
  };
  /** The figure, then the list behind it: the same number, the same store, and Back returns. */
  const drill = async (seen, link, shown, path, filters, expected) => {
    const { page, ready } = seen;
    assert.equal((await shown.innerText()).trim(), String(expected), JSON.stringify(filters));
    await link.click();
    await page.waitForURL(url => url.pathname === path);
    await ready();
    const at = new URL(page.url());
    assert.deepEqual(Object.fromEntries(at.searchParams), { store, ...filters });
    const said = (await page.locator('main p[role="status"]').first().innerText()).match(/\d+/g).at(-1);
    assert.equal(said, String(expected), `the list of ${at.search} holds as many`);
    assert.equal(await page.locator("main tbody tr").count(), Math.min(10, expected));
    await page.goBack();
    await page.waitForURL(url => url.pathname === home);
    await ready();
  };

  const journey = (lang, width) => async () => {
    const seen = await open(null, lang, width), { page } = seen, side = lang === "ar" ? 0 : 1;
    // From the public way in, with what the sample's address may carry, through signing in.
    await page.goto(origin + "/dashboards");
    await page.locator('a[data-area="supplier"]').click();
    await page.waitForURL(url => url.pathname === "/sign-in");
    await page.goto(origin + "/supplier/home?tab=quotes&period=30d");
    await page.waitForURL(url => url.pathname === "/sign-in" && url.searchParams.get("next") === home);
    await settle(page);
    await page.fill("#email", people.supplier.email);
    await page.fill("#password", people.supplier.password);
    await page.press("#password", "Enter");
    await page.waitForURL(url => url.pathname === home && url.search === "?store=" + store);
    await seen.ready();
    assert.equal(await page.locator("main h1").innerText(), ["أهلاً بك", "Welcome"][side]);
    assert.equal(await page.locator("html").getAttribute("dir"), ["rtl", "ltr"][side]);
    await sound(page, width, "main");
    await shot(page, `home-${lang}-${width}`, true);
    assert.equal(await page.locator("main [data-quote]").count(), 5);
    assert.deepEqual(await page.locator("main [data-product]").evaluateAll(all => all.map(one => one.dataset.product)).then(ids => ids.sort()), ["lamp-02", "linen-sheet"]);
    assert.match(await page.locator('main [data-product="linen-sheet"]').innerText(), /20/);
    assert.ok((await page.locator("main").innerText()).includes(["المنتجات التي لم تُدخل كميتها غير محسوبة هنا.", "Products without an entered quantity are not counted here."][side]));

    const figure = name => [card(page, name).locator("a"), card(page, name).locator("b")];
    await drill(seen, ...figure("requested"), "/supplier/quotes", { status: "requested" }, stored.requested);
    await drill(seen, ...figure("offered"), "/supplier/quotes", { status: "offered" }, stored.offered);
    await drill(seen, ...figure("orders"), "/supplier/orders", { stage: "new" }, stored.new);
    await drill(seen, ...figure("low"), "/supplier/products", { stock: "low" }, stored.low);
    for (const status of statuses) {
      assert.ok((await bar(page, status).innerText()).includes(statusWords[status][side]));
      await drill(seen, bar(page, status).locator("a"), bar(page, status).locator("b"), "/supplier/quotes", { status }, stored[status]);
    }

    // One request, and the menu back home in the same store.
    const first = page.locator("main [data-quote]").first(), id = await first.getAttribute("data-quote");
    await first.locator("a").click();
    await seen.drawer.waitFor();
    assert.ok((await seen.drawer.innerText()).includes(id.toUpperCase()));
    await seen.go("/supplier/orders?store=" + store);
    if (width < 1100) await page.locator('button[aria-controls="side-menu"]').click();
    await page.locator("#side-menu").getByRole("link", { name: ["الرئيسية", "Home"][side], exact: true }).click();
    await page.waitForURL(url => url.pathname === home && url.search === "?store=" + store);
    await seen.ready();
    // The old address keeps the store.
    await seen.go("/supplier/home?tab=orders&store=" + store);
    assert.equal(page.url(), `${origin}${home}?store=${store}`);
    return seen;
  };
  const refused = (name, lang, width, at = store) => async () => {
    const seen = await open(name, lang, width), { page, go } = seen;
    for (const path of [`${home}?store=${at}`, `/supplier/home?store=${at}`]) {
      await go(path);
      assert.match(await page.locator("main").innerText(), denied[lang]);
      await nothingOf(page);
    }
    await sound(page, width, "main");
    await shot(page, `refused-${name}`, true);
    return seen;
  };

  await run({
    "journey ar 1366": journey("ar", 1366),
    "journey en 390": journey("en", 390),
    ...Object.fromEntries([...rights, "inventory.read"].map((name, n) => ["refused without " + name, refused("without-" + name.replaceAll(".", "-"), n % 2 ? "en" : "ar", n % 2 ? 390 : 1366)])),
    "another store in the address": refused("supplierEmpty", "en", 390),
    "two stores, each with its own numbers": async () => {
      const seen = await open("supplierTwo", "en", 390), { page, go } = seen;
      await go("/supplier/home");
      await page.locator(`main ul a[href="${home}?store=sup-empty"]`).click();
      await page.waitForURL(url => url.searchParams.get("store") === "sup-empty");
      await seen.ready();
      assert.deepEqual(await page.locator("main [data-card] b").allInnerTexts(), ["0", "0", "0", "Not set"]);
      assert.equal(await card(page, "low").locator("a").getAttribute("href"), "/supplier/settings?store=sup-empty");
      assert.match(await page.locator("main").innerText(), /This store has no quotes yet/);
      await sound(page, 390, "main");
      await shot(page, "empty-en-390", true);
      await go(`${home}?store=${store}`);
      assert.deepEqual(await page.locator("main [data-card] b").allInnerTexts(), ["14", "3", "3", "2"]);
      return seen;
    },
  }, {
    "no threshold in a store with stock": async () => {
      const seen = await open("supplier", "ar", 1366), { page, go } = seen;
      await admin("UPDATE souqak.stock_thresholds SET units=NULL WHERE merchant_id=$1", [store]);
      try {
        await go(`${home}?store=${store}`);
        assert.equal(await card(page, "low").locator("b").innerText(), "لم يُحدد");
        assert.equal(await page.locator("main [data-product]").count(), 0);
        await shot(page, "unset-ar-1366", true);
        await card(page, "low").locator("a").click();
        await page.waitForURL(url => url.pathname === "/supplier/settings" && url.searchParams.get("store") === store);
        await seen.ready();
      } finally { await admin("UPDATE souqak.stock_thresholds SET units=$2 WHERE merchant_id=$1", [store, threshold]); }
      return seen;
    },
    "each read failing alone, and the way back": async () => {
      const seen = await open("supplier", "en", 390), { page, go } = seen;
      for (const [name, signature] of Object.entries(lists)) {
        const [schema, own] = signature.split("."), plain = own.slice(0, own.indexOf("("));
        await admin(`ALTER FUNCTION ${signature} RENAME TO ${plain}_away`);
        try {
          await go(`${home}?store=${store}`);
          assert.match(await page.locator("main").innerText(), /This page could not be loaded just now/, name);
          await nothingOf(page);
        } finally { await admin(`ALTER FUNCTION ${schema}.${own.replace(plain, plain + "_away")} RENAME TO ${plain}`); }
      }
      await sound(page, 390, "main");
      await shot(page, "failed-en-390", true);
      await page.locator("main").getByRole("link", { name: "Load the page again" }).click();
      await card(page, "orders").waitFor();
      return seen;
    },
    "a right withdrawn while the page is open": async () => {
      const seen = await open("supplier", "en", 1366), { page, go } = seen;
      await go(`${home}?store=${store}`);
      await card(page, "orders").waitFor();
      await rest(page);
      await admin("UPDATE souqak.memberships SET permissions=array_remove(permissions,'supplier.order.read') WHERE user_id=$1", [people.supplier.accountId]);
      await page.evaluate(() => dispatchEvent(new Event("focus")));
      await page.getByText(denied.en).waitFor();
      await nothingOf(page);
      return seen;
    },
  });
  assert.equal(await facts(), before, "reading changed nothing");
}
