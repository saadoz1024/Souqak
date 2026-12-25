// The editor's own calls against the real route and the embedded database.
// Run with: node --test tests/site-editor.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { POST as signIn } from "../app/api/account/sign-in/route.ts";
import { GET, POST } from "../app/api/vendor/site/[store]/[[...path]]/route.ts";
import { POST as storeRoute } from "../app/api/vendor/store/[store]/[[...path]]/route.ts";
import { GET as productsRoute } from "../app/api/vendor/site-products/[store]/route.ts";
import { siteScreen } from "../lib/server/site-screen.ts";
import { findProducts, publishSite, readDraft, readVersion, restoreVersion, saveDraft, saveStore, showVersion, startFrom } from "../lib/site-editor.ts";
import { openTestPeople } from "./fixtures/test-people.mjs";

const origin = "http://127.0.0.1:3000", host = "127.0.0.1:3000";
const page = value => ({ root: { props: { accent: "#674096" } }, content: [{ type: "Heading", props: { id: "t", value } }] });

test("opening, saving and two people at one page", async t => {
  const { people, as, close } = await openTestPeople({ origin });
  t.after(close);
  const enter = async ({ email, password }) => (await signIn(new Request(origin + "/api/account/sign-in", { method: "POST",
    headers: { host, origin, "content-type": "application/json" }, body: JSON.stringify({ email, password }) }))).headers.get("set-cookie").split(";")[0];
  const cookies = { vendor: await enter(people.vendor), other: await enter(people.twoStores),
    closed: await enter(people.closedStore), shopper: await enter(people.shopper) };
  // `lose`: the server works, but its answer to a write never arrives. `down`: nothing reaches the server.
  const send = (who, trouble = "") => async (address, init) => {
    const [store, ...path] = address.split("/").slice(4);
    if (trouble === "down") throw TypeError("Failed to fetch");
    const response = await (init.method === "POST" ? POST : GET)(new Request(origin + address, { ...init, signal: undefined,
      headers: { ...init.headers, host, origin, cookie: cookies[who] } }), { params: Promise.resolve({ store, path }) });
    if (trouble === "lose" && init.method === "POST") throw TypeError("Failed to fetch");
    return response;
  };
  const me = people.vendor.accountId, save = (revision, value, trouble) => saveDraft(me, "test-one", revision, page(value), send("vendor", trouble));
  const read = () => readDraft(me, "test-one", send("vendor"));

  assert.deepEqual([(await read()).revision, (await read()).data], ["0", null]);
  const started = await startFrom(me, "test-one", "0", "souqak", send("vendor"));
  assert.equal(started.revision, "1");
  assert.equal(started.data.content[0].type, "SqHeader");
  assert.equal(await startFrom(me, "test-one", "0", "calm", send("vendor")), "stale", "a second tab does not start over");

  assert.deepEqual(await save("1", "أ"), { kind: "saved", revision: "2" });
  assert.equal((await read()).data.content[0].props.value, "أ");

  const late = await save("1", "ب");
  assert.equal(late.kind, "stale");
  assert.deepEqual([late.theirs.revision, late.theirs.data.content[0].props.value], ["2", "أ"], "the other person's page comes with the answer");
  assert.equal((await read()).revision, "2", "nothing was replaced");
  assert.deepEqual(await save(late.theirs.revision, "ب"), { kind: "saved", revision: "3" }, "after looking at it, saving is possible");

  assert.deepEqual(await save("3", "ج", "lose"), { kind: "saved", revision: "4" }, "saved, though the answer was lost");
  assert.deepEqual(await save("3", "ج"), { kind: "saved", revision: "4" }, "one's own earlier save is nobody else's");
  assert.deepEqual(await save("4", "د", "down"), { kind: "refused", why: "unsure" });
  assert.equal((await read()).revision, "4");

  const long = await save("4", "x".repeat(201));
  assert.deepEqual(long, { kind: "invalid", errors: { "content.0.props.value": "too_long" } });
  const foreign = { root: { props: {} }, content: [{ type: "Products", props: { id: "p", pick: "chosen", products: [{ product: "nobody-has-this" }] } }] };
  assert.deepEqual((await saveDraft(me, "test-one", "4", foreign, send("vendor"))).errors, { "product.nobody-has-this": "invalid" });

  // The save arrives, and both its answer and the look-up after it are lost. The person types on and saves again.
  const unclear = [], blind = async (address, init) => { if (init.method === "POST") await send("vendor")(address, init); throw TypeError("Failed to fetch"); };
  const mine = (value, how, from = "4") => saveDraft(me, "test-one", from, page(value), how, unclear);
  assert.deepEqual(await mine("هـ", blind), { kind: "refused", why: "unsure" });
  assert.equal((await read()).revision, "5", "it did arrive");
  assert.deepEqual(await mine("هـ و", send("vendor")), { kind: "saved", revision: "6" }, "one's own earlier save is not somebody else's");
  assert.equal((await read()).data.content[0].props.value, "هـ و");
  // The look-up runs before the slow save has landed.
  let slow;
  const landsLate = async (address, init) => { if (init.method === "POST") { slow = () => send("vendor")(address, init); throw TypeError("Failed to fetch"); } return send("vendor")(address, init); };
  assert.deepEqual(await mine("ز", landsLate, "6"), { kind: "refused", why: "unsure" });
  await slow();
  assert.deepEqual(await mine("ز ح", send("vendor"), "6"), { kind: "saved", revision: "8" });
  // The same, but a colleague saved on top of it: that is a real question.
  assert.deepEqual(await mine("ط", blind, "8"), { kind: "refused", why: "unsure" });
  assert.deepEqual(await save("9", "الزميل"), { kind: "saved", revision: "10" });
  assert.equal((await mine("ط ي", send("vendor"), "8")).kind, "stale");
  assert.equal((await read()).data.content[0].props.value, "الزميل");

  // The connection breaks twice: a first save arrives unseen, and the automatic second save of the next page is lost.
  const again = (value, how) => saveDraft(me, "test-one", "10", page(value), how, unclear);
  assert.deepEqual(await again("ك", blind), { kind: "refused", why: "unsure" });
  let posts = 0;
  const secondLost = async (address, init) => { if (init.method === "POST" && ++posts === 2) throw TypeError("Failed to fetch"); return send("vendor")(address, init); };
  assert.deepEqual(await again("ك ل", secondLost), { kind: "refused", why: "unsure" });
  assert.equal(posts, 2);
  assert.deepEqual(await again("ك ل م", send("vendor")), { kind: "saved", revision: "12" }, "still one's own save, not somebody else's");

  // Before Souqak has approved a store there is no editor, and the server refuses too.
  const screen = (who, store) => siteScreen(new Headers({ host, cookie: cookies[who] }), store);
  assert.deepEqual([(await screen("vendor", "test-one")).kind, (await screen("vendor", "")).store], ["open", "test-one"]);
  for (const [who, store] of [["closed", "test-closed"], ["closed", ""], ["shopper", ""]]) assert.deepEqual(await screen(who, store), { kind: "unapproved" });
  assert.deepEqual(await screen("vendor", "test-two"), { kind: "denied" }, "somebody else's store");
  const early = people.closedStore.accountId;
  // Members may read their own store's draft (souqak.may_site), and here there is none. Every change is refused.
  assert.equal((await readDraft(early, "test-closed", send("closed"))).data, null);
  assert.equal(await startFrom(early, "test-closed", "0", "calm", send("closed")), "denied");
  assert.deepEqual(await saveDraft(early, "test-closed", "0", page("x"), send("closed")), { kind: "refused", why: "denied" });
  const publish = await send("closed")("/api/vendor/site/test-closed/home", { method: "POST", body: JSON.stringify({ action: "publish", revision: "0" }),
    headers: { "content-type": "application/json", "x-souqak-account": early } });
  assert.deepEqual([publish.status, (await publish.json()).error], [403, "denied"]);

  const their = people.twoStores.accountId;
  assert.deepEqual(await saveDraft(their, "test-one", "4", page("x"), send("other")), { kind: "refused", why: "denied" });
  assert.equal(await readDraft(their, "test-one", send("other")), "denied");
  assert.deepEqual(await saveDraft(me, "test-one", "4", page("x"), send("other")), { kind: "refused", why: "other_account" }, "somebody else signed in in another tab");
  cookies.vendor = "souqak-session=nobody";
  assert.deepEqual(await save("12", "x"), { kind: "refused", why: "signed_out" });
  assert.deepEqual((await as(null, "SELECT revision::text FROM appearance_private.site_drafts")).map(row => row.revision), ["12"]);
});

