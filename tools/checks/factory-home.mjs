// The factory's home (F001) in a real browser, signed in, against the real server. After `next build`:
//   node tools/app-local.mjs 3169 tools/checks/factory-home.mjs
// The settings stand in supplier-browser.mjs.
import assert from "node:assert/strict";
import { addFactories } from "../../tests/fixtures/factory-people.mjs";
import { openBrowser, widths } from "./supplier-browser.mjs";

const home = "/factory/home?store=fab-one", list = "/factory/requests?store=fab-one";
const words = (ar, en) => ({ ar, en }), tables = words("طاولات", "Tables"), shelves = words("رفوف", "Shelves"), benches = words("مقاعد", "Benches"), lamps = words("مصابيح", "Lamps");
const long = words("كراسٍ قابلة للطي باسم طويل جداً لا يتسع له سطر واحد من هذا الجدول", "Folding chairs with a very long name that does not fit into one line of this table");
/** The oldest first. Eight are new and seven are drawn, six products are asked for and five are drawn. */
const wanted = [["sent", lamps, 60], ["sent", tables], ["sent", tables], ["sent", tables], ["sent", shelves], ["sent", shelves], ["sent", long, 300], ["sent", benches, 200],
  ["review"], ["ready"], ["ready"], ["quoted"], ["finished"], ["finished"], ["finished"], ["rejected"], ["received"]];

