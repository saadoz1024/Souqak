// SUP-016: from a listed factory to a manufacturing draft, in Chrome.
// Run with node tools/app-local.mjs 3196 tools/checks/supplier-factory-draft.mjs. See supplier-browser.mjs for pictures and single cases.
import assert from "node:assert/strict";
import { factoryProfiles } from "../../lib/demo-factories.ts";
import { openBrowser } from "./supplier-browser.mjs";

const store = "intent-supplier", second = "intent-second", both = "intent-both";
const read = "supplier.manufacturing.read", write = "supplier.manufacturing.write";
const words = {
  en: { draft: "Start a manufacturing draft", unsent: "Nothing is sent to the factory and nothing is booked.", gone: "This factory is not available to your store now.", denied: "You do not have the right to open this page.",
    lost: "You no longer have the right to this store's manufacturing drafts.", save: "Save as a draft", saved: "The draft is saved.", notAvailable: "This factory is no longer available." },
  ar: { draft: "ابدأ مسودة طلب تصنيع", unsent: "لا يُرسل شيء إلى المصنع ولا يُحجز شيء.", save: "حفظ كمسودة", saved: "حُفظت المسودة." },
};
const [cedar, dune] = ["cedar-compass", "folded-dune"].map(id => factoryProfiles.find(one => one.id === id));
const hidden = factoryProfiles.find(({ listed }) => !listed);
const listAt = (at, factory) => "/supplier/factories?store=" + at + (factory ? "&factory=" + factory : "");
const draftAt = (at, factory) => "/supplier/manufacturing?store=" + at + "&factory=" + factory;