test("publishing, and earlier versions", async t => {
  const { people, as, close } = await openTestPeople({ origin });
  t.after(close);
  const { email, password, accountId: me } = people.vendor, store = "test-one";
  const cookie = (await signIn(new Request(origin + "/api/account/sign-in", { method: "POST", headers: { host, origin, "content-type": "application/json" }, body: JSON.stringify({ email, password }) }))).headers.get("set-cookie").split(";")[0];
  const send = async (address, init) => { const [, ...path] = address.split("/").slice(4); return (init.method === "POST" ? POST : GET)(new Request(origin + address, { ...init, signal: undefined, headers: { ...init.headers, host, origin, cookie } }), { params: Promise.resolve({ store, path }) }); };
  // The server works, but the answer to the write never arrives.
  const lose = async (address, init) => { const answer = await send(address, init); if (init.method === "POST") throw TypeError("Failed to fetch"); return answer; };
  const never = async (address, init) => { if (init.method === "POST") throw TypeError("Failed to fetch"); return send(address, init); };
  const save = async (revision, value, keep) => { const saved = await saveDraft(me, store, revision, page(value), send, [], keep); assert.equal(saved.kind, "saved"); return saved.revision; };
  const read = () => readDraft(me, store, send), title = data => data.content[0].props.value;

  const one = await save("0", "أ"), before = await read();
  assert.deepEqual([before.store, before.live, before.versions], [{ revision: "0", profile: null }, null, []]);
  // Without a name and a link there is nowhere to publish to.
  assert.deepEqual(await publishSite(me, store, one, null, send), { kind: "invalid", errors: { "profile.handle": "required", "profile.name": "required" } });
  const layout = name => JSON.stringify({ profile: { handle: "cedar", name: { ar: name, en: "Cedar" }, contact: { phone: "+966500000001", whatsapp: null, email: null } } });
  await as(null, "INSERT INTO appearance_private.drafts (merchant_id, revision, layout) VALUES ($1, 1, $2::jsonb)", [store, layout("أرز")]);
  assert.equal((await read()).store.profile.handle, "cedar");
  assert.deepEqual(await publishSite(me, store, "77", "1", send), { kind: "stale" });
  assert.deepEqual(await publishSite(me, store, one, null, send), { kind: "store_unseen" }, "the store's details were not looked at");
  assert.deepEqual(await publishSite(me, store, one, "1", never), { kind: "refused", why: "unsure" });
  assert.equal((await read()).live, null, "nothing went out");
  assert.deepEqual(await publishSite(me, store, one, "1", lose), { kind: "published", live: one, open: true }, "published, though the answer was lost");
  assert.deepEqual([(await read()).live, (await read()).store], [one, null]);
  assert.deepEqual(await publishSite(me, store, one, null, send), { kind: "published", live: one, open: true }, "a second press changes nothing");

  // A save over a colleague's draft leaves it among the versions. A plain one does not.
  const two = await save(one, "ب"), three = await save(two, "ج", true), four = await save(three, "د");
  assert.deepEqual((await read()).versions.map(({ revision, published }) => [revision, published]), [[two, false], [one, true]]);
  assert.equal(title(await readVersion(me, store, two, send)), "ب");

  assert.deepEqual(await restoreVersion(me, store, three, one, send), { kind: "stale" });
  const back = await restoreVersion(me, store, four, one, send);
  assert.deepEqual([back.kind, title(back.data), back.left], ["restored", "أ", 0]);
  assert.ok((await read()).versions.some(({ revision }) => revision === four), "the draft that was there is kept");
  const lost = await restoreVersion(me, store, back.revision, two, lose);
  assert.deepEqual([lost.kind, title(lost.data), lost.left], ["restored", "ب", null], "back, though the answer was lost");
  assert.deepEqual(await restoreVersion(me, store, lost.revision, one, never), { kind: "refused", why: "unsure" });

  assert.equal((await publishSite(me, store, lost.revision, null, send)).live, lost.revision);
  assert.equal(await showVersion(me, store, one, two, send), "failed", "a draft was never published, so shoppers never get it this way");
  assert.equal(await showVersion(me, store, two, one, send), "stale");
  assert.equal(await showVersion(me, store, lost.revision, one, lose), "shown");
  assert.deepEqual([(await read()).live, title((await read()).data)], [one, "ب"], "the draft stays as it is");

  await as(null, "UPDATE souqak.stores SET is_open=false WHERE id=$1", [store]);
  assert.equal((await read()).open, false);
  assert.equal((await publishSite(me, store, lost.revision, null, send)).open, false, "published, and shoppers do not see it yet");
  await as(null, "UPDATE souqak.memberships SET permissions = array_remove(permissions, 'vendor.store.publish') WHERE merchant_id=$1", [store]);
  assert.deepEqual(await publishSite(me, store, lost.revision, null, send), { kind: "refused", why: "denied" });
});

