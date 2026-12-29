// The supplier reads its stock: zero, a number and no number, search, filter and pages, refusals and a failed read.
// After a build: node tools/app-local.mjs <free port> tools/checks/supplier-inventory.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { form, value } from "../../tests/fixtures/product-options.mjs";
import { addSuppliers } from "../../tests/fixtures/supplier-people.mjs";
import { openBrowser } from "./supplier-browser.mjs";

const title = { ar: "المنتجات", en: "Products" };
const denied = { ar: /ليست لديك صلاحية لفتح هذه الصفحة/, en: /You do not have the right to open this page/ };
const list = "souqak.list_products(text,text,text,text,integer,integer)";

export default async function check({ origin, as, database }) {
  const admin = (sql, values) => as(null, sql, values);
  const world = await addSuppliers({ as, database }), { people } = world;

  async function product(id, ar, en, { published = true, stock } = {}) {
    await admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar, description_en, category,
      brand, price_halalas, original_halalas, rating, store_label, cost_halalas) VALUES ($1,'sup-one',$1,$2,$3,$4,'وصف','Text','home','brand',12050,12050,4,'store',100)`, [id, published, ar, en]);
    if (stock !== undefined) await count(id, stock);
  }
  const count = (id, stock) => admin("INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ($1,'sup-one',$2,1)", [id, stock]);
  for (let n = 1; n <= 8; n++) await product(`shelf-${n}`, `رف خشبي ${n}`, `Wooden shelf ${n}`);
  await count("oak-chair", 420);
  await count("linen-sheet", 0);
  // desk-lamp and the shelves keep no row: nobody entered a number.
  await product("tape-roll", "لفافة شريط", "Tape roll", { stock: 1 });
  await product("steel-pin", "دبوس معدني", "Steel pin", { stock: 9007199254740991 });
  await product("long-box", ("صندوق شحن مقوّى للقطع الثقيلة ".repeat(7)).slice(0, 200).trim(), ("Reinforced shipping carton for heavy goods ".repeat(5)).slice(0, 200).trim(), { stock: 12 });
  await product("cloth-bag", "كيس قماشي", "Cloth bag", { published: false });
  await product("gift-box", "علبة هدايا", "Gift box", { published: false, stock: 8 });
  await admin("UPDATE souqak.products SET archived_at=now() WHERE id='gift-box'");
  await product("cotton-shirt", "قميص قطني", "Cotton shirt");
  const keeper = world.member("keeper", "sup-one"), ask = async (sql, values) => (await keeper.query(`SELECT ${sql} AS answer`, values)).rows[0].answer;
  const size = await ask("souqak.change_term($1,NULL,'create',$2::jsonb)", ["t-" + randomUUID(), JSON.stringify(form("attribute", "Size", { values: [value("S"), value("M")] }))]);
  const sizes = await ask("souqak.save_product_options($1,0,$2::jsonb)", ["cotton-shirt", JSON.stringify({ options: [size.term.id],
    combinations: size.term.values.map((one, n) => ({ valueIds: [one.id], sku: null, priceMinor: 12050, originalPriceMinor: 12050, onHand: 2 + n })) })]);
  assert.equal(sizes.outcome, "ok");

  // The right to the products, and the stock right that belongs to one version of a membership.
  const give = (name, store) => admin("UPDATE souqak.memberships SET permissions=array_append(permissions,'supplier.catalog.read') WHERE user_id=$1 AND merchant_id=$2", [people[name].accountId, store]);
  const entitle = (name, store, version = store + "-v1") => admin("INSERT INTO inventory.entitlements VALUES ($1,$2,$3,'inventory.read')", [people[name].accountId, store, version]);
  const team = { "sup-one": ["supplier", "supplierReads", "supplierWriter", "supplierTwo", "supplierWithout"], "sup-empty": ["supplierEmpty", "supplierTwo"] };
  for (const [store, names] of Object.entries(team)) {
    await admin("INSERT INTO team_private.state (merchant_id, payload) VALUES ($1,$2)", [store,
      JSON.stringify({ members: names.map(name => [people[name].accountId, { membershipVersion: store + "-v1" }]), pending: [], events: [] })]);
    for (const name of names) {
      if (name !== "supplierWithout") await give(name, store);
      if (name === "supplierWriter") await entitle(name, store, "earlier"); else if (name !== "supplierReads") await entitle(name, store);
    }
  }
  const stock = async () => JSON.stringify([await admin("SELECT * FROM inventory.stock ORDER BY product_id"), await admin("SELECT * FROM souqak.product_combinations ORDER BY id"), await admin("SELECT id, revision::text FROM souqak.products ORDER BY id")]);
  const before = await stock();
  const newest = (await admin("SELECT id FROM souqak.products WHERE merchant_id='sup-one' AND archived_at IS NULL ORDER BY number DESC")).map(({ id }) => id);
  assert.equal(newest.length, 16);

  const { open, rest, sound, shot, run, settle } = await openBrowser({ origin, world });
  const watch = ({ page, errors }) => page.on("request", sent => { if (sent.method() !== "GET" && sent.method() !== "HEAD" && !new URL(sent.url()).pathname.startsWith("/api/account")) errors.push("This screen sent a change: " + sent.method() + " " + sent.url()); });
  const shows = async (page, expected, filters, what) => {
    let seen;
    for (let tries = 0; tries < 80; tries++) {
      seen = await page.evaluate(() => ({ busy: !!document.querySelector('main [aria-busy="true"]'), ids: [...document.querySelectorAll("tr[data-product]")].map(e => e.dataset.product), query: Object.fromEntries(new URLSearchParams(location.search)) }));
      if (!seen.busy && seen.ids.join() === expected.join() && Object.entries(filters).every(([name, wanted]) => (seen.query[name] ?? "") === wanted)) return;
      await page.waitForTimeout(100);
    }
    assert.deepEqual(seen, { busy: false, ids: expected, query: filters }, what);
  };
  const search = page => page.locator('form[role="search"] input[name="search"]'), choice = page => page.locator('form[role="search"] select');
  const nothingOf = async page => {
    assert.equal(await page.locator("main table, main form, main li[data-state]").count(), 0, "no list, filter or figure");
    const text = await page.locator("main").innerText();
    for (const part of ["Oak chair", "كرسي خشب بلوط", "420", "Not entered", "لم تُدخل", "Out of stock", "نفد المخزون"]) assert.ok(!text.includes(part), "the page must not show " + part);
  };

  const journey = (lang, width) => async () => {
    const seen = await open(null, lang, width), { page } = seen, ar = lang === "ar";
    watch(seen);
    await page.goto(origin + "/supplier/products");
    await page.waitForURL(url => url.pathname === "/sign-in");
    await settle(page);
    await page.fill("#email", people.supplier.email);
    await page.fill("#password", people.supplier.password);
    await page.press("#password", "Enter");
    await page.waitForURL(url => url.pathname === "/supplier/products");
    await seen.ready();
    // From another page of the supplier through the menu, in the same store.
    await seen.go("/supplier/quotes?store=sup-one");
    if (width < 1100) await page.locator('button[aria-controls="side-menu"]').click();
    await page.locator("#side-menu").getByRole("link", { name: title[lang], exact: true }).click();
    await page.waitForURL(url => url.pathname === "/supplier/products" && url.searchParams.get("store") === "sup-one");
    await seen.ready();
    assert.equal(await page.locator("main h1").innerText(), title[lang]);
    await shows(page, newest.slice(0, 10), {}, "the newest first");
    const figures = () => page.locator("main li[data-state] b").allInnerTexts();
    assert.deepEqual(await figures(), ["16", "5", "1", "10"]);
    await sound(page, width, "main");
    await shot(page, `inventory-${lang}-${width}`, true);

    // All on one page, so that every state is compared in one sight.
    await page.locator('select[aria-labelledby="size-label"]').selectOption("20");
    await shows(page, newest, { size: "20" }, "everything");
    const row = id => page.locator(`tr[data-product="${id}"]`);
    const says = async (id, state, ...parts) => {
      assert.equal(await row(id).getAttribute("data-state"), state);
      const text = await row(id).innerText();
      for (const part of parts) assert.ok(text.includes(part), `${id} shows ${part}: ${text}`);
      return text;
    };
    const words = ar ? { in: "متوفر", out: "نفد المخزون", unknown: "غير معروف", none: "لم تُدخل بعد" } : { in: "In stock", out: "Out of stock", unknown: "Unknown", none: "Not entered yet" };
    const zero = await says("linen-sheet", "out", words.out, ar ? "0 قطعة" : "0 pieces"), absent = await says("desk-lamp", "unknown", words.unknown, words.none);
    assert.ok(!zero.includes(words.none) && !zero.includes(words.unknown), "zero is a counted number");
    assert.ok(!absent.includes(words.out) && !/(^|\s)0(\s|$)/.test(absent), "no number is no zero");
    await says("oak-chair", "in", words.in, ar ? "420 قطعة" : "420 pieces");
    await says("tape-roll", "in", words.in, ar ? "قطعة واحدة" : "1 piece");
    await says("steel-pin", "in", "9,007,199,254,740,991");
    await says("cotton-shirt", "in", ar ? "5 قطع" : "5 pieces");
    await says("cloth-bag", "unknown", ar ? "مسودة" : "Draft");
    assert.equal(await row("gift-box").count(), 0, "an archived product is not listed");
    assert.equal(await page.locator("main table").locator("button, a, input, select, [contenteditable]").count(), 0, "nothing in the list can be changed");
    await sound(page, width, "main");
    await shot(page, `states-${lang}-${width}`, true);

    // The filters, alone and together, and a loaded page that keeps them.
    await rest(page);
    await choice(page).selectOption("out");
    await shows(page, ["linen-sheet"], { stock: "out" }, "only the counted zero");
    await choice(page).selectOption("in");
    await shows(page, ["cotton-shirt", "long-box", "steel-pin", "tape-roll", "oak-chair"], { stock: "in" }, "what is in stock");
    await search(page).fill(ar ? "بلوط" : "OAK");
    await shows(page, ["oak-chair"], { stock: "in", search: ar ? "بلوط" : "OAK" }, "a name and a state");
    assert.deepEqual(await figures(), ["16", "5", "1", "10"], "the figures stay those of the store");
    await page.reload();
    await seen.ready();
    assert.deepEqual([await search(page).inputValue(), await choice(page).inputValue()], [ar ? "بلوط" : "OAK", "in"]);
    await search(page).fill("gift box");
    await shows(page, [], { search: "gift box" }, "nothing");
    await shot(page, `empty-${lang}-${width}`, true);
    await rest(page);
    await page.locator("main section").getByRole("button").click();
    await shows(page, newest, { search: "", stock: "" }, "everything again");

    // Pages, and a page past the end.
    await seen.go("/supplier/products?store=sup-one&page=9");
    await shows(page, newest.slice(10), { page: "2" }, "the last page takes the place of page 9");
    await page.goBack();
    await seen.ready();
    return seen;
  };
  /** The whole page is refused, in the plain address, in a store's and with a filter. */
  const refused = (name, lang, width, paths) => async () => {
    const seen = await open(name, lang, width), { page, go } = seen;
    for (const path of paths) {
      await go(path);
      assert.match(await page.locator("main").innerText(), denied[lang], path);
      await nothingOf(page);
    }
    await sound(page, width, "main");
    await shot(page, `refused-${name}-${lang}-${width}`, true);
    return seen;
  };
  const own = ["/supplier/products", "/supplier/products?store=sup-one", "/supplier/products?store=sup-one&stock=out"];

  await run({
    "journey ar 1366": journey("ar", 1366),
    "journey en 1366": journey("en", 1366),
    "journey ar 390": journey("ar", 390),
    "journey en 390": journey("en", 390),
    "no right to the products": refused("supplierWithout", "en", 390, own),
    "the products and not the stock": refused("supplierReads", "ar", 1366, own),
    "a stock right of an earlier membership": refused("supplierWriter", "en", 1366, own),
    "another store in the address": refused("supplierEmpty", "en", 1366, own.slice(1)),
    "a store without products": async () => {
      const seen = await open("supplierEmpty", "en", 390), { page, go } = seen;
      await go("/supplier/products");
      assert.match(await page.locator("main").innerText(), /This store has no products yet/);
      assert.deepEqual(await page.locator("main li[data-state] b").allInnerTexts(), ["0", "0", "0", "0"]);
      await sound(page, 390, "main");
      return seen;
    },
    "two stores": async () => {
      const seen = await open("supplierTwo", "en", 390), { page, go } = seen;
      await go("/supplier/products");
      await page.locator('main ul a[href="/supplier/products?store=sup-empty"]').click();
      await page.waitForURL(url => url.searchParams.get("store") === "sup-empty");
      return seen;
    },
    "the supplier's home still refuses who has no dashboard right": async () => {
      const seen = await open("supplier", "en", 1366), { page } = seen;
      await page.goto(origin + "/supplier/home", { waitUntil: "load" });
      await settle(page);
      const text = await page.locator("body").innerText();
      console.log("     home says: " + text.replace(/\s+/g, " ").slice(0, 300));
      assert.ok(!text.includes("Oak chair"));
      // Its own refusal may arrive with an error status, which the browser writes down.
      seen.errors.length = 0;
      return seen;
    },
  }, {
    // Last and alone: the database and the rights belong to every case.
    "a failed read, and the way back": async () => {
      const seen = await open("supplier", "en", 390), { page, go } = seen;
      await admin(`ALTER FUNCTION ${list} RENAME TO list_products_away`);
      try {
        await go("/supplier/products?store=sup-one");
        assert.match(await page.locator("main").innerText(), /This page could not be loaded just now/);
        await nothingOf(page);
        await sound(page, 390, "main");
        await shot(page, "failed-en-390", true);
      } finally { await admin(`ALTER FUNCTION ${list.replace("list_products", "list_products_away")} RENAME TO list_products`); }
      await page.locator("main").getByRole("link", { name: "Load the page again" }).click();
      await shows(page, newest.slice(0, 10), {}, "the list is back");
      return seen;
    },
    "the stock right withdrawn while the page is open": async () => {
      const seen = await open("supplier", "en", 1366), { page, go } = seen;
      await go("/supplier/products?store=sup-one");
      await shows(page, newest.slice(0, 10), {}, "open");
      await admin("DELETE FROM inventory.entitlements WHERE user_id=$1", [people.supplier.accountId]);
      await page.evaluate(() => dispatchEvent(new Event("focus")));
      await page.getByText(denied.en).waitFor();
      await nothingOf(page);
      return seen;
    },
  });
  assert.equal(await stock(), before, "reading changed no product and no stock");
  console.log("Products and stock are the same before and after.");
}
