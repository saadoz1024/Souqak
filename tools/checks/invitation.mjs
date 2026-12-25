// The invitation to a store in a real browser, on real rows: the vendor adds the person, who answers it here.
//   node tools/app-local.mjs 3170 tools/checks/invitation.mjs
// SOUQAK_SHOTS=<folder> keeps pictures. SOUQAK_PART=looks or steps runs one half, so that both can run side by side.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { launch, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, part = process.env.SOUQAK_PART;

export default async function check({ origin, people, as }) {
  if (out) mkdirSync(out, { recursive: true });
  const browser = await launch(), failures = [], sessions = {}, real = await globalThis.souqakDatabase, address = process.env.SOUQAK_DATABASE_URL;
  const back = () => { globalThis.souqakDatabase = Promise.resolve(real); process.env.SOUQAK_DATABASE_URL = address; };
  const step = async (name, work) => {
    try { await work(); console.log("ok   " + name); }
    catch (error) { failures.push(name); console.log("FAIL " + name + "\n     " + error.message.split("\n").slice(0, 8).join("\n     ")); }
    finally { back(); }
  };
  async function open(who, path, lang = "en", width = 1440) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([...(sessions[who] ?? []).filter(one => one.name !== "souqak-lang"), { name: "souqak-lang", value: lang, url: origin }]);
    const page = await context.newPage(), errors = [];
    page.setDefaultTimeout(15_000);
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(origin + path, { waitUntil: "load", timeout: 60_000 });
    await settle(page);
    return { page, main: page.locator("main"), errors, close: () => context.close() };
  }
  const headers = { "Content-Type": "application/json", Origin: origin };
  /** As the vendor's own page sends it. */
  const team = async (path, body) => {
    const answer = await fetch(origin + "/api/vendor/team/test-one" + path, { method: "POST", body: JSON.stringify(body),
      headers: { ...headers, "X-Souqak-Account": people.vendor.accountId, cookie: sessions.vendor.map(one => `${one.name}=${one.value}`).join("; ") } });
    const { result, error } = await answer.json();
    assert.ok(result, "the vendor's change: " + error);
    return result.person;
  };
  const invite = (more = {}) => team("", { key: randomUUID(), name: "Invited Person", email: people.shopper.email, role: "orders", status: "active", ...more });
  const clear = () => as(null, "UPDATE team_private.people SET email=NULL, email_key=NULL WHERE merchant_id='test-one' AND account_id=$1", [people.shopper.accountId])
    .then(() => as(null, "DELETE FROM team_private.people WHERE merchant_id='test-one' AND state='invited' AND name='Invited Person'"));
  const nameStore = (id, name) => as(null, "UPDATE souqak.stores SET label=$2 WHERE id=$1", [id, name]);
  const link = person => "/invitation?id=" + person.id;
  const accept = main => main.getByRole("button", { name: "Accept the invitation" });
  /** The button for the other language reads the page again and keeps what the person did here. */
  const switchTo = (page, name) => page.getByRole("button", { name, exact: true }).click();

  async function sound({ page, errors }, width) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    if (width < 500) assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("a, button")].filter(e => e.checkVisibility() && e.getBoundingClientRect().height < 44).map(e => e.outerHTML.slice(0, 90))), [], "at least 44 px");
    // While the page is read again Next takes the title away for up to 0.3 s and puts it back.
    await page.waitForFunction(() => document.title);
    const { violations } = await new AxeBuilder({ page }).analyze();
    assert.deepEqual(violations.map(v => v.id + ": " + v.nodes[0].html.slice(0, 140)), []);
    assert.deepEqual(errors, []);
  }
  try {
    await Promise.all([nameStore("test-one", "Test Store One"), nameStore("test-two", "Test Store Two")]);
    await Promise.all(["vendor", "shopper", "twoStores"].map(async who => {
      const context = await browser.newContext(), page = await context.newPage();
      await page.goto(origin + "/invitation?id=some-link", { timeout: 60_000 });
      assert.equal(new URL(page.url()).searchParams.get("next"), "/invitation?id=some-link", "a guest signs in and comes back");
      await settle(page);
      await page.fill("#email", people[who].email);
      await page.fill("#password", people[who].password);
      await page.press("#password", "Enter");
      await page.waitForURL(url => url.pathname === "/invitation", { timeout: 60_000 });
      sessions[who] = await context.cookies();
      await context.close();
    }));
    if (part !== "steps") await looks();
    if (part !== "looks") await steps();
  } finally { back(); await browser.close(); }
  console.log(failures.length ? "FAILED: " + failures.join(", ") : "all passed");
  assert.deepEqual(failures, []);

  async function looks() {
    const person = await invite();
    const cases = ["ar", "en"].flatMap(lang => [1440, 768, 390, 360].map(width => ({ lang, width })));
    await Promise.all([1, 2, 3].map(async () => {
      for (let one; (one = cases.shift());) {
        const { lang, width } = one;
        await step(`${lang}-${width}: the invitation, and none for this account`, async () => {
          for (const [name, path] of [["open", link(person)], ["none", "/invitation?id=other"]]) {
            const shown = await open("shopper", path, lang, width);
            try {
              if (out) await shown.page.screenshot({ path: `${out}/invitation-${name}-${lang}-${width}.png`, fullPage: true });
              await sound(shown, width);
              if (name === "open") {
                await shown.main.getByRole("heading", { level: 1, name: /Test Store One$/ }).waitFor();
                assert.equal(await shown.main.locator("dd").first().innerText(), "Test Store One");
              }
              assert.equal(await shown.page.locator("html").getAttribute("dir"), lang === "en" ? "ltr" : "rtl");
            } finally { await shown.close(); }
          }
        });
      }
    }));
  }

  async function steps() {
    const shot = async (page, name) => out && page.screenshot({ path: `${out}/invitation-${name}-en-1440.png` });
    let person;
    await step("role and rights are what the server says, and there is no Decline yet", async () => {
      await clear(); person = await invite();
      await as(null, "UPDATE team_private.people SET permissions=ARRAY['vendor.catalog.read','vendor.order.accept','vendor.order.read'] WHERE id=$1", [person.id]);
      const shown = await open("shopper", link(person)), { main } = shown;
      assert.deepEqual((await main.locator("ul li").allInnerTexts()).map(text => text.replace(/\s+/g, " ")), ["Orders and returns See and change", "Products and stock See only"]);
      await main.getByText("Orders manager").waitFor();
      await main.getByText("Signed in as " + people.shopper.email).waitFor();
      assert.equal(await main.getByRole("button", { name: /Decline/ }).count(), 0);
      await shown.close();
    });
    await step("a store without a recorded name is called as on an order", async () => {
      await nameStore("test-one", null);
      try {
        const shown = await open("shopper", link(person));
        // The word "store" is what the products of this test store carry.
        await shown.main.getByRole("heading", { level: 1, name: "Join store", exact: true }).waitFor();
        assert.equal(await shown.main.locator("dd").first().innerText(), "store", "no empty row");
        await shot(shown.page, "unnamed"); await sound(shown, 1440); await shown.close();
      } finally { await nameStore("test-one", "Test Store One"); }
    });
    await step("another account sees nothing of it, and can change the account", async () => {
      const { page, main, close } = await open("twoStores", link(person));
      await main.getByText("There is no invitation for this account").waitFor();
      assert.doesNotMatch(await main.innerText(), /Orders manager|Invited Person|shopper@/);
      await close();
      // With a session of its own, because signing out ends it.
      const other = await open("shopper", "/invitation?id=nothing");
      await other.page.route("**/api/account/sign-out", route => route.fulfill({ json: {} }));
      await other.main.getByRole("button", { name: "Use another account" }).click();
      await other.page.waitForURL(url => url.pathname === "/invitation" || url.searchParams.get("next") === "/invitation?id=nothing");
      await other.close();
    });
    await step("it ends while the page is open", async () => {
      const shown = await open("shopper", link(person));
      await as(null, "UPDATE team_private.people SET expires_at=now() - interval '1 minute' WHERE id=$1", [person.id]);
      await accept(shown.main).click();
      await shown.main.getByRole("heading", { name: "This invitation has ended" }).waitFor();
      await settle(shown.page); await shot(shown.page, "expired"); await sound(shown, 1440); await shown.close();
    });
    await step("an invitation that has ended before opens as ended, and nothing can be accepted", async () => {
      const shown = await open("shopper", link(person));
      await shown.main.getByRole("heading", { level: 1, name: "This invitation has ended" }).waitFor();
      await shown.main.getByText("Ask the store to renew it").waitFor();
      assert.equal(await accept(shown.main).count(), 0);
      await sound(shown, 1440); await shown.close();
    });
    await step("the store cancels it while the page is open", async () => {
      await clear(); person = await invite();
      const shown = await open("shopper", link(person));
      await team("/" + person.id, { action: "remove", revision: person.revision });
      await accept(shown.main).click();
      await shown.main.getByRole("heading", { name: "This invitation is no longer available" }).waitFor();
      await shot(shown.page, "missing"); await sound(shown, 1440);
      await switchTo(shown.page, "العربية");
      await shown.main.getByRole("heading", { name: "هذه الدعوة لم تعد متاحة" }).waitFor();
      await shown.close();
    });
    await step("another account signs in in a second tab", async () => {
      await clear(); person = await invite();
      const shown = await open("shopper", link(person));
      await shown.page.context().addCookies(sessions.twoStores.filter(one => one.name !== "souqak-lang"));
      await accept(shown.main).click();
      await shown.main.getByText("Another account is signed in on this browser now").waitFor();
      await shot(shown.page, "other-account"); await shown.close();
    });
    await step("the connection breaks after it is accepted, and the second press joins", async () => {
      const shown = await open("shopper", link(person)), { page, main } = shown;
      await page.route("**/api/account/invitations", async route => { await route.fetch(); await route.abort(); });
      await accept(main).click();
      await main.getByText("The connection broke").waitFor();
      await shot(page, "lost"); await sound(shown, 1440);
      await page.unroute("**/api/account/invitations");
      await accept(main).dblclick();
      await main.getByRole("heading", { name: "You joined Test Store One" }).waitFor();
      await shot(page, "joined"); await sound(shown, 1440);
      // The page is read again, and the accepted invitation is no longer in the list.
      await switchTo(page, "العربية");
      await main.getByRole("heading", { name: "انضممت إلى Test Store One" }).waitFor();
      await main.getByRole("link", { name: "فتح لوحة المتجر" }).waitFor();
      await shot(page, "joined-again"); await sound(shown, 1440);
      await switchTo(page, "English");
      await main.getByRole("heading", { name: "You joined Test Store One" }).waitFor();
      const [{ permissions }] = await as(null, "SELECT permissions FROM souqak.memberships WHERE user_id=$1 AND merchant_id='test-one' AND active", [people.shopper.accountId]);
      assert.ok(permissions.includes("vendor.order.accept"));
      await main.getByRole("link", { name: "Open the store's dashboard" }).click();
      await page.locator("main tbody tr").first().waitFor();
      await shown.close();
    });
    await step("already working in the store", async () => {
      await clear(); person = await invite();
      const shown = await open("shopper", link(person));
      await accept(shown.main).click();
      await shown.main.getByRole("heading", { name: "You are already in this store" }).waitFor();
      await shot(shown.page, "taken"); await sound(shown, 1440); await shown.close();
    });
    await step("two invitations: the person chooses, and one that starts stopped says so", async () => {
      await clear();
      const [{ id }] = await as(null, "SELECT id FROM team_private.people WHERE merchant_id='test-one' AND account_id=$1", [people.shopper.accountId]);
      const [{ revision }] = await as(null, "SELECT revision::text FROM team_private.people WHERE id=$1", [id]);
      await team("/" + id, { action: "remove", revision });
      person = await invite({ status: "inactive" });
      await as(null, `INSERT INTO team_private.people (merchant_id, name, email, email_key, role, permissions, state, granted_by, expires_at)
        SELECT 'test-two', 'Second', email, email_key, 'support', permissions, 'invited', $2, now() + interval '3 days' FROM team_private.people WHERE id=$1`, [person.id, people.twoStores.accountId]);
      const ends = days => as(null, "UPDATE team_private.people SET expires_at=now() + $1 * interval '1 day' WHERE merchant_id='test-two' AND state='invited'", [days]);
      await ends(-1);
      const before = await open("shopper", "/invitation");
      assert.deepEqual(await before.main.locator("ul a").evaluateAll(all => all.map(one => [...one.children].map(part => part.textContent))),
        [["Test Store One", "Orders manager"], ["Test Store Two", "Ended"]], "the ended one is last and says so");
      await sound(before, 1440); await before.close();
      await ends(3);
      const shown = await open("shopper", "/invitation"), { main } = shown;
      assert.deepEqual((await main.locator("ul a bdi").allInnerTexts()).sort(), ["Test Store One", "Test Store Two"]);
      await shot(shown.page, "two"); await sound(shown, 1440);
      await main.locator(`ul a[href$="${person.id}"]`).click();
      await accept(main).click();
      await main.getByText("The store has not activated your account yet").waitFor();
      await shot(shown.page, "stopped");
      await switchTo(shown.page, "العربية");
      await main.getByText("لم يفعّل المتجر حسابك بعد").waitFor();
      // The answer belongs to the account that gave it, not to the next one in this browser.
      await shown.page.context().addCookies(sessions.twoStores.filter(one => one.name !== "souqak-lang"));
      await switchTo(shown.page, "English");
      await main.getByRole("heading", { name: "There is no invitation for this account" }).waitFor();
      assert.doesNotMatch(await main.innerText(), /Test Store One|You joined/);
      await shown.close();
    });
    await step("could not be loaded, and an app without a database", async () => {
      globalThis.souqakDatabase = Promise.resolve({ ...real, query: (who, sql, ...rest) => { if (sql.includes("own_invitations")) throw Error("Test"); return real.query(who, sql, ...rest); } });
      const shown = await open("shopper", "/invitation?id=x");
      await shown.main.getByRole("heading", { name: "The invitation could not be loaded" }).waitFor();
      await shot(shown.page, "failed"); await sound(shown, 1440); await shown.close();
      delete globalThis.souqakDatabase; delete process.env.SOUQAK_DATABASE_URL;
      const closed = await open("shopper", "/invitation?id=x");
      await closed.main.getByRole("heading", { name: "Invitations are not available yet" }).waitFor();
      await closed.close();
    });
  }
}
