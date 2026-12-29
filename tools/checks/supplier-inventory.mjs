// The supplier reads its stock: zero, a number and no number, search, filter and pages, refusals and a failed read.
// And its settings: from how many pieces down a product is low, also when two people share the store or the browser.
// After a build: node tools/app-local.mjs <free port> tools/checks/supplier-inventory.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { form, value } from "../../tests/fixtures/product-options.mjs";
import { addSuppliers } from "../../tests/fixtures/supplier-people.mjs";
import { openBrowser } from "./supplier-browser.mjs";

const title = { ar: "المنتجات", en: "Products" };
const denied = { ar: /ليست لديك صلاحية لفتح هذه الصفحة/, en: /You do not have the right to open this page/ };
const list = "souqak.list_supplier_stock(text,text,integer,integer)";

export default async function check({ origin, as, database, addPerson }) {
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
  // Five of one size, and nobody counted the other: not five, and not zero.
  await product("wool-scarf", "وشاح صوف", "Wool scarf");
  assert.equal((await ask("souqak.save_product_options($1,0,$2::jsonb)", ["wool-scarf", JSON.stringify({ options: [size.term.id],
    combinations: size.term.values.map((one, n) => ({ valueIds: [one.id], sku: null, priceMinor: 12050, originalPriceMinor: 12050, ...(n === 0 && { onHand: 5 }) })) })])).outcome, "ok");

  // The last two cases have a person each, with the rights of "supplier". An account may sign in five times a minute, and for "supplier"
  // these are used up: once when it is made, and once in each of the four journeys.
  for (const name of ["supplierFails", "supplierLeaves"]) {
    people[name] = await addPerson(name);
    await admin("INSERT INTO souqak.memberships (user_id, merchant_id, active, permissions) SELECT $1, merchant_id, active, permissions FROM souqak.memberships WHERE user_id=$2 AND merchant_id='sup-one'", [people[name].accountId, people.supplier.accountId]);
  }

  // The right to the products, and the stock right that belongs to one version of a membership.
  const give = (name, store) => admin("UPDATE souqak.memberships SET permissions=array_append(permissions,'supplier.catalog.read') WHERE user_id=$1 AND merchant_id=$2", [people[name].accountId, store]);
  const entitle = (name, store, version = store + "-v1") => admin("INSERT INTO inventory.entitlements VALUES ($1,$2,$3,'inventory.read')", [people[name].accountId, store, version]);
  const team = { "sup-one": ["supplier", "supplierReads", "supplierWriter", "supplierTwo", "supplierWithout", "supplierFails", "supplierLeaves"], "sup-empty": ["supplierEmpty", "supplierTwo"] };
  for (const [store, names] of Object.entries(team)) {
    await admin("INSERT INTO team_private.state (merchant_id, payload) VALUES ($1,$2)", [store,
      JSON.stringify({ members: names.map(name => [people[name].accountId, { membershipVersion: store + "-v1" }]), pending: [], events: [] })]);
    for (const name of names) {
      if (name !== "supplierWithout") await give(name, store);
      if (name === "supplierWriter") await entitle(name, store, "earlier"); else if (name !== "supplierReads") await entitle(name, store);
    }
  }

  // Stores of their own for the settings, because each has one number. The people of a store all work in it, with the rights of their name.
  const both = ["supplier.catalog.read", "supplier.stock.write"], settings = {};
  async function addSettingsStore(name, extra = {}) {
    const store = "set-" + name, cast = { first: both, second: both, reader: ["supplier.catalog.read"], ...extra }, members = [];
    await admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1,true,'supplier',$2)", [store, "مورد " + name]);
    for (const [who, permissions] of Object.entries(cast)) {
      const id = store + "-" + who;
      people[id] = await addPerson(id);
      await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [people[id].accountId, store, permissions]);
      await admin("INSERT INTO inventory.entitlements VALUES ($1,$2,'v1','inventory.read')", [people[id].accountId, store]);
      members.push([people[id].accountId, { membershipVersion: "v1" }]);
    }
    await admin("INSERT INTO team_private.state (merchant_id, payload) VALUES ($1,$2)", [store, JSON.stringify({ members, pending: [], events: [] })]);
    for (const [n, units] of [0, 1, 5, 6, null].entries()) {
      const id = `${store}-${n}`;
      await admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar, description_en, category, brand, price_halalas,
        original_halalas, rating, store_label, cost_halalas) VALUES ($1,$2,$1,true,$3,$4,'وصف','Text','home','brand',12050,12050,4,'store',100)`, [id, store, `سلعة ${n}`, `Item ${n}`]);
      if (units !== null) await admin("INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ($1,$2,$3,1)", [id, store, units]);
    }
    settings[name] = store;
  }
  for (const name of ["ar-1366", "en-1366", "ar-390", "en-390", "ar-320", "reader", "switch", "away"]) await addSettingsStore(name);
  /** The stored number, its revision, and who changed it how often. */
  const facts = async store => (await admin(`SELECT (SELECT units FROM souqak.stock_thresholds WHERE merchant_id=$1) AS units, (SELECT revision::int FROM souqak.stock_thresholds WHERE merchant_id=$1) AS revision,
    (SELECT count(*)::int FROM souqak.setting_history WHERE merchant_id=$1 AND subject='stock_threshold') AS lines,
    (SELECT actor FROM souqak.setting_history WHERE merchant_id=$1 AND subject='stock_threshold' ORDER BY id DESC LIMIT 1) AS actor`, [store]))[0];
  /** Somebody of the store saves, past the page. */
  const saves = async (store, who, units) => {
    const { rows: [{ answer }] } = await database.query({ personId: people[`${store}-${who}`].accountId, businessId: store }, "SELECT souqak.save_stock_threshold($1,$2) AS answer", [units, (await facts(store)).revision ?? 0]);
    assert.equal(answer.outcome, "ok", JSON.stringify(answer));
  };
  const stock = async () => JSON.stringify([await admin("SELECT * FROM inventory.stock ORDER BY product_id"), await admin("SELECT * FROM souqak.product_combinations ORDER BY id"), await admin("SELECT id, revision::text FROM souqak.products ORDER BY id")]);
  const before = await stock();
  const newest = (await admin("SELECT id FROM souqak.products WHERE merchant_id='sup-one' AND archived_at IS NULL ORDER BY number DESC")).map(({ id }) => id);
  assert.equal(newest.length, 17);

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
    const wanted = ["17", "5", ar ? "لم يُحدد" : "Not set", "1", "11"];
    assert.deepEqual(await figures(), wanted);
    assert.equal(await page.locator("main [data-threshold]").getAttribute("data-threshold"), "none");
    assert.equal(await page.locator("main [data-threshold] a").getAttribute("href"), "/supplier/settings?store=sup-one");
    assert.deepEqual(await choice(page).locator("option").evaluateAll(all => all.map(one => one.value)), ["", "in", "out"], "nothing can be low yet");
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
    assert.ok(!/5/.test((await says("wool-scarf", "unknown", words.unknown, words.none)).replace("120.50", "").replace(/#\d+/, "")), "no sum of a part");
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
    assert.deepEqual(await figures(), wanted, "the figures stay those of the store");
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

  // ---------------------------------------------------------------- The settings
  const box = page => page.locator("#low-units"), now = page => page.locator("#low-now"), alert = page => page.locator('main form [role="alert"]'), done = page => page.locator('main form [role="status"]');
  const button = (page, type) => page.locator(`main form button[type="${type}"]`), focused = page => page.evaluate(() => document.activeElement?.id || document.activeElement?.getAttribute("type"));
  const shownNow = (page, units) => page.waitForFunction(units => document.querySelector("#low-now")?.dataset.units === units && !document.querySelector('main form[aria-busy="true"]'), String(units));
  const settingsPage = store => "/supplier/settings?store=" + store, api = "**/api/supplier/stock-threshold/**";
  /** A refused save and a cut line are written down by the browser itself. Nothing else may be. */
  const expected = seen => { assert.deepEqual(seen.errors.filter(one => !/^Failed to load resource/.test(one)), []); seen.errors.length = 0; };

  const thresholdJourney = (lang, width) => async () => {
    const store = settings[`${lang}-${width}`], seen = await open(store + "-first", lang, width), { page, go } = seen, ar = lang === "ar", picture = name => shot(page, `settings-${name}-${lang}-${width}`, true);
    const press = type => button(page, type).click(), says = async (text, what) => assert.match(await alert(page).innerText(), text, what);
    await go("/supplier/products?store=" + store);
    await page.locator("main [data-threshold] a").click();
    await page.waitForURL(url => url.pathname === "/supplier/settings");
    await seen.ready();
    await shownNow(page, "none");
    assert.equal(await button(page, "button").count(), 0, "nothing to take away yet");
    await sound(page, width, "main");
    await picture("unset");

    for (const [typed, text] of [["", ar ? /اكتب عدد القطع/ : /Write a number of pieces/], ["0", ar ? /أصغر عدد هو 1/ : /smallest number is 1/], ["1.5", ar ? /عددًا صحيحًا/ : /whole number/], ["1000001", /1,000,000/]]) {
      await box(page).fill(typed);
      await press("submit");
      await says(text, typed);
      assert.deepEqual([await box(page).inputValue(), await focused(page), await box(page).getAttribute("aria-invalid")], [typed, "low-units", "true"], "what was typed stays");
    }
    await sound(page, width, "main");
    await picture("wrong");
    assert.equal((await facts(store)).units, null);

    // Two, in the digits of the language. The Arabic sentence names the number and no dual.
    await box(page).fill(ar ? "٢" : "2");
    await press("submit");
    await shownNow(page, 2);
    assert.match(await now(page).innerText(), ar ? /من 1 إلى 2\./ : /1 to 2 pieces are left/);
    assert.ok((await done(page).innerText()).trim());
    assert.deepEqual([await box(page).inputValue(), await focused(page)], ["2", "submit"], "the focus stays where it was pressed");
    await sound(page, width, "main");
    await picture("saved");
    await page.reload();
    await seen.ready();
    assert.deepEqual([await box(page).inputValue(), (await facts(store)).units], ["2", 2]);

    // Somebody else was faster. Then the same without being able to read the new number.
    await saves(store, "second", 4);
    await box(page).fill("7");
    await press("submit");
    await shownNow(page, 4);
    await says(ar ? /ظاهر أعلاه/ : /shown above/);
    assert.deepEqual([await box(page).inputValue(), (await facts(store)).units], ["7", 4]);
    await saves(store, "second", 3);
    const noRead = route => route.request().method() === "GET" ? route.abort() : route.continue();
    await page.route(api, noRead);
    await press("submit");
    await shownNow(page, "unknown");
    await says(ar ? /لم نتمكن من قراءة/ : /could not be read/);
    assert.ok(!/[34]/.test(await now(page).innerText()), "no number that may be old");
    assert.deepEqual([await box(page).inputValue(), (await facts(store)).units], ["7", 3]);
    await picture("unread");
    await page.unroute(api, noRead);
    await press("submit");
    await shownNow(page, 3);
    // An answer that never came, for a save that did not arrive either.
    const cut = route => route.abort();
    await page.route(api, cut);
    await press("submit");
    await shownNow(page, "unknown");
    await says(ar ? /لم يصلنا رد/ : /No answer came back/);
    await page.unroute(api, cut);
    await press("submit");
    await shownNow(page, 7);

    // What is typed during a save stays, and a second press then says nothing wrong.
    let release;
    const held = new Promise(go => { release = go; }), slow = async route => { if (route.request().method() === "POST") await held; await route.continue(); };
    await page.route(api, slow);
    await box(page).fill("5");
    await press("submit");
    await page.locator('main form[aria-busy="true"]').waitFor();
    await box(page).fill("");
    await box(page).press("Enter");
    assert.equal((await alert(page).innerText()).trim(), "", "no error during a save");
    await box(page).fill("9");
    release();
    await shownNow(page, 5);
    assert.deepEqual([await box(page).inputValue(), await focused(page), (await facts(store)).units], ["9", "low-units", 5]);
    await page.unroute(api, slow);

    // The list with a number: 1 to 5 is low, 6 is not.
    await go("/supplier/products?store=" + store);
    assert.deepEqual(await page.locator("main li[data-state] b").allInnerTexts(), ["5", "1", "2", "1", "1"]);
    await sound(page, width, "main");
    await shot(page, `low-${lang}-${width}`, true);
    await rest(page);
    await choice(page).selectOption("low");
    await shows(page, [2, 1].map(n => `${store}-${n}`), { stock: "low" }, "one and five pieces");

    // Taking the number away: refused, the focus stays on the button. Done, the button is gone and the field has it.
    await go(settingsPage(store));
    await saves(store, "second", 8);
    await press("button");
    await shownNow(page, 8);
    assert.deepEqual([await focused(page), (await facts(store)).units], ["button", 8]);
    await press("button");
    await shownNow(page, "none");
    assert.deepEqual([await focused(page), await box(page).inputValue(), await button(page, "button").count(), (await facts(store)).units], ["low-units", "", 0, null]);
    await sound(page, width, "main");
    await picture("removed");
    expected(seen);
    return seen;
  };

  /** The page of the first person stays open while somebody else signs in in another tab of the same browser. */
  async function takeOver(name, next) {
    const store = settings[name];
    await saves(store, "second", 437);
    const seen = await open(store + "-first", "en", 1366), { page } = seen;
    await seen.go(settingsPage(store));
    await box(page).fill("12");
    const start = await facts(store), other = await seen.context.newPage();
    other.setDefaultTimeout(12_000);
    await other.goto(origin + settingsPage(store));
    await settle(other);
    await other.getByRole("button", { name: "Log out" }).click();
    await other.waitForURL(url => url.pathname === "/sign-in");
    await settle(other);
    await other.fill("#email", people[next].email);
    await other.fill("#password", people[next].password);
    await other.press("#password", "Enter");
    await other.waitForURL(url => url.pathname !== "/sign-in");
    await other.close();
    console.log(`     ${name} before: ${JSON.stringify(start)}`);
    assert.equal(await box(page).inputValue(), "12", "the page of the first person was not loaded again");
    await button(page, "submit").click();
    await alert(page).getByText("Another account is signed in on this browser now. Nothing was saved.").waitFor();
    const saved = await facts(store);
    console.log(`     ${name} after Save on the old page: ${JSON.stringify(saved)}`);
    assert.deepEqual(saved, start);
    await shot(page, `switch-${name}-refused`, true);
    // What the server sends to whoever is signed in now.
    const sent = [];
    page.on("response", response => { if (new URL(response.url()).pathname === "/supplier/settings") sent.push(response.text()); });
    await page.locator("button.language").click();
    await page.waitForFunction(() => /[\u0600-\u06ff]/.test(document.querySelector("main h1")?.textContent ?? "") && !document.querySelector('main [aria-busy="true"]'));
    await settle(page);
    const refreshed = await facts(store);
    console.log(`     ${name} after the language switch: ${JSON.stringify(refreshed)}, field: ${await box(page).count() ? await box(page).inputValue() : "none"}`);
    assert.deepEqual(refreshed, start);
    await shot(page, `switch-${name}-refreshed`, true);
    return { seen, store, start, sent: await Promise.all(sent) };
  }
  const own = ["/supplier/products", "/supplier/products?store=sup-one", "/supplier/products?store=sup-one&stock=out"];

  await run({
    "journey ar 1366": journey("ar", 1366),
    "journey en 1366": journey("en", 1366),
    "journey ar 390": journey("ar", 390),
    "journey en 390": journey("en", 390),
    "settings ar 1366": thresholdJourney("ar", 1366),
    "settings en 1366": thresholdJourney("en", 1366),
    "settings ar 390": thresholdJourney("ar", 390),
    "settings en 390": thresholdJourney("en", 390),
    "settings ar 320": thresholdJourney("ar", 320),
    "the number to read, without the right to change it": async () => {
      const store = settings.reader, seen = await open(store + "-reader", "en", 390), { page, go } = seen;
      await saves(store, "first", 5);
      await go(settingsPage(store));
      await shownNow(page, 5);
      assert.equal(await page.locator("main form, main input, main button").count(), 0, "nothing to change");
      assert.match(await page.locator("main").innerText(), /can see this setting but not change it/);
      await sound(page, 390, "main");
      await shot(page, "settings-reader-en-390", true);
      return seen;
    },
    "account switch, both in the store": async () => {
      const { seen, store, start } = await takeOver("switch", "set-switch-second"), { page } = seen;
      assert.equal(await box(page).inputValue(), "437", "the draft of the first person is gone");
      await box(page).fill("21");
      await button(page, "submit").click();
      await shownNow(page, 21);
      const end = await facts(store);
      console.log(`     switch after the second person saved: ${JSON.stringify(end)}`);
      assert.deepEqual(end, { units: 21, revision: start.revision + 1, lines: start.lines + 1, actor: people["set-switch-second"].accountId });
      expected(seen);
      return seen;
    },
    "account switch, the next one works elsewhere": async () => {
      const { seen, sent } = await takeOver("away", "supplierEmpty"), { page } = seen;
      const text = await page.locator("body").innerText();
      assert.match(text, denied.ar);
      assert.ok(!text.includes("437"), "the number of the store is not shown");
      // The scripts of the first load, which the first person was sent, stay in the page.
      assert.ok(sent.length && sent.every(one => one.length && !one.includes("437") && !one.includes("set-away-first")), "and it is not sent");
      const left = await page.evaluate(() => { document.querySelectorAll("script").forEach(one => one.remove()); return document.documentElement.outerHTML.includes("437"); });
      assert.equal(left, false, "outside those scripts it is nowhere");
      assert.equal(await box(page).count(), 0);
      expected(seen);
      return seen;
    },
    "no right to the products": refused("supplierWithout", "en", 390, own),
    "the products and not the stock": refused("supplierReads", "ar", 1366, own),
    "a stock right of an earlier membership": refused("supplierWriter", "en", 1366, own),
    "another store in the address": refused("supplierEmpty", "en", 1366, own.slice(1)),
    "a store without products": async () => {
      const seen = await open("supplierEmpty", "en", 390), { page, go } = seen;
      await go("/supplier/products");
      assert.match(await page.locator("main").innerText(), /This store has no products yet/);
      assert.deepEqual(await page.locator("main li[data-state] b").allInnerTexts(), ["0", "0", "Not set", "0", "0"]);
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
    "the supplier's home names no product to a person without all of its rights": async () => {
      const seen = await open("supplierWithout", "en", 1366), { page, go } = seen;
      await go("/supplier/home?store=sup-one");
      assert.match(await page.locator("main").innerText(), denied.en);
      assert.ok(!(await page.locator("body").innerText()).includes("Oak chair"));
      return seen;
    },
  }, {
    // Last and alone: the database and the rights belong to every case.
    "a failed read, and the way back": async () => {
      const seen = await open("supplierFails", "en", 390), { page, go } = seen;
      await admin(`ALTER FUNCTION ${list} RENAME TO list_supplier_stock_away`);
      try {
        await go("/supplier/products?store=sup-one");
        assert.match(await page.locator("main").innerText(), /This page could not be loaded just now/);
        await nothingOf(page);
        await sound(page, 390, "main");
        await shot(page, "failed-en-390", true);
      } finally { await admin(`ALTER FUNCTION ${list.replace("list_supplier_stock", "list_supplier_stock_away")} RENAME TO list_supplier_stock`); }
      await page.locator("main").getByRole("link", { name: "Load the page again" }).click();
      await shows(page, newest.slice(0, 10), {}, "the list is back");
      return seen;
    },
    "the stock right withdrawn while the page is open": async () => {
      const seen = await open("supplierLeaves", "en", 1366), { page, go } = seen;
      await go("/supplier/products?store=sup-one");
      await shows(page, newest.slice(0, 10), {}, "open");
      await admin("DELETE FROM inventory.entitlements WHERE user_id=$1", [people.supplierLeaves.accountId]);
      await page.evaluate(() => dispatchEvent(new Event("focus")));
      await page.getByText(denied.en).waitFor();
      await nothingOf(page);
      return seen;
    },
  });
  assert.equal(await stock(), before, "reading changed no product and no stock");
  console.log("Products and stock are the same before and after.");
}
