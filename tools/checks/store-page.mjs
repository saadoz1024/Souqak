// The public page of a store, its products and its branches (W033, W034, W035), in a real browser.
//   SOUQAK_PUBLIC_STORES=1 node tools/app-local.mjs 3150 tools/checks/store-page.mjs          (after a build)
// SOUQAK_SHOTS=<folder> keeps pictures. SOUQAK_STEPS=<pattern> runs only such cases. The products need the migration of T3.7
// (public_store with `id`); without it those cases are said to be NOT RUN.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { decideListing, setListingReview } from "../../lib/server/listings.ts";
import { changeProduct, createProduct } from "../../lib/server/products.ts";
import { addSetting, publishPage, readPage, savePage, stepSetting } from "../../lib/server/store-settings.ts";
import { launch, settle } from "../frames/gallery.mjs";
import { heights, signIn, tooSmall } from "./reviews.mjs";

const out = process.env.SOUQAK_SHOTS, wanted = new RegExp(process.env.SOUQAK_STEPS ?? "");
const days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const name = ["بيت الخشب", "Wood House"], branch = "الفرع الرئيسي", other = "فرع البحر";
const words = {
  branches: ["فروع المتجر", "Store branches"], way: ["الحصول على الاتجاهات", "Get directions"], open: ["مفتوح الآن", "Open now"], hours: ["مفتوح على مدار 24 ساعة", "Open 24 hours"],
  none: ["لا يوجد فرع بهذا الاسم أو العنوان.", "No branch has this name or address."], all: ["عرض كل المنتجات", "View all products"], sort: ["ترتيب حسب", "Sort by"],
  arrivals: ["وصولات جديدة", "New arrivals"], next: ["التالي", "Next"], back: ["السابق", "Previous"],
  missing: ["لم نجد هذا المتجر", "We could not find this store"], share: ["مشاركة المتجر", "Share the store"],
  signIn: ["سجّل الدخول للمتابعة", "Sign in to follow"], follow: ["متابعة", "Follow"], following: ["متابَع", "Following"], followed: ["صرت تتابع المتجر", "You now follow this store"], left: ["توقفت عن متابعة المتجر", "You no longer follow this store"],
};
const good = result => { assert.ok(result.ok, "Test store: " + JSON.stringify(result)); return result.value; };

