// SUP-013. The supplier filters stored alerts by read, unread and period, and opens one, which stays unread.
// After a build: node tools/app-local.mjs <free port> tools/checks/supplier-alerts.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { addSuppliers } from "../../tests/fixtures/supplier-people.mjs";
import { openBrowser } from "./supplier-browser.mjs";

const rights = ["supplier.quote.read", "supplier.order.read", "supplier.catalog.read"];
const list = "/supplier/notifications?store=sup-one";

export default async function check({ origin, as, database, addPerson }) {
  const world = await addSuppliers({ as, database });
  const admin = (sql, values) => as(null, sql, values);
  // A real order and a real quote, so that their alerts lead somewhere. Before our people come,
  // because accepting a quote already tells everybody who may see orders.
  const quote = await world.quote("requested"), accepted = await world.quote("accepted", 1);
  const { orderId } = await world.readQuote(accepted);
  assert.ok(orderId);
  const cast = { alerts: rights, colleague: rights, leaver: rights, blank: rights, stock: [rights[2]],
    // A supplier's right that no alert asks for, and rights that are not a supplier's.
    unrelated: ["supplier.stock.write"], bare: ["business.message.read"], both: rights };
  for (const [name, held] of Object.entries(cast)) {
    world.people[name] = await addPerson("alert" + name);
    await admin("INSERT INTO souqak.memberships VALUES ($1,'sup-one',true,$2)", [world.people[name].accountId, held]);
  }
  await admin("INSERT INTO souqak.memberships VALUES ($1,'sup-empty',true,$2)", [world.people.colleague.accountId, rights]);
  await admin("INSERT INTO souqak.memberships VALUES ($1,'sup-empty',true,$2)", [world.people.both.accountId, rights]);
  // These also work in a vendor's store.
  for (const name of ["alerts", "both"]) await admin("INSERT INTO souqak.memberships VALUES ($1,'trader-3',true,'{vendor.order.read}')", [world.people[name].accountId]);

  /** One stored alert for one person, `days` old. The number tells the texts apart on the page. */
  async function alert(name, days, { kind = "supplier.order.new", right = rights[1], vals = {}, subject = randomUUID(), read = false, store = "sup-one" } = {}) {
    const step = randomUUID(), { accountId } = world.people[name];
    await admin("SELECT souqak.notify($1,$2,person => $3,business => $4,permission => $5,vals => $6::jsonb,step => $7)", [kind, subject, accountId, store, right, JSON.stringify(vals), step]);
    const [{ id }] = await admin("SELECT id FROM souqak.notifications WHERE step = $1", [step]);
    await admin("UPDATE souqak.notifications SET at = now() - make_interval(days => $2), read_at = CASE WHEN $3 THEN now() END WHERE id = $1", [id, days, read]);
    return id;
  }
  // From the oldest to the newest, because the bell is in the order in which alerts were made.
  const old = [];
  for (let n = 1; n <= 21; n++) old.unshift(await alert("alerts", 200, { vals: { number: String(5000 + n) } }));
  const month = await alert("alerts", 20, { vals: { number: "6001" }, read: true });
  const week = await alert("alerts", 3, { kind: "supplier.stock.low", right: rights[2], vals: { count: "3" }, subject: "oak-chair" });
  const asked = await alert("alerts", 0, { kind: "supplier.quote.requested", right: rights[0], subject: quote });
  const ordered = await alert("alerts", 0, { vals: { number: orderId }, subject: orderId });
  const newest = await alert("alerts", 0, { vals: { number: "6002" }, read: true });
  const foreign = [await alert("colleague", 0, { vals: { number: "8001" } }), await alert("colleague", 0, { vals: { number: "9001" }, store: "sup-empty" })];
  const vendors = await alert("alerts", 0, { kind: "vendor.order.new", right: "vendor.order.read", vals: { number: "7001" }, store: "trader-3" });
  // Told while they held the right to orders, which was then taken away.
  const mine = await alert("stock", 0, { kind: "supplier.stock.low", right: rights[2], vals: { count: "8" }, subject: "oak-chair" });
  await admin("UPDATE souqak.memberships SET permissions = $2 WHERE user_id = $1", [world.people.stock.accountId, rights]);
  const hidden = await alert("stock", 0, { vals: { number: "8003" } });
  await admin("UPDATE souqak.memberships SET permissions = $2 WHERE user_id = $1", [world.people.stock.accountId, [rights[2]]]);
  await alert("leaver", 0, { vals: { number: "8004" } });
  // Nobody without the right is told. So these two get a stored alert written for them, as if something had gone wrong before.
  const never = {};
  for (const [name, number] of [["unrelated", "8006"], ["bare", "8007"]]) {
    const { accountId } = world.people[name];
    const [{ told }] = await admin("SELECT souqak.notify('supplier.order.new',$1,person => $2,business => 'sup-one',permission => $3,vals => $4::jsonb) AS told", [randomUUID(), accountId, rights[1], JSON.stringify({ number })]);
    assert.equal(told, 0, name + " is not told about orders");
    [{ id: never[name] }] = await admin(`INSERT INTO souqak.notifications (person_id, merchant_id, permission, kind, subject_id, vals, step, caused_by, at)
      SELECT $2, merchant_id, permission, kind, subject_id, $3::jsonb, step, caused_by, at FROM souqak.notifications WHERE id = $1 RETURNING id`, [ordered, accountId, JSON.stringify({ number })]);
  }
  await alert("blank", 200, { vals: { number: "8005" } });

  const { open, rest, sound, shot, run } = await openBrowser({ origin, world });
  // Signing in stores an alert of its own. Those are taken away, so that the counts below are exact.
  for (const name of [...Object.keys(cast), "trader"]) await (await open(name)).context.close();
  await admin("DELETE FROM souqak.simulated_outbox WHERE notification_id IN (SELECT id FROM souqak.notifications WHERE merchant_id IS NULL)");
  await admin("DELETE FROM souqak.notifications WHERE merchant_id IS NULL");
  const marks = async () => JSON.stringify(await admin("SELECT id, read_at::text FROM souqak.notifications ORDER BY id"));
  const stored = await marks();

  const watch = ({ page, errors }) => page.on("request", sent => {
    const { pathname } = new URL(sent.url());
    if (sent.method() !== "GET" && sent.method() !== "HEAD" || pathname.startsWith("/api/notifications")) errors.push(`This screen sent ${sent.method()} ${pathname}`);
  });
  /** Waits until the list holds exactly these alerts in this order. */
  const shows = async (page, expected, what) => {
    let seen;
    for (let tries = 0; tries < 80; tries++) {
      seen = await page.evaluate(() => ({ busy: !!document.querySelector('main [aria-busy="true"]'), ids: [...document.querySelectorAll('tbody button[id^="open-"]')].map(e => e.id.slice(5)) }));
      if (!seen.busy && seen.ids.join() === expected.join()) return;
      await page.waitForTimeout(100);
    }
    assert.deepEqual(seen, { busy: false, ids: expected }, what);
  };
  const recent = [newest, ordered, asked, week, month], unread = [ordered, asked, week, ...old];
  const pick = (page, name, value) => page.locator(`main select[name="${name}"]`).selectOption(value);
  const count = page => page.getByTestId("unread-count").innerText();

  const journey = (lang, width) => async () => {
    const seen = await open("alerts", lang, width), { page, drawer, go } = seen, side = lang === "ar" ? 0 : 1;
    watch(seen);
    // The Orders headline tools keep the selected store on the Alerts link.
    await go("/supplier/orders?store=sup-one");
    const alerts = page.locator("header").getByRole("link", { name: ["التنبيهات", "Alerts"][side], exact: true });
    assert.equal(await alerts.getAttribute("href"), list);
    await alerts.click();
    await page.waitForURL(origin + list);
    await seen.ready();
    await shows(page, [...recent, ...old].slice(0, 20), "everything, the newest first");
    assert.equal(await count(page), "24");
    await sound(page, width, "main");
    await shot(page, `alerts-${lang}-${width}`, true);

    // Read and unread.
    await pick(page, "status", "read");
    await shows(page, [newest, month], "only the read ones");
    await pick(page, "status", "unread");
    await shows(page, unread.slice(0, 20), "only the unread ones");
    assert.equal(await count(page), "24", "the count is of the whole bell");
    // Older ones keep the filter, and another filter starts at the newest.
    await page.locator("main nav").getByRole("link", { name: ["الأقدم", "Older"][side] }).click();
    await shows(page, unread.slice(20), "the unread ones before those");
    await pick(page, "period", "7");
    await shows(page, [ordered, asked, week], "unread in seven days");
    await pick(page, "period", "1");
    await shows(page, [ordered, asked], "unread today");
    await pick(page, "status", "");
    await pick(page, "period", "30");
    await shows(page, recent, "thirty days");
    await pick(page, "status", "unread");
    await pick(page, "period", "7");
    await shows(page, [ordered, asked, week], "both filters");

    // Opening shows it and does not mark it, also after the page is read again.
    await rest(page);
    await seen.row(ordered).click();
    await drawer.waitFor();
    const unreadWord = ["غير مقروء", "Unread"][side];
    for (const part of [orderId, unreadWord]) assert.ok((await drawer.innerText()).includes(part), "the alert shows " + part);
    assert.equal(await drawer.locator("a").getAttribute("href"), `/supplier/orders?store=sup-one&order=${orderId}`);
    await rest(page);
    await sound(page, width, "dialog[open]");
    await shot(page, `open-${lang}-${width}`);
    await page.reload();
    await seen.ready();
    await drawer.waitFor();
    assert.ok((await drawer.innerText()).includes(unreadWord), "still unread after a reload");
    await rest(page);
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "detached" });
    await shows(page, [ordered, asked, week], "closing keeps the filters, and the opened one is still among the unread");
    assert.equal(await count(page), "24");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "open-" + ordered);
    // Back closes too.
    await rest(page);
    await seen.row(week).click();
    await drawer.waitFor();
    assert.equal(await drawer.locator("a").count(), 0, "a product has no page here yet");
    await page.goBack();
    await drawer.waitFor({ state: "detached" });
    await shows(page, [ordered, asked, week], "Back keeps the filters");
    // The alert leads to its order.
    await rest(page);
    await seen.row(ordered).click();
    await drawer.locator("a").click();
    await page.waitForURL(url => url.pathname === "/supplier/orders");
    await seen.ready();
    assert.ok((await drawer.innerText()).includes("#" + orderId.toUpperCase()), "the order page writes the number its own way");
    return seen;
  };

  await run({
    "journey ar 1366": journey("ar", 1366), "journey en 390": journey("en", 390),
    "journey en 1366": journey("en", 1366), "journey ar 390": journey("ar", 390),
    async "an empty period shows no alerts, and the way back shows all"() {
      const at = await open("blank", "en", 390), { page, go } = at;
      watch(at);
      await go(list + "&period=30");
      await shows(page, [], "nothing in the period");
      assert.match(await page.locator("main section").innerText(), /No alert matches/);
      assert.equal(await count(page), "1", "the older one is still unread");
      await sound(page, 390, "main");
      await shot(page, "empty-period", true);
      await page.locator("main section").getByRole("button").click();
      await page.waitForURL(origin + list);
      assert.match(await page.locator("main tbody").innerText(), /8005/);
      await go("/supplier/notifications?store=sup-one&status=read");
      await shows(page, [], "nothing read");
      return at;
    },
    async "a link opens an alert that the filter and the first page do not show"() {
      const at = await open("alerts", "en"), { page, go, drawer } = at;
      watch(at);
      await go(`${list}&status=read&alert=${old.at(-1)}`);
      await drawer.waitFor();
      assert.match(await drawer.innerText(), /5001/);
      await go(`${list}&alert=${asked}`);
      await drawer.waitFor();
      assert.equal(await drawer.locator("a").getAttribute("href"), `/supplier/quotes?store=sup-one&quote=${quote}`);
      return at;
    },
    async "alerts of a colleague, of another store and of nobody are not shown"() {
      const at = await open("alerts", "en"), { page, go, drawer } = at;
      for (const id of [...foreign, vendors, randomUUID()]) {
        await go(`${list}&alert=${id}`);
        await page.getByText("This alert is not available in your store.").waitFor();
        assert.equal(await drawer.count(), 0);
        assert.doesNotMatch(await page.content(), /8001|9001|7001/);
      }
      await go(`${list}&before=${foreign[0]}`);
      await page.waitForURL(origin + list);
      // A store of others, and the person's own vendor store: neither is a supplier's store of theirs.
      for (const store of ["sup-empty", "trader-3"]) {
        await go("/supplier/notifications?store=" + store);
        assert.match(await page.locator("main").innerText(), /do not have the right/);
        assert.doesNotMatch(await page.content(), /8001|9001|7001|unread-count/);
      }
      return at;
    },
    async "each store has its own alerts"() {
      const at = await open("colleague", "en"), { page, go } = at;
      await go("/supplier/notifications");
      await page.locator('main a[href="/supplier/notifications?store=sup-empty"]').click();
      await page.waitForURL(url => url.searchParams.get("store") === "sup-empty");
      await at.ready();
      await shows(page, [foreign[1]], "only of this store");
      await go(list);
      await shows(page, [foreign[0]], "only of the other");
      return at;
    },
    async "an alert for people with another right does not appear"() {
      const at = await open("stock", "en"), { page, go, drawer } = at;
      await go(list);
      await shows(page, [mine], "the stock alert and not the one about an order");
      assert.equal(await count(page), "1");
      await go(`${list}&alert=${hidden}`);
      await page.getByText("This alert is not available in your store.").waitFor();
      assert.equal(await drawer.count(), 0);
      assert.doesNotMatch(await page.content(), /8003/);
      return at;
    },
    async "a person with only an unrelated supplier's right opens the page and sees nothing of an order"() {
      const at = await open("unrelated", "en"), { page, go, drawer } = at;
      watch(at);
      for (const filter of ["", "&status=unread", "&period=1"]) {
        await go(list + filter);
        await shows(page, [], "no alert" + filter);
        assert.equal(await count(page), "0");
        assert.doesNotMatch(await page.content(), /8006/);
      }
      await go(`${list}&alert=${never.unrelated}`);
      await page.getByText("This alert is not available in your store.").waitFor();
      assert.equal(await drawer.count(), 0);
      assert.equal(await count(page), "0");
      const content = await page.content();
      assert.ok(!content.includes("8006") && !content.includes(orderId));
      await shot(page, "unrelated-right", true);
      return at;
    },
    async "a supplier's store in which the person holds no supplier's right is refused"() {
      const at = await open("bare", "en"), { page, go } = at;
      for (const path of ["/supplier/notifications", list, `${list}&alert=${never.bare}`]) {
        await go(path);
        assert.match(await page.locator("main").innerText(), /do not have the right/);
        assert.doesNotMatch(await page.content(), /unread-count|data-read|8007/);
      }
      return at;
    },
    async "with stores of both kinds only the supplier's stores are offered"() {
      const at = await open("both", "en"), { page, go } = at;
      await go("/supplier/notifications");
      const offered = await page.locator('main a[href*="store="]').evaluateAll(all => all.map(one => one.getAttribute("href")).sort());
      assert.deepEqual(offered, ["sup-empty", "sup-one"].map(id => "/supplier/notifications?store=" + id));
      assert.ok(!(await page.content()).includes("trader-3"));
      await shot(page, "choice", true);
      await go("/supplier/notifications?store=trader-3");
      assert.match(await page.locator("main").innerText(), /do not have the right/);
      return at;
    },
    async "nobody signed in, and a person without a supplier store, are refused"() {
      const guest = await open(null, "en");
      await guest.page.goto(`${origin}${list}&status=unread&alert=${ordered}`);
      await guest.page.waitForURL(url => url.pathname === "/sign-in" && url.searchParams.get("next") === `${list}&status=unread&alert=${ordered}`);
      assert.ok(!(await guest.page.content()).includes(orderId));
      await guest.context.close();
      const at = await open("trader", "en", 390), { page, go } = at;
      for (const path of ["/supplier/notifications", list, `${list}&alert=${ordered}`]) {
        await go(path);
        assert.match(await page.locator("main").innerText(), /do not have the right/);
        assert.doesNotMatch(await page.content(), /unread-count|data-read/);
      }
      await shot(page, "denied", true);
      return at;
    },
  }, {
    async "a right and then the membership taken away while the page is open"() {
      const at = await open("leaver", "en"), { page, go } = at;
      await go(list);
      assert.match(await page.locator("main tbody").innerText(), /8004/);
      await admin("UPDATE souqak.memberships SET permissions = $2 WHERE user_id = $1", [world.people.leaver.accountId, [rights[2]]]);
      await page.evaluate(() => dispatchEvent(new Event("focus")));
      await page.getByText("No alerts yet.").waitFor();
      assert.doesNotMatch(await page.locator("main").innerText(), /8004/);
      await admin("UPDATE souqak.memberships SET active = false WHERE user_id = $1", [world.people.leaver.accountId]);
      await page.evaluate(() => dispatchEvent(new Event("focus")));
      await page.getByText("You do not have the right").waitFor();
      return at;
    },
    async "nothing in any case changed a stored read mark"() { assert.equal(await marks(), stored); },
  });
}