test("the name and the link of an older store", async t => {
  const { people, as, close } = await openTestPeople({ origin });
  t.after(close);
  const { email, password, accountId: me } = people.vendor;
  const cookie = (await signIn(new Request(origin + "/api/account/sign-in", { method: "POST", headers: { host, origin, "content-type": "application/json" }, body: JSON.stringify({ email, password }) }))).headers.get("set-cookie").split(";")[0];
  const send = async (address, init) => { const [store, ...path] = address.split("/").slice(4); return storeRoute(new Request(origin + address, { ...init, signal: undefined, headers: { ...init.headers, host, origin, cookie } }), { params: Promise.resolve({ store, path }) }); };
  const save = (revision, profile, store = "test-one") => saveStore(me, store, revision, profile, send), name = { ar: "أرز", en: "" };
  assert.deepEqual(await save("0", { handle: "a b", name }), { errors: { "profile.handle": "invalid" } });
  assert.deepEqual(await save("0", { handle: "test-two", name }), { errors: { "profile.handle": "taken" } }, "another store's link");
  assert.deepEqual(Object.keys((await save("0", { name: { ar: "", en: "" } })).errors), ["profile.name"]);
  assert.equal(await save("0", { handle: "cedar", name }), "saved");
  assert.equal(await save("0", { handle: "cedar-two" }), "stale");
  assert.equal(await save("0", { handle: "cedar", name }, "test-two"), "denied");
  assert.deepEqual((await as(null, "SELECT layout FROM appearance_private.drafts WHERE merchant_id='test-one'"))[0].layout, { profile: { handle: "cedar", name } });
});