export default async function check({ origin, people, addPerson, as }) {
  const admin = (sql, values) => as(null, sql, values);
  for (const id of [store, second, both]) await admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1,true,'supplier',$2)", [id, id === store ? "Sample Supplier" : id]);
  for (const [index, { listed, ...profile }] of factoryProfiles.entries()) {
    const maker = "intent-maker-" + index;
    await admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1,true,'factory',$1)", [maker]);
    await admin("INSERT INTO directory.profiles (merchant_id, kind, profile, active) VALUES ($1,'factory',$2,true)", [maker, JSON.stringify(profile)]);
    if (listed) await admin("UPDATE directory.profiles SET listed=true, approved_revision=revision WHERE merchant_id=$1", [maker]);
  }
  /** Somebody who sees the factories of these stores, with these further rights. */
  async function person(name, rights, stores = [store]) {
    const { accountId } = await addPerson(name);
    for (const at of stores) {
      await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [accountId, at, rights]);
      await admin("INSERT INTO dashboard.entitlements VALUES ($1,$2,'supplier','home')", [accountId, at]);
      await admin("INSERT INTO directory.entitlements VALUES ($1,$2,'supplier.factories.read')", [accountId, at]);
    }
    return accountId;
  }
  const rights = (id, permissions) => admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [id, permissions]);
  const maker = await person("intentMaker", [read, write]);
  await person("intentPhone", [read, write]);
  await person("intentOwn", [read, write], [both]);
  await person("intentTwo", [read, write], [store, second]);
  await person("intentReads", [read]);
  await person("intentWrites", [write]);
  const leaver = await person("intentLeaver", [read, write]);
  const unlisted = await person("intentUnlisted", [read, write]);
  const { accountId: blind } = await addPerson("intentBlind");
  await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [blind, store, [read, write]]);

  /** Everything that a draft, a request or a booking would leave behind, per table. */
  const tables = ["requests", "offers", "batches", "events", "keys"];
  const rows = async result => (await result).rows ?? await result;
  const stored = async () => {
    const [row] = await rows(admin(`SELECT ${tables.map(one => `(SELECT count(*)::int FROM manufacturing.${one}) AS ${one}`).join()}, (SELECT count(*)::int FROM souqak.notifications WHERE kind LIKE 'factory.%') AS notices`));
    return row;
  };
  const { open, run, shot, sound } = await openBrowser({ origin, world: { people } });
  const main = page => page.locator("main");
  const text = page => main(page).innerText();
  /** The refusal, in words, with no name of any factory in the whole answer. */
  async function refused(at, address, said, names = [cedar, dune, hidden]) {
    await at.go(address);
    assert.ok((await text(at.page)).includes(said), `${address} says "${said}"`);
    const html = await (await at.page.request.get(origin + address)).text();
    for (const { name } of names) for (const one of [name.en, name.ar]) assert.ok(!html.includes(one), `${address} does not name ${one}`);
    assert.equal(await at.page.getByRole("button", { name: words.en.save }).count(), 0);
  }

  await run({
    "way-in-and-back": async () => {
      const at = await open("intentMaker", "en", 1366), { page } = at, before = await stored();
      await at.go("/supplier/overview?store=" + store);
      await page.getByRole("link", { name: "Factories", exact: true }).click();
      await page.waitForURL(origin + listAt(store));
      await at.ready();
      assert.equal(await page.getByRole("link", { name: words.en.draft }).count(), 0, "the list offers no draft");
      const card = page.getByTestId("factory-card").filter({ hasText: dune.name.en }).getByTestId("factory-open");
      await card.focus();
      await page.keyboard.press("Enter");
      assert.equal(new URL(page.url()).searchParams.get("factory"), dune.id);
      const link = page.getByRole("link", { name: words.en.draft });
      assert.ok((await text(page)).includes(words.en.unsent));
      await sound(page, 1366, "main");
      // From the heading the first stop is the link: only the Back button stands before it.
      await page.keyboard.press("Tab");
      assert.equal(await link.evaluate(node => node === document.activeElement), true);
      await page.keyboard.press("Enter");
      await page.waitForURL(origin + draftAt(store, dune.id));
      await at.ready();
      assert.ok((await text(page)).includes(dune.name.en) && (await text(page)).includes(dune.city.en), "the draft shows name and city");
      assert.ok(!(await text(page)).includes(cedar.name.en));
      await page.goBack();
      await at.ready();
      assert.equal(page.url(), origin + listAt(store, dune.id), "one press goes back");
      assert.ok((await page.getByTestId("factory-profile").innerText()).includes(dune.name.en));
      await page.getByTestId("factory-back").click();
      assert.equal(page.url(), origin + listAt(store));
      assert.equal(await card.evaluate(node => node === document.activeElement), true, "the focus is on the card of this factory");
      await page.goBack();
      await page.waitForURL(url => url.pathname === "/supplier/overview");
      assert.deepEqual(await stored(), before, "opening and leaving stored nothing");
      return at;
    },
    "languages-and-sizes": async () => {
      await Promise.all(["ar", "en"].flatMap(lang => [390, 1366].map(async width => {
        const at = await open("intentPhone", lang, width), { page } = at, end = `${lang}-${width}`;
        await at.go(listAt(store));
        await shot(page, "entrance-list-" + end, true);
        await at.go(listAt(store, cedar.id));
        const link = page.getByRole("link", { name: words[lang].draft });
        assert.ok((await text(page)).includes(words[lang].unsent));
        await shot(page, "entrance-profile-" + end, true);
        await sound(page, width, "main");
        await link.click();
        await page.waitForURL(origin + draftAt(store, cedar.id));
        await at.ready();
        assert.ok((await text(page)).includes(cedar.name[lang]) && (await text(page)).includes(cedar.city[lang]));
        await shot(page, "entrance-draft-" + end, true);
        assert.deepEqual(at.errors, []);
        await at.context.close();
      })));
    },
    "unknown-unlisted-repeated": async () => {
      const at = await open("intentMaker", "en", 1366), before = await stored();
      for (const asked of [hidden.id, "no-such-factory", "CEDAR-COMPASS", cedar.id + "&factory=" + cedar.id, cedar.id + "&factory=" + dune.id])
        await refused(at, draftAt(store, asked), words.en.gone);
      for (const asked of [hidden.id, "no-such-factory", cedar.id + "&factory=" + dune.id]) {
        await at.go(listAt(store, asked));
        assert.equal(await at.page.getByTestId("factory-profile").count(), 0, asked + " opens the plain list");
      }
      assert.deepEqual(await stored(), before);
      return at;
    },
    "rights": async () => {
      for (const name of ["intentReads", "intentWrites"]) {
        const at = await open(name, "en", 1366);
        await at.go(listAt(store, cedar.id));
        assert.equal(await at.page.getByTestId("factory-profile").count(), 1, name + " may see the factory");
        if (name === "intentReads") await shot(at.page, "entrance-profile-without-draft-rights-en-1366", true);
        assert.equal(await at.page.getByRole("link", { name: words.en.draft }).count(), 0, name + " is offered no draft");
        await refused(at, draftAt(store, cedar.id), words.en.denied);
        assert.deepEqual(at.errors, []);
        await at.context.close();
      }
      // The draft rights without the right to the factories, and another store.
      const at = await open("intentBlind", "en", 1366);
      await refused(at, draftAt(store, cedar.id), words.en.denied);
      await refused(at, listAt(store, cedar.id), words.en.denied);
      await refused(at, draftAt(second, cedar.id), words.en.denied);
      return at;
    },
    "signed-out": async () => {
      const at = await open(null, "en", 1366);
      for (const address of [listAt(store, cedar.id), draftAt(store, cedar.id)]) {
        const first = await at.page.goto(origin + address);
        assert.ok(!(await first.text()).includes(cedar.name.en), "the first answer names no factory");
        // The draft page streams, so its way to the sign-in comes after the load.
        await at.page.waitForURL(({ pathname }) => pathname === "/sign-in");
        const url = new URL(at.page.url());
        assert.equal(url.pathname, "/sign-in");
        assert.equal(url.searchParams.get("next"), address, "signing in comes back here");
        assert.ok(!(await at.page.content()).includes(cedar.name.en));
      }
      return at;
    },
    "lost-factory-right": async () => {
      const at = await open("intentUnlisted", "en", 1366), { page } = at, before = await stored();
      const take = () => admin("DELETE FROM directory.entitlements WHERE user_id=$1", [unlisted]);
      await at.go(draftAt(store, cedar.id));
      await take();
      await page.evaluate(() => dispatchEvent(new Event("focus")));
      await page.getByText(words.en.lost, { exact: false }).waitFor();
      assert.ok(!(await text(page)).includes(cedar.name.en));
      // Without a new focus the loss is noticed at the save.
      await admin("INSERT INTO directory.entitlements VALUES ($1,$2,'supplier.factories.read')", [unlisted, store]);
      await at.go(draftAt(store, cedar.id));
      await take();
      await page.getByRole("button", { name: words.en.save }).click();
      await page.getByText(words.en.lost, { exact: false }).waitFor();
      assert.deepEqual(await stored(), before, "nothing was stored");
      at.errors.splice(0, at.errors.length, ...at.errors.filter(one => !one.includes("403")));
      return at;
    },
    "two-stores": async () => {
      const at = await open("intentTwo", "en", 1366), { page } = at;
      await at.go("/supplier/factories?factory=" + cedar.id);
      assert.equal(await page.getByTestId("factory-profile").count(), 0);
      await main(page).getByRole("link", { name: second }).click();
      await page.waitForURL(origin + listAt(second));
      await at.ready();
      assert.equal(await page.getByTestId("factory-profile").count(), 0, "the choice drops the factory");
      await page.getByTestId("factory-card").filter({ hasText: cedar.name.en }).getByTestId("factory-open").click();
      assert.equal(new URL(await page.getByRole("link", { name: words.en.draft }).getAttribute("href"), origin).searchParams.get("store"), second);
      return at;
    },
    "lost-access": async () => {
      const at = await open("intentLeaver", "en", 1366), { page } = at;
      await at.go(listAt(store, cedar.id));
      await page.getByRole("link", { name: words.en.draft }).click();
      await page.waitForURL(origin + draftAt(store, cedar.id));
      await at.ready();
      const before = await stored();
      await rights(leaver, [read]);
      await page.evaluate(() => dispatchEvent(new Event("focus")));
      await page.getByText(words.en.lost, { exact: false }).waitFor();
      assert.ok(!(await text(page)).includes(cedar.name.en), "the factory leaves the screen");
      assert.deepEqual(await stored(), before, "the draft that was open is discarded");
      // Back reads the rights again: the factory may be seen, the way to a draft is gone.
      await page.goBack();
      await at.ready();
      assert.equal(await page.getByTestId("factory-profile").count(), 1);
      assert.equal(await page.getByRole("link", { name: words.en.draft }).count(), 0);
      await admin("DELETE FROM directory.entitlements WHERE user_id=$1", [leaver]);
      await rights(leaver, [read, write]);
      await refused(at, draftAt(store, cedar.id), words.en.denied);
      // The refusals are answers of the server that the browser notes by itself.
      at.errors.splice(0, at.errors.length, ...at.errors.filter(one => !one.includes("403")));
      return at;
    },
  }, {
    // Alone at the end, because a factory closes for everybody.
    "saved-then-closed": async () => {
      const at = await open("intentMaker", "en", 1366), { page } = at, before = await stored();
      await at.go(draftAt(store, dune.id));
      await page.getByRole("button", { name: words.en.save }).click();
      await page.getByText(words.en.saved, { exact: false }).waitFor();
      const after = await stored(), draft = new URL(page.url()).searchParams.get("draft");
      assert.deepEqual([after.requests - before.requests, after.offers, after.batches, after.notices], [1, before.offers, before.batches, before.notices], "one draft and no work for a factory");
      const [saved] = await rows(admin("SELECT merchant_id, status, factories FROM manufacturing.requests WHERE id=$1", [draft]));
      assert.deepEqual(saved, { merchant_id: store, status: "draft", factories: [dune.id] });
      await admin("UPDATE manufacturing.requests SET sku='KEEP-1', notes='Keep this' WHERE id=$1", [draft]);
      await admin("UPDATE souqak.stores SET active=false WHERE id=(SELECT merchant_id FROM directory.profiles WHERE item->>'id'=$1)", [dune.id]);
      await at.go("/supplier/manufacturing?store=" + store + "&draft=" + draft);
      assert.ok((await text(page)).includes(words.en.notAvailable));
      const typed = await page.locator("main input, main textarea").evaluateAll(all => all.map(({ value }) => value));
      assert.ok(typed.includes("KEEP-1") && typed.includes("Keep this"), "the rest of the draft is there");
      await shot(page, "saved-factory-closed-en-1366", true);
      await refused(at, draftAt(store, dune.id), words.en.gone, [dune, hidden]);
      return at;
    },
    // Known limit: the directory also lists a factory profile of the store itself, so a new draft opens with it. The saved draft says that it cannot be asked.
    "own-factory-limit": async () => {
      const { listed: _, ...profile } = cedar;
      await admin("INSERT INTO directory.profiles (merchant_id, kind, profile, active) VALUES ($1,'factory',$2,true)", [both, JSON.stringify({ ...profile, id: "own-works", name: { ar: "ورشتنا", en: "Own Works" } })]);
      await admin("UPDATE directory.profiles SET listed=true, approved_revision=revision WHERE merchant_id=$1", [both]);
      const at = await open("intentOwn", "en", 1366), { page } = at, before = await stored();
      await at.go(draftAt(both, "own-works"));
      assert.ok((await text(page)).includes("Own Works"));
      assert.deepEqual(await stored(), before, "opening stored nothing");
      await page.getByRole("button", { name: words.en.save }).click();
      await page.getByText(words.en.saved, { exact: false }).waitFor();
      await page.reload();
      await at.ready();
      assert.ok((await text(page)).includes(words.en.notAvailable));
      return at;
    },
  });
  assert.ok(maker);
}