export default async function check({ origin, as, people, database }) {
  assert.equal(process.env.SOUQAK_PUBLIC_STORES, "1", "start with SOUQAK_PUBLIC_STORES=1: the pages are closed without it");
  if (out) mkdirSync(out, { recursive: true });
  const judge = "judge-" + randomUUID(), granted = ["staff.listing.review", "staff.listing.manage"];
  const staff = { accountId: judge, granted, query: (sql, values) => database.query({ personId: judge }, sql, values) };
  const files = [randomUUID(), randomUUID()].map(id => "f-" + id), newest = [], handle = await openStore();
  // The migration of T3.7 gives the store its id. Without it nobody can follow the store or list its products.
  const [{ id: known }] = await as(null, "SELECT souqak.public_store($1) #>> '{store,id}' AS id", [handle]), noId = "the store has no id yet: the migration of T3.7 is not in";
  const browser = await launch(), failures = [], notRun = [], cases = [];
  let passed = 0, cookies;

  /** The first owner of an open store gets a page, a branch with a place and hours, and one with neither. */
  async function openStore() {
    const [found] = await as(null, `SELECT m.user_id, m.merchant_id, m.permissions FROM souqak.memberships m JOIN souqak.stores s ON s.id = m.merchant_id AND s.active
      WHERE m.permissions @> '{vendor.store.write,vendor.store.publish,vendor.locations.write}' ORDER BY m.merchant_id LIMIT 1`, []);
    assert.ok(found, "no test person owns an open store");
    const { user_id: accountId, merchant_id: merchantId, permissions } = found;
    const who = { personId: accountId, businessId: merchantId };
    const owner = { accountId, merchantId, memberships: [{ userId: accountId, merchantId, active: true, permissions }],
      query: (sql, values) => database.query(who, sql, values), transaction: work => database.transaction(who, work) };
    // A logo and a cover whose virus scan never ends, unless a case says so.
    for (const id of files) await as(null, `INSERT INTO souqak.files (id, merchant_id, purpose, name, media_type, bytes, width, height, sha256, storage_key, uploaded_by, upload_key)
      VALUES ($1,$2,'store-picture','test.png','image/png',68,1,1,$3,$4,$5,$6)`, [id, merchantId, "0".repeat(64), randomUUID(), accountId, randomUUID()]);
    const saved = good(await savePage(owner, good(await readPage(owner)).revision, { profile: { handle: merchantId, name: { ar: name[0], en: name[1] }, logoFileId: files[0], coverFileId: files[1] } }));
    good(await publishPage(owner, saved.revision));
    assert.equal((await fetch(`${origin}/stores/${merchantId}`)).status, 200, "visitors can open the store");
    // Visitors see a branch only after it is published, which is a step of its own.
    const add = async input => { const { id, revision } = good(await addSetting(owner, "location", randomUUID(), input)); good(await stepSetting(owner, "location", id, "publish", revision)); };
    await add({ nameAr: branch, country: "SA", city: "الرياض", address: "طريق الملك فهد", phone: "+966500000000",
      latitude: 24.71, longitude: 46.67, hours: Object.fromEntries(days.map(day => [day, [{ from: "00:00", to: "00:00" }]])) });
    await add({ nameAr: other, country: "SA", city: "جدة", address: "طريق الكورنيش" });
    await approve(owner);
    return merchantId;
  }
  /** Souqak's approval is on until the check ends. Five products of this check are sent and approved: the last one is the newest. */
  async function approve(owner) {
    await as(null, "INSERT INTO souqak.identities (user_id) VALUES ($1)", [judge]);
    await as(null, "INSERT INTO souqak.staff VALUES ($1,true,$2)", [judge, granted]);
    good(await setListingReview(staff, true));
    for (const n of [1, 2, 3, 4, 5]) {
      const both = ["وصول " + n, "Arrival " + n];
      const { id, revision } = good(await createProduct(owner, { nameAr: both[0], nameEn: both[1], descriptionAr: "وصف", descriptionEn: "Fictional", priceMinor: 1200, currency: "SAR" }, randomUUID()));
      const sent = good(await changeProduct(owner, id, "publish", revision));
      // A yes names the pictures that were seen: these products have none.
      good(await decideListing(staff, id, sent.revision, "approve", undefined, []));
      newest.unshift(both);
    }
  }
  /** `picture` answers for the files of the store: a picture, or nothing at all. Without `person` a guest reads. */
  async function open(lang, width, address, picture, person = []) {
    const context = await browser.newContext({ viewport: { width, height: heights[width] }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([...person, { name: "souqak-lang", value: lang, url: origin }]);
    const page = await context.newPage(), errors = [], asked = [], n = lang === "ar" ? 0 : 1, main = page.locator("main");
    page.on("request", request => request.url().includes("/api/files/") && asked.push(request.url()));
    if (picture) await page.route("**/api/files/*", picture);
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
    const answer = await page.goto(origin + address);
    await settle(page);
    return { context, page, errors, asked, n, main, status: answer.status() };
  }
  async function healthy({ page, errors, main }, width, id) {
    if (out) await page.screenshot({ path: `${out}/${id}.png`, fullPage: true });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    if (width < 500) assert.deepEqual(await main.locator("a, button, select, input").evaluateAll(tooSmall), [], "44 px to touch");
    assert.deepEqual((await new AxeBuilder({ page }).include("main").analyze()).violations.map(v => v.id + ": " + v.nodes[0].html.slice(0, 140)), []);
    assert.deepEqual(errors, []);
  }
  /** How many buttons a store has beside its name, and in how many rows they stand. */
  const rows = ({ main, n }) => main.getByRole("button", { name: words.share[n], exact: true }).evaluate(({ parentElement: { children } }) =>
    [children.length, new Set([...children].map(e => Math.round(e.getBoundingClientRect().top))).size]);
  const add = (id, work) => wanted.test(id) && cases.push([id, work]);

  for (const lang of ["ar", "en"]) for (const width of [1440, 1366, 390]) {
    add(`store-${lang}-${width}`, async id => {
      const at = await open(lang, width, "/stores/" + handle);
      assert.equal(await at.main.getByRole("heading", { level: 1 }).innerText(), name[at.n]);
      if (known) assert.equal(await at.main.getByRole("link", { name: words.signIn[at.n], exact: true }).getAttribute("href"), "/sign-in?next=" + encodeURIComponent("/stores/" + handle));
      assert.deepEqual(await rows(at), [known ? 3 : 2, 1], "sign in to follow, branches and share stand in one row");
      await healthy(at, width, id);
      await at.main.getByRole("link", { name: words.branches[at.n], exact: true }).click();
      await at.page.waitForURL(url => url.pathname === `/stores/${handle}/branches`);
      await at.context.close();
    });
    add(`arrivals-${lang}-${width}`, async id => {
      if (!known) return noId;
      const at = await open(lang, width, "/stores/" + handle), band = at.main.getByRole("region", { name: words.arrivals[at.n], exact: true });
      const cards = band.getByRole("listitem"), left = async () => (await cards.first().boundingBox()).x, before = await left();
      assert.deepEqual(await band.getByRole("heading", { level: 3 }).allInnerTexts(), newest.map(one => one[at.n]), "what Souqak approved last stands first");
      const [back, next] = [words.back, words.next].map(one => band.getByRole("button", { name: one[at.n], exact: true })), off = button => button.getAttribute("aria-disabled");
      assert.deepEqual([await off(back), await off(next)], ["true", null], "the row starts at its beginning");
      await healthy(at, width, id);
      for (let n = 0; n < 9 && !await off(next); n++) { await next.click(); await settle(at.page); }
      const last = await cards.last().boundingBox();
      assert.ok(last.x >= 0 && last.x + last.width <= width, "the arrow leads to the last one");
      assert.equal(Math.sign(await left() - before), lang === "ar" ? 1 : -1, "the row moves in the reading direction");
      for (let n = 0; n < 9 && !await off(back); n++) { await back.click(); await settle(at.page); }
      assert.equal(await left(), before, "and back");
      if (width > 500) {
        await at.page.setViewportSize({ width: 1800, height: heights[width] });
        await next.waitFor({ state: "detached", timeout: 5000 });
      }
      await at.context.close();
    });
    add(`follow-${lang}-${width}`, async id => {
      if (!known) return noId;
      const { accountId } = people.shopper, kept = () => as(null, "SELECT store_id FROM souqak.shopper_follows WHERE account_id = $1", [accountId]);
      await as(null, "DELETE FROM souqak.shopper_follows WHERE account_id = $1", [accountId]);
      const at = await open(lang, width, "/stores/" + handle, null, cookies ??= await signIn(browser, origin, people.shopper));
      const button = now => at.main.getByRole("button", { name: words[now ? "following" : "follow"][at.n], exact: true, pressed: now });
      for (const now of [true, false]) {
        await button(!now).click();
        await at.page.getByText(words[now ? "followed" : "left"][at.n], { exact: true }).waitFor();
        await button(now).waitFor();
        assert.deepEqual(await kept(), now ? [{ store_id: handle }] : []);
        // The page drawn again says the same.
        await at.page.reload();
        await settle(at.page);
        await button(now).waitFor();
        assert.deepEqual(await rows(at), [3, 1], "follow, branches and share stand in one row");
        if (now) await healthy(at, width, id);
      }
      await at.context.close();
    });
    add(`pictures-${lang}-${width}`, async id => {
      const scan = state => as(null, "UPDATE souqak.files SET scan = $1 WHERE id = ANY ($2)", [state, files]);
      const letter = [...name[lang === "ar" ? 0 : 1]][0], place = at => at.main.getByRole("heading", { level: 1 }).evaluate(e => Math.round(e.getBoundingClientRect().top + scrollY));
      const waits = await open(lang, width, "/stores/" + handle);
      assert.equal(await waits.main.getByText(letter, { exact: true }).count(), 1, "the letter stands for the logo");
      assert.deepEqual([waits.asked, await waits.main.locator("img[src*='/api/files/']").count()], [[], 0], "nobody asks for a picture in the scan");
      assert.ok(await place(waits) < 400, "no empty place for a cover that nobody can see");
      await healthy(waits, width, id + "-waits");
      await waits.context.close();
      await scan("clean");
      try {
        const shown = await open(lang, width, "/stores/" + handle, route => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="600"><rect width="1200" height="600" fill="#392265"/></svg>' }));
        assert.equal(await shown.main.locator("img[src*='/api/files/']").count(), 2);
        await healthy(shown, width, id + "-shown");
        const lost = await open(lang, width, "/stores/" + handle, route => route.abort());
        assert.deepEqual([await lost.main.locator("img[src*='/api/files/']").count(), await lost.main.getByText(letter, { exact: true }).count()], [0, 1], "no broken picture");
        assert.equal(await place(lost), await place(shown), "a picture that does not come moves nothing");
        for (const at of [shown, lost]) await at.context.close();
      } finally { await scan("waiting"); }
    });
    add(`products-${lang}-${width}`, async id => {
      if (!known) return noId;
      const at = await open(lang, width, "/stores/" + handle), all = at.main.getByRole("link", { name: words.all[at.n], exact: true });
      assert.equal(await all.count(), 1, "the store has an id, so its page leads to all its products");
      await all.click();
      await at.page.waitForURL(url => url.search === "?category=all");
      const cards = at.main.getByTestId("product-card");
      await cards.first().waitFor();
      await at.main.getByLabel(words.sort[at.n]).selectOption("price-desc");
      await at.page.waitForURL(url => url.searchParams.get("sort") === "price-desc");
      await settle(at.page);
      const prices = (await cards.locator("strong").allInnerTexts()).map(text => Number(text.replace(/[^\d.]/g, "")));
      assert.ok(new Set(prices).size > 1, "two prices at least, or every order looks right");
      assert.deepEqual(prices, [...prices].sort((a, b) => b - a), "the highest price first");
      await healthy(at, width, id);
      await at.context.close();
    });
    add(`branches-${lang}-${width}`, async id => {
      const at = await open(lang, width, `/stores/${handle}/branches`), cards = at.main.getByTestId("branch");
      assert.equal(await cards.count(), 2);
      const first = cards.filter({ hasText: branch }), second = cards.filter({ hasText: other });
      for (const key of ["open", "hours"]) await first.getByText(words[key][at.n], { exact: true }).waitFor();
      assert.equal(await first.locator("a[href^='tel:']").getAttribute("href"), "tel:+966500000000");
      const way = new URL(await first.getByRole("link", { name: words.way[at.n] }).getAttribute("href"));
      assert.deepEqual([way.origin + way.pathname, way.searchParams.get("destination")], ["https://www.google.com/maps/dir/", "24.71,46.67"]);
      // Without a point on the map the way leads to the address, and without hours nothing is said about them.
      assert.match(new URL(await second.getByRole("link", { name: words.way[at.n] }).getAttribute("href")).searchParams.get("destination"), /طريق الكورنيش/);
      assert.equal(await second.getByText(words.open[at.n]).count(), 0);
      await healthy(at, width, id);
      await at.main.getByRole("searchbox").fill("البحر");
      assert.deepEqual([await cards.count(), await second.count()], [1, 1]);
      await at.main.getByRole("searchbox").fill("zzz");
      await at.main.getByText(words.none[at.n], { exact: true }).waitFor();
      await at.context.close();
    });
  }
  for (const lang of ["ar", "en"]) add(`missing-${lang}`, async () => {
    for (const address of ["/stores/no-such-store", "/stores/no-such-store/branches", "/stores/A_b"]) {
      const { context, main, n, status } = await open(lang, 390, address);
      assert.equal(status, 404, address);
      await main.getByRole("heading", { name: words.missing[n], exact: true }).waitFor();
      await context.close();
    }
  });
  assert.ok(cases.length, "no case has such a name");

  try {
    for (const [id, work] of cases) {
      try {
        const why = await work(id);
        if (why) { notRun.push(id); console.log(`NOT RUN ${id}: ${why}`); } else { passed++; console.log("ok   " + id); }
      } catch (error) { failures.push(id); console.log("FAIL " + id + "\n     " + error.message.split("\n").slice(0, 9).join("\n     ")); }
    }
  } finally { await browser.close(); await setListingReview(staff, false); }
  console.log(`${passed} of ${cases.length} passed, ${notRun.length} not run`);
  assert.deepEqual(failures, []);
}