test("a store with more products than the editor holds", async t => {
  const { people, as, close } = await openTestPeople({ origin });
  t.after(close);
  const { email, password, accountId } = people.vendor;
  const cookie = (await signIn(new Request(origin + "/api/account/sign-in", { method: "POST", headers: { host, origin, "content-type": "application/json" }, body: JSON.stringify({ email, password }) }))).headers.get("set-cookie").split(";")[0];
  const send = async (address, init) => productsRoute(new Request(origin + address, { ...init, signal: undefined, headers: { ...init.headers, host, origin, cookie } }), { params: Promise.resolve({ store: address.split("/")[4].split("?")[0] }) });
  await as(null, "DELETE FROM souqak.products WHERE merchant_id='test-one'").catch(() => {});
  await as(null, `INSERT INTO souqak.products SELECT 'many-'||n,'test-one','many-'||n,true,'مقعد رقم '||n,'Seat number '||lpad(n::text,3,'0'),'وصف','About it','chairs','x',1000,1000,0,'x',1 FROM generate_series(1,130) n`);
  await as(null, "UPDATE souqak.products SET published=false WHERE id='many-7'");
  const { products } = await siteScreen(new Headers({ host, cookie }), "test-one");
  assert.equal(products.state, "ok");
  assert.ok(products.total >= 129 && products.list.length === 100, `${products.list.length} of ${products.total}`);
  const outside = Array.from({ length: 130 }, (_, n) => `many-${n + 1}`).find(id => id !== "many-7" && !products.list.some(one => one.id === id));
  const found = await findProducts(accountId, "test-one", { search: "Seat number " + outside.split("-")[1].padStart(3, "0") }, send);
  assert.ok(found.list.some(({ id }) => id === outside), "found by name, though it is not among the hundred");
  const named = await findProducts(accountId, "test-one", { ids: [outside, "many-7", "nobody-has-this"] }, send);
  assert.deepEqual(named.list.map(({ id, published }) => [id, published]), [[outside, true], ["many-7", false]], "hidden is told apart from gone");
  assert.equal(await findProducts(accountId, "test-two", { search: "" }, send), "denied");
  assert.equal(await findProducts(people.twoStores.accountId, "test-one", { search: "" }, send), "other_account");
  await as(null, "UPDATE souqak.memberships SET permissions = array_remove(permissions, 'vendor.catalog.read') WHERE merchant_id='test-one'");
  assert.equal((await siteScreen(new Headers({ host, cookie }), "test-one")).products.state, "denied", "no right to see them is not the same as having none");
});
