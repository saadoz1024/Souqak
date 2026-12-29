// VEN-026. After a build, run through tools/app-local.mjs on an unused loopback port. Needs Chrome. With
// SOUQAK_TEST_PG_BIN it runs on a temporary native PostgreSQL. SOUQAK_SHOTS=<folder> keeps pictures.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { supplierProfiles } from "../../lib/demo-directory.ts";

const rights = ["vendor.order.read", "vendor.catalog.read"];
const action = "vendor.suppliers.read";
const addressOf = store => "/vendor/home?tab=suppliers&store=" + store;
const address = addressOf("test-one");
const denied = "لا يمكنك عرض هذه اللوحة.";
const noDirectory = "دليل المورّدين غير متاح لهذا الحساب.";
const width = 390;

const listed = supplierProfiles.filter(profile => profile.listed);
const control = supplierProfiles.find(profile => !profile.listed);
const controlWords = [control.name, control.city, control.category, ...control.products].flatMap(({ ar, en }) => [ar, en]);
// Neither the store behind a profile nor a field outside the public form may reach the page.
const storeOf = n => `ven026-source-${n}`;
const secret = "ven026-protected-field";
// Written out, so that a mistake in sorting here cannot hide the same mistake in the page.
const byRating = ["cloud-whisk", "indigo-spindle", "copper-kiln", "paper-orbit", "pebble-compass", "coral-spoke",
  "sprout-lantern", "reed-canvas"];
const byMinimum = ["sprout-lantern", "reed-canvas", "paper-orbit", "cloud-whisk", "indigo-spindle", "coral-spoke",
  "copper-kiln", "pebble-compass"];

