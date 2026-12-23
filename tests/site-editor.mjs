// The editor's own calls against the real route and the embedded database.
// Run with: node --test tests/site-editor.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { POST as signIn } from "../app/api/account/sign-in/route.ts";
import { GET, POST } from "../app/api/vendor/site/[store]/[[...path]]/route.ts";
import { GET as productsRoute } from "../app/api/vendor/site-products/[store]/route.ts";
import { siteScreen } from "../lib/server/site-screen.ts";
import { findProducts, readDraft, saveDraft, startFrom } from "../lib/site-editor.ts";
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