export default async function check({ origin, as }) {
  const world = await addFactories({ as, database: await globalThis.souqakDatabase }), made = [];
  for (const [state, productType, quantity] of wanted) {
    const one = await world.request(state === "rejected" ? "sent" : state, { ...(productType && { productType }), ...(quantity && { quantity }) });
    if (state === "rejected") await world.step("maker", "factory", one.offer, "reject", { reason: "No line is free" });
    made.push(one);
  }
  // Two suppliers of the test world work in factories too: one in both, one without a right that this page needs.
  for (const [name, store, right] of [["buyerEmpty", "fab-one", "factory.request.read"], ["buyerEmpty", "fab-two", "factory.request.read"], ["buyerWithout", "fab-one", "factory.profile.read"]])
    await as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [world.people[name].accountId, store, [right]]);
  const { rows: [named] } = await world.member("maker").query("SELECT * FROM souqak.my_memberships()", []);

  const { open, shot, sound, firstBytes, run } = await openBrowser({ origin, world });
  const cases = {}, last = {}, main = at => at.page.getByRole("main"), part = (at, name) => main(at).getByRole("region", { name, exact: true }), rows = where => where.locator("tbody tr");
  const figures = at => main(at).getByRole("list", { name: /^(Factory summary|ملخص المصنع)$/ }).getByRole("link");
  /** What is written there, each piece once and in one line. */
  const read = async where => (await where.allInnerTexts()).map(text => text.replace(/\s+/g, " ").trim());
  const arrive = async (at, address) => { await at.page.waitForURL(url => url.pathname + url.search === address); await at.ready(); };
  const denied = "You do not have the right to open this page. Ask the owner of the factory for it.";

  for (const lang of ["ar", "en"]) for (const width of widths) cases[`look-${lang}-${width}`] = async () => {
    const at = await open("maker", lang, width), t = (ar, en) => lang === "ar" ? ar : en;
    await at.go(home);
    assert.equal(await at.page.locator("html").getAttribute("dir"), t("rtl", "ltr"));
    assert.equal(await at.page.title(), t("سوقك | الرئيسية", "Souqak | Home"));
    assert.deepEqual(await read(main(at).getByRole("heading", { level: 1 })), [t("أهلاً، ", "Welcome, ") + named["name_" + lang]]);
    assert.equal(await main(at).getByText(/NaN|undefined|null/).count(), 0);
    assert.deepEqual(await read(figures(at).locator("b")), ["17", "1", "8", "3"]);
    assert.deepEqual([await rows(part(at, t("طلبات جديدة", "New requests"))).count(), await rows(part(at, t("أكثر المنتجات طلباً", "Most requested products"))).count(),
      await part(at, t("الإشعارات", "Notifications")).getByRole("listitem").count()], [7, 5, 4]);
    await shot(at.page, `F001-${lang}-${width}`, true);
    await sound(at.page, width, "main");
    return at;
  };

  // The five numbers of the page are all different, so none can stand in the place of another. Each opens a list with as many requests.
  cases["act-numbers"] = async () => {
    const at = await open("maker", "en"), { page } = at;
    await at.go(home);
    assert.deepEqual(await read(figures(at)), ["Total requests 17", "Completed requests 1", "New requests 8", "In production 3"]);
    for (const [n, address, count] of [[0, list, 17], [1, list + "&status=completed", 1], [3, list + "&status=production", 3]]) {
      await figures(at).nth(n).click();
      await arrive(at, address);
      assert.equal(await rows(main(at)).count(), count, address);
      await page.goBack(); await arrive(at, home);
    }
    // The third one with the keyboard alone.
    await figures(at).nth(1).focus();
    await page.keyboard.press("Tab");
    assert.deepEqual(await page.evaluate(() => [document.activeElement.textContent, getComputedStyle(document.activeElement).outlineStyle]), ["New requests8", "solid"]);
    await page.keyboard.press("Enter");
    await arrive(at, list + "&status=new");
    assert.equal(await rows(main(at)).count(), 8);
    return at;
  };

  cases["act-lists"] = async () => {
    const at = await open("maker", "en");
    await at.go(home);
    // The newest first. The oldest of the eight new ones is not here.
    assert.deepEqual(await read(rows(part(at, "New requests")).locator("td:first-child")), made.slice(1, 8).reverse().map(({ number }) => "#" + number));
    assert.deepEqual(await read(rows(part(at, "Most requested products"))),
      ["Chairs Furniture 9 900 pieces", "Tables Furniture 3 300 pieces", "Shelves Furniture 2 200 pieces", long.en + " Furniture 1 300 pieces", "Benches Furniture 1 200 pieces"]);
    // The bell of this person in this factory: signing in is told there too. Below it stands the last request, which went the whole way.
    const notices = await read(part(at, "Notifications").getByRole("listitem")), told = notices.filter(text => !text.startsWith("New sign-in "));
    assert.ok(notices.length === 4 && told.length > 0, notices.join("\n"));
    assert.deepEqual(notices.slice(-told.length), told, "the newest first");
    for (const [n, text] of told.entries()) assert.ok(text.startsWith(["Request complete", "Receipt confirmed", "Quote accepted", "New manufacturing request"][n] + " ") && text.includes(made.at(-1).number), text);
    return at;
  };

  cases["act-ways"] = async () => {
    const at = await open("maker", "en"), { page } = at, { number } = made[7], quick = part(at, "Quick actions");
    await at.go(home);
    await part(at, "New requests").getByRole("link", { name: "View request " + number, exact: true }).click();
    await page.getByRole("heading", { level: 1, name: "Request details #" + number }).waitFor();
    await page.goBack(); await arrive(at, home);
    assert.deepEqual(await read(quick.getByRole("listitem")), ["Manufacturing requests Everything traders asked your factory for", "Create a quote Ready to price: 2"]);
    for (const [link, address, count] of [[part(at, "New requests").getByRole("link", { name: "View all new requests", exact: true }), list + "&status=new", 8],
      [quick.getByRole("link").first(), list, 17], [quick.getByRole("link").last(), list + "&status=ready", 2]]) {
      await link.click();
      await arrive(at, address);
      assert.equal(await rows(main(at)).count(), count, address);
      await page.goBack(); await arrive(at, home);
    }
    return at;
  };

  /** Both languages one after the other: signing in is a notice of its own, and here nothing must be left in the bell. */
  cases["state-empty"] = async () => { await (await empty("ar", 390)).context.close(); return empty("en", 1440); };
  async function empty(lang, width) {
    const at = await open("makerTwo", lang, width), t = (ar, en) => lang === "ar" ? ar : en;
    for (const table of ["simulated_outbox", "notifications"]) await as(null, `DELETE FROM souqak.${table} WHERE person_id = $1`, [world.people.makerTwo.accountId]);
    await at.go("/factory/home?store=fab-two");
    assert.deepEqual(await read(figures(at).locator("b")), ["0", "0", "0", "0"]);
    for (const line of [t("لا توجد طلبات بعد. يظهر الطلب هنا عندما يرسله تاجر إلى مصنعك.", "No requests yet. A request appears here when a trader sends it to your factory."),
      t("لم يصل إلى مصنعك أي طلب في آخر 30 يوماً.", "No request reached your factory in the last 30 days."), t("لا توجد إشعارات بعد.", "No notifications yet."),
      t("لا يوجد طلب جاهز للتسعير الآن", "No request is ready to price now")]) assert.equal(await main(at).getByText(line, { exact: true }).count(), 1, line);
    // The four numbers and "Manufacturing requests". A quote cannot be written now, and there is nothing to view.
    assert.equal(await main(at).getByRole("link").count(), 5);
    await shot(at.page, `F001-empty-${lang}-${width}`, true);
    await sound(at.page, width, "main");
    assert.deepEqual(at.errors, []);
    return at;
  }

  // Either right opens the page, and shows only its own parts.
  for (const [name, count, there, gone] of [["makerReads", 4, ["Quick actions", "New requests", "Notifications"], ["Most requested products"]],
    ["makerWithout", 0, ["Most requested products", "Notifications"], ["Quick actions", "New requests"]]]) cases["state-rights-" + name] = async () => {
    const at = await open(name, "en", 1366);
    await at.go(home);
    assert.equal(await figures(at).count(), count);
    for (const one of there) assert.equal(await part(at, one).count(), 1, one);
    for (const one of gone) assert.equal(await part(at, one).count(), 0, one);
    assert.equal(await main(at).getByText(/Create a quote|could not be loaded/).count(), 0);
    await sound(at.page, 1366, "main");
    return at;
  };

  // Without either right, and in a factory of somebody else.
  for (const [name, store] of [["buyerWithout", "fab-one"], ["maker", "fab-two"]]) cases["state-denied-" + name] = async () => {
    const at = await open(name, "en");
    await at.go("/factory/home?store=" + store);
    await main(at).getByText(denied).waitFor();
    assert.equal(await main(at).locator("section, table, li").count(), 0);
    return at;
  };
  cases["state-choose"] = async () => {
    const at = await open("buyerEmpty", "en"), one = await open("maker", "en");
    await at.go("/factory/home");
    await main(at).getByText("Choose the factory").waitFor();
    assert.equal(await main(at).getByRole("link").count(), 2);
    await main(at).getByRole("link").last().click();
    await at.page.getByRole("heading", { level: 1, name: "Welcome" }).waitFor();
    assert.match(new URL(at.page.url()).search, /^\?store=fab-(one|two)$/);
    // With one factory there is nothing to choose.
    await one.go("/factory/home");
    assert.equal(new URL(one.page.url()).search, "?store=fab-one");
    await one.context.close();
    return at;
  };
  cases["state-signed-out"] = async () => {
    const at = await open(null, "en");
    await at.page.goto(origin + home);
    await at.page.waitForURL(url => url.pathname === "/sign-in");
    assert.equal(new URL(at.page.url()).searchParams.get("next"), home);
    return at;
  };
  cases["state-loading"] = async () => {
    const at = await open("maker", "ar");
    assert.ok((await firstBytes(at.context, home)).includes("جارٍ التحميل"), "the first bytes already say that it loads");
    return at;
  };

  /** While these functions of the database are gone. Alone at the end, because every open page would miss them. */
  async function without(names, work) {
    const move = (name, from, to) => as(null, `ALTER FUNCTION ${name}${from} RENAME TO ${name.split(".")[1]}${to}`);
    for (const name of names) await move(name, "", "_away");
    try { return await work(); } finally { for (const name of names) await move(name, "_away", ""); }
  }
  last["state-failed"] = async () => {
    const at = await open("maker", "en"), said = main(at).getByText("A part of this page could not be loaded just now, so it is not shown here.");
    await without(["souqak.report_factory_figures"], async () => {
      await at.go(home);
      assert.deepEqual([await said.count(), await rows(part(at, "New requests")).count(), await part(at, "Most requested products").count()], [1, 7, 0]);
      await shot(at.page, "F001-failed-en-1440", true);
      await sound(at.page, 1440, "main");
    });
    await main(at).getByRole("link", { name: "Load the page again" }).click();
    await part(at, "Most requested products").waitFor(); await at.ready();
    assert.equal(await said.count(), 0);
    await without(["souqak.report_factory_figures", "manufacturing.list_offers", "souqak.list_notifications"], async () => {
      await at.go(home);
      assert.equal(await main(at).getByText("This page could not be loaded just now.").count(), 1);
      assert.equal(await main(at).locator("section, table, li").count(), 0);
    });
    return at;
  };
  // Asked before, and nothing is new: "View all" leads to all of them.
  last["state-nothing-new"] = async () => {
    const { offer } = await world.request("sent", { factories: [world.ids["fab-two"]] }), at = await open("makerTwo", "en", 390);
    await world.step("makerTwo", "factory", offer, "review");
    await at.go("/factory/home?store=fab-two");
    assert.equal(await part(at, "New requests").getByText("No new requests right now.", { exact: true }).count(), 1);
    await part(at, "New requests").getByRole("link", { name: "View all requests", exact: true }).click();
    await arrive(at, "/factory/requests?store=fab-two");
    assert.equal(await rows(main(at)).count(), 1);
    return at;
  };

  await run(cases, last);
}