export default async function check({ origin, as, addPerson }) {
  const finder = await addPerson("supplierFinder");
  const reader = await addPerson("supplierReader");
  const homeOnly = await addPerson("supplierHomeOnly");
  const outsider = await addPerson("supplierOutsider");

  /** A complete member: the rights, the place in the team with its version, and the vendor home. */
  async function join({ accountId }, store) {
    await as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [accountId, store, rights]);
    const place = [accountId, { permissions: rights, manage: false, owner: false, membershipVersion: `${store}-${accountId}` }];
    // Rights and the team record belong together, as for a member who was invited.
    await as(null, `INSERT INTO team_private.state AS held (merchant_id, payload) VALUES ($1,$2::jsonb)
      ON CONFLICT (merchant_id) DO UPDATE SET payload =
        jsonb_set(held.payload, '{members}', (held.payload->'members') || (excluded.payload->'members'))`,
    [store, JSON.stringify({ members: [place], pending: [], events: [] })]);
    await as(null, "INSERT INTO dashboard.entitlements VALUES ($1,$2,'vendor','home')", [accountId, store]);
  }
  const allow = ({ accountId }, store) =>
    as(null, "INSERT INTO directory.entitlements VALUES ($1,$2,$3)", [accountId, store, action]);
  await join(finder, "test-one");
  await join(reader, "test-one");
  await join(homeOnly, "test-one");
  await join(outsider, "test-two");
  await allow(finder, "test-one");
  await allow(reader, "test-one");
  await allow(outsider, "test-two");

  for (const [n, profile] of supplierProfiles.entries()) {
    await as(null, "INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1,true,'supplier',$2)", [storeOf(n), profile.name.ar]);
    await as(null, "INSERT INTO directory.profiles (merchant_id, kind, profile, active) VALUES ($1,'supplier',$2::jsonb,true)",
      [storeOf(n), JSON.stringify({ ...profile, phone: secret })]);
    // A new profile is never listed. Listing names the exact revision that was reviewed, in a second step.
    if (!profile.listed) continue;
    const [{ revision }] = await as(null, "SELECT revision::text AS revision FROM directory.profiles WHERE merchant_id=$1", [storeOf(n)]);
    await as(null, "UPDATE directory.profiles SET listed=true, approved_revision=$2::uuid WHERE merchant_id=$1", [storeOf(n), revision]);
  }
  const stored = await as(null, `SELECT p.item->>'id' AS id, p.listed FROM directory.profiles p
    JOIN souqak.stores s ON s.id=p.merchant_id WHERE p.kind='supplier' AND p.active AND s.active`);
  assert.deepEqual(stored.filter(row => row.listed).map(row => row.id).sort(), byRating.toSorted());
  assert.deepEqual(stored.filter(row => !row.listed).map(row => row.id), [control.id], "the control differs only by its listing");

  const browser = await chromium.launch({ channel: "chrome" });
  const shots = process.env.SOUQAK_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const step = text => console.log("ok - " + text);

  const phone = { viewport: { width, height: 844 }, isMobile: true, hasTouch: true };
  async function visitor(lang = "ar", screen = phone) {
    const context = await browser.newContext(screen);
    await context.addCookies([{ url: origin, name: "souqak-lang", value: lang }]);
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    page.setDefaultNavigationTimeout(60_000);
    const problems = [];
    page.on("pageerror", error => problems.push(error.message));
    // The demo gets its suppliers there. This page is made on the server from what is stored.
    page.on("request", request => {
      if (new URL(request.url()).pathname.startsWith("/api/dashboard")) problems.push("Asked " + request.url());
    });
    return { page, problems };
  }
  const shot = (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });

  /** Everything the server sends for an address, also what the page would not draw. */
  const sent = async (page, path) => (await page.request.get(origin + path, { maxRedirects: 0 })).text();
  const here = page => page.url().slice(origin.length);
  const holds = (text, words) => words.filter(word => text.includes(word));
  const identity = profiles => profiles.flatMap(({ id, name }) => [id, name.ar, name.en]);

  const results = page => page.locator('[data-testid^="supplier-"]:not([data-testid="supplier-count"]):not([data-testid="supplier-empty"])');
  const alert = page => page.locator('main [role="alert"]').first();
  const plain = text => text.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) % 16));

  /** Exactly these suppliers, in this order, and the count says the same. */
  async function shows(page, ids, what) {
    await expect(async () => {
      const found = await results(page).evaluateAll(nodes => nodes.map(node => node.getAttribute("data-testid").slice("supplier-".length)));
      assert.deepEqual(found, ids, what);
      const count = plain(await page.getByTestId("supplier-count").innerText({ timeout: 2_000 }));
      assert.equal(Number(count.match(/\d+/)?.[0]), ids.length, `${what}: the count says "${count}"`);
    }).toPass({ timeout: 20_000 });
  }
  async function showsNoMatch(page) {
    await expect(page.getByTestId("supplier-empty")).toBeVisible();
    await expect(results(page)).toHaveCount(0);
  }

  const field = (page, name) => page.locator("form").filter({ has: page.getByTestId("apply-filters") }).locator(`[name="${name}"]`);
  const blank = { q: "", category: "", min: "", max: "", sort: "rating" };
  /** Fills in the whole form, sends it, and waits for the address that belongs to it. */
  async function apply(page, wanted) {
    const values = { ...blank, ...wanted };
    for (const name of ["q", "min", "max"]) await field(page, name).fill(values[name]);
    for (const name of ["category", "sort"]) await field(page, name).selectOption(values[name]);
    await page.getByTestId("apply-filters").click();
    await expect(page).toHaveURL(url => url.pathname === "/vendor/home" && url.searchParams.get("tab") === "suppliers"
      && url.searchParams.get("store") === "test-one"
      && Object.entries(values).every(([name, value]) => (url.searchParams.get(name) ?? blank[name]) === value), { timeout: 20_000 });
  }
  async function keeps(page, wanted) {
    for (const [name, value] of Object.entries({ ...blank, ...wanted })) await expect(field(page, name)).toHaveValue(value);
  }

  async function fits(page, what) {
    const { width } = page.viewportSize();
    const layout = await page.evaluate(limit => {
      const controls = [...document.querySelectorAll("main a, main button, main select, main textarea, main input:not([type=hidden])")]
        .filter(node => node.checkVisibility()).map(node => ({ box: node.getBoundingClientRect(), html: node.outerHTML.slice(0, 120) }));
      return {
        // Compared with the phone itself: on a phone innerWidth grows with a page that is too wide.
        wide: document.documentElement.scrollWidth > limit,
        outside: controls.filter(({ box }) => box.left < 0 || box.right > limit).map(({ html }) => html),
        small: controls.filter(({ box }) => box.width < 44 || box.height < 44).map(({ html }) => html),
      };
    }, width);
    assert.deepEqual(layout, { wide: false, outside: [], small: [] }, what);
  }

  async function signIn(page, person) {
    await page.locator("#email").fill(person.email);
    await page.locator("#password").fill(person.password);
    await page.locator("#password").press("Enter");
    await expect(page).toHaveURL(url => url.pathname === "/vendor/home", { timeout: 60_000 });
  }
  /** The page that is open now is refused, and neither it nor the server's answer names a supplier. */
  async function refused(page, what, reason = denied) {
    await expect(page.locator('main [role="alert"]').filter({ hasText: reason })).toBeVisible({ timeout: 30_000 });
    await expect(results(page)).toHaveCount(0);
    for (const id of ["supplier-count", "apply-filters"]) await expect(page.getByTestId(id)).toHaveCount(0);
    for (const text of [await page.content(), await sent(page, here(page))])
      assert.deepEqual(holds(text, [...identity(supplierProfiles), "ven026-source-", secret]), [], what);
  }

  try {
    const journeys = await Promise.allSettled([find(), onOtherScreens(), withoutDirectory(), ofAnotherStore()]);
    const failures = journeys.filter(({ status }) => status === "rejected").map(({ reason }) => reason);
    if (failures.length) throw failures.length === 1 ? failures[0] : new AggregateError(failures, "Several journeys failed");
  } finally {
    await browser.close();
  }

  async function find() {
    const { page, problems } = await visitor();

    // Signed out: nothing of the directory leaves the server, and signing in comes back here.
    assert.deepEqual(holds(await sent(page, address), identity(supplierProfiles)), [], "a signed-out answer names a supplier");
    await page.goto(origin + address);
    await expect(page).toHaveURL(url => {
      const next = new URL(url.searchParams.get("next") ?? "/", origin);
      return url.pathname === "/sign-in" && next.pathname === "/vendor/home"
        && next.searchParams.get("tab") === "suppliers" && next.searchParams.get("store") === "test-one";
    });
    assert.deepEqual(holds(await page.content(), identity(supplierProfiles)), []);
    await signIn(page, finder);
    await shows(page, byRating, "after signing in");
    await keeps(page, {});
    const best = supplierProfiles.find(({ id }) => id === byRating[0]);
    for (const text of [best.name.ar, best.city.ar]) await expect(results(page).first()).toContainText(text);
    await fits(page, "all suppliers");
    await shot(page, "suppliers");
    step("signed out, the address asks for sign-in and then opens eight suppliers, the highest rating first");

    const whole = await sent(page, address);
    // The same search finds what is listed, so finding nothing below means something.
    assert.equal(holds(whole, listed.map(({ name }) => name.ar)).length, listed.length);
    for (const text of [whole, await page.content()])
      assert.deepEqual(holds(text, [control.id, ...controlWords, "ven026-source-", secret]), [], "the page holds something that is not public");
    for (const q of [control.name.ar, control.name.en, control.city.ar, control.city.en, control.products[0].ar, control.products[0].en]) {
      await apply(page, { q });
      await showsNoMatch(page);
      // The page repeats what was typed, so that word alone may be there.
      const others = [control.id, ...controlWords].filter(word => !q.includes(word));
      for (const text of [await page.content(), await sent(page, here(page))])
        assert.deepEqual(holds(text, others), [], `searching for "${q}" shows the unlisted supplier`);
    }
    step("the unlisted supplier is nowhere in the page, and its name, city and product find nothing");

    for (const [wanted, ids] of [
      [{ q: "تبوك" }, ["pebble-compass"]],
      [{ q: "hofuf" }, ["copper-kiln"]],
      [{ q: "مغزل" }, ["indigo-spindle"]],
      [{ q: "قابلة للطي" }, ["paper-orbit", "pebble-compass"]],
      [{ category: "Bakeware" }, ["cloud-whisk"]],
    ]) {
      await apply(page, wanted);
      await shows(page, ids, JSON.stringify(wanted));
      await keeps(page, wanted);
    }
    step("a city in Arabic and in English, a name, a product and a category find their suppliers");

    // Three suppliers ask for 375.00, 457.50 and 625.00 SAR. One halala decides at both ends.
    for (const [min, max, ids] of [
      ["375", "625", ["cloud-whisk", "indigo-spindle", "paper-orbit"]],
      ["375.01", "625", ["cloud-whisk", "indigo-spindle"]],
      ["375", "624.99", ["cloud-whisk", "paper-orbit"]],
      ["٣٧٥", "٦٢٥", ["cloud-whisk", "indigo-spindle", "paper-orbit"]],
      ["1320", "", ["pebble-compass"]],
      ["", "187.50", ["sprout-lantern"]],
    ]) {
      await apply(page, { min, max });
      await shows(page, ids, `from "${min}" to "${max}"`);
    }
    step("the minimum order counts both boundaries exactly, also in Arabic digits");

    const together = { q: "قابلة للطي", category: "Camping gear", min: "1000", max: "1320", sort: "minimum" };
    await apply(page, together);
    await shows(page, ["pebble-compass"], "all filters together");
    await keeps(page, together);
    await shot(page, "together");
    // Another window comes in between, before anything is sent. The session is checked, and the page is empty meanwhile.
    const unsent = { q: "مغزل", category: "Sewing supplies", min: "500", max: "700", sort: "rating" };
    for (const name of ["category", "sort"]) await field(page, name).selectOption(unsent[name]);
    for (const name of ["min", "max", "q"]) await field(page, name).fill(unsent[name]);
    const during = await page.evaluate(() => {
      window.dispatchEvent(new Event("focus"));
      return document.querySelectorAll('main form, main [data-testid^="supplier-"]').length;
    });
    assert.equal(during, 0, "the page stays while the session is checked");
    await expect(page.getByTestId("apply-filters")).toBeVisible();
    await keeps(page, unsent);
    await expect(field(page, "q")).toBeFocused();
    await shows(page, ["pebble-compass"], "unsent text does not search");
    await page.getByTestId("apply-filters").click();
    await shows(page, ["indigo-spindle"], "what was kept is what is sent");
    await keeps(page, unsent);
    step("what was typed but not sent is still there after another window");

    // Each condition counts: with only one of them changed, nothing is left.
    for (const change of [{ q: "تغليف" }, { category: "Paper packaging" }, { min: "1320.01", max: "2000" }, { max: "1319.99" }]) {
      await apply(page, { ...together, ...change });
      await showsNoMatch(page);
    }
    await apply(page, { sort: "minimum" });
    await shows(page, byMinimum, "the lowest minimum order first");
    await apply(page, { sort: "minimum", min: "375", max: "865" });
    await shows(page, ["paper-orbit", "cloud-whisk", "indigo-spindle", "coral-spoke", "copper-kiln"], "sorted within a range");
    await page.reload();
    await shows(page, ["paper-orbit", "cloud-whisk", "indigo-spindle", "coral-spoke", "copper-kiln"], "the same after a reload");
    step("text, category and amount count together, and the lowest minimum order can come first");

    await apply(page, { q: "لا يوجد مورد بهذا الاسم", sort: "minimum" });
    await showsNoMatch(page);
    await fits(page, "no match");
    await shot(page, "no-match");
    await page.getByTestId("clear-filters").click();
    await expect(page).toHaveURL(url => !url.searchParams.get("q") && url.searchParams.get("store") === "test-one");
    await shows(page, byRating, "after clearing");
    await keeps(page, {});
    step("no match says so, and clearing brings back all eight in the first order");

    for (const wanted of [{ min: "abc" }, { max: "مئة" }, { min: "900", max: "100" }]) {
      const typed = { q: "تبوك", category: "Camping gear", sort: "minimum", ...wanted };
      await apply(page, typed);
      await expect(alert(page)).toBeVisible();
      await expect(alert(page)).toHaveText(/\S/);
      await expect(results(page)).toHaveCount(0);
      await keeps(page, typed);
      assert.deepEqual(holds(await sent(page, here(page)), identity(supplierProfiles)), [], "a wrong amount still sends suppliers");
    }
    await fits(page, "a wrong amount");
    await shot(page, "wrong-amount");
    await apply(page, { q: "تبوك", min: "100", max: "1320" });
    await shows(page, ["pebble-compass"], "after correcting the amount");
    await expect(page.locator('main [role="alert"]')).toHaveCount(0);
    step("a wrong amount is named, keeps what was typed and shows no supplier");

    await page.goto(origin + addressOf("test-two"));
    await refused(page, "another person's store");
    step("another person's store is refused");

    await page.goto(origin + address);
    await shows(page, byRating, "before the right is withdrawn");
    await as(null, "DELETE FROM directory.entitlements WHERE user_id=$1 AND merchant_id='test-one'", [finder.accountId]);
    await page.reload();
    await refused(page, "after the directory right was withdrawn", noDirectory);
    await fits(page, "refused");
    await shot(page, "refused");
    await allow(finder, "test-one");
    await page.reload();
    await shows(page, byRating, "after the right came back");
    step("the directory right withdrawn while signed in closes the page at the next load");

    await as(null, "UPDATE souqak.memberships SET active=false WHERE user_id=$1 AND merchant_id='test-one'", [finder.accountId]);
    await page.reload();
    await refused(page, "with an inactive membership");
    await as(null, "UPDATE souqak.memberships SET active=true WHERE user_id=$1 AND merchant_id='test-one'", [finder.accountId]);
    await page.reload();
    await shows(page, byRating, "after the membership came back");
    step("an inactive membership is refused");
    assert.deepEqual(problems, []);
  }

  async function onOtherScreens() {
    const { page, problems } = await visitor("en", { viewport: { width: 1366, height: 900 } });
    await page.goto(origin + address);
    await signIn(page, reader);
    await shows(page, byRating, "in English on a computer");
    await expect(page.locator("main > [lang=en]")).toHaveAttribute("dir", "ltr");
    await expect(results(page).first()).toContainText(supplierProfiles.find(({ id }) => id === byRating[0]).name.en);
    await fits(page, "in English on a computer");
    await shot(page, "english-computer");
    // Sent with Enter.
    await field(page, "q").fill("tabuk");
    await field(page, "q").press("Enter");
    await shows(page, ["pebble-compass"], "an English city, sent with Enter");
    await page.goBack();
    await shows(page, byRating, "after going back");
    await page.setViewportSize({ width, height: 844 });
    await fits(page, "in English on a phone");
    await shot(page, "english-phone");
    await page.context().addCookies([{ url: origin, name: "souqak-lang", value: "ar" }]);
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.reload();
    await expect(page.locator("main > [lang=ar]")).toHaveAttribute("dir", "rtl");
    await shows(page, byRating, "in Arabic on a computer");
    await fits(page, "in Arabic on a computer");
    await shot(page, "arabic-computer");
    assert.deepEqual(problems, []);
    step("the page also works in English, on a computer and at phone width, and in Arabic on a computer");
  }

  async function withoutDirectory() {
    const { page, problems } = await visitor();
    await page.goto(origin + address);
    await signIn(page, homeOnly);
    await refused(page, "the home right alone", noDirectory);
    // Only the one right was missing.
    await allow(homeOnly, "test-one");
    await page.reload();
    await shows(page, byRating, "with the directory right");
    step("the home right without the directory right shows no supplier");

    // Now the other way round: the directory right stays, and one right of the home at a time is missing.
    const { accountId } = homeOnly;
    await as(null, "DELETE FROM dashboard.entitlements WHERE user_id=$1 AND merchant_id='test-one'", [accountId]);
    await page.reload();
    await refused(page, "without the vendor home", noDirectory);
    await as(null, "INSERT INTO dashboard.entitlements VALUES ($1,'test-one','vendor','home')", [accountId]);
    const holding = names => as(null, "UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1 AND merchant_id='test-one'", [accountId, names]);
    for (const missing of rights) {
      await holding(rights.filter(name => name !== missing));
      await page.reload();
      await refused(page, "without " + missing);
    }
    await holding(rights);
    await page.reload();
    await shows(page, byRating, "with every right again");
    assert.deepEqual(problems, []);
    step("the directory right without any one of the home rights shows no supplier");
  }

  async function ofAnotherStore() {
    const { page, problems } = await visitor();
    await page.goto(origin + addressOf("test-two"));
    await signIn(page, outsider);
    await shows(page, byRating, "in the person's own store");
    await page.goto(origin + address);
    await refused(page, "a member of another store");
    assert.deepEqual(problems, []);
    step("a person with every right in another store is refused in this one");
  }
}
