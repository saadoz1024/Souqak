// The supplier's stored quotes, from the dashboard to one quote and back.
// After a build: node tools/app-local.mjs <free port> tools/checks/supplier-quotes.mjs
// Parts can run side by side on ports of their own: SOUQAK_PICTURES=ready SOUQAK_STEPS="journey ar" (or "journey en", "^(?!journey)").
import assert from "node:assert/strict";
import { money } from "../../lib/supplier-format.ts";
import { statusWords, tabOf, tabs } from "../../lib/supplier-quotes.ts";
import { addSuppliers } from "../../tests/fixtures/supplier-people.mjs";
import { openBrowser } from "./supplier-browser.mjs";

export default async function check({ origin, as, database }) {
  const world = await addSuppliers({ as, database });
  const quotes = await world.addQuotes(), stored = {};
  for (const [state, id] of Object.entries(quotes)) stored[state] = await world.readQuote(id);
  assert.deepEqual(Object.fromEntries(Object.entries(stored).map(([state, { status }]) => [state, status])),
    { requested: "requested", offered: "offered", accepted: "accepted", expired: "expired", declined: "declined", draft: "draft" });
  const everything = () => as(null, "SELECT to_jsonb(q) AS row FROM sourcing.quotes q ORDER BY id");
  const before = JSON.stringify(await everything());

  const { open, rest, sound, shot, run, settle } = await openBrowser({ origin, world });
  const heading = { ar: "عروض الأسعار", en: "Quotes" }, entry = { ar: "عروض أسعار متجرك", en: "Your store's quotes" };
  const at = (page, path) => page.waitForURL(url => url.pathname === path);
  const watch = ({ page, errors }) => page.on("request", sent => { if (sent.method() !== "GET" && new URL(sent.url()).pathname.startsWith("/api/supplier/")) errors.push("This screen sent a change: " + sent.url()); });

  const journey = (lang, width, person) => async () => {
    const seen = await open(null, lang, width), { page, drawer } = seen, side = lang === "ar" ? 0 : 1;
    watch(seen);
    // The dashboard as it was: the directory, its own tabs and their addresses, without signing in.
    await page.goto(origin + "/dashboards");
    await page.locator('a[data-area="supplier"]').click();
    await at(page, "/supplier/home");
    const home = page.getByTestId("supplier-home");
    await home.waitFor();
    await page.goto(origin + "/supplier/home?tab=quotes&period=30d");
    await home.getByTestId("supplier-overview").waitFor();
    assert.equal(new URL(page.url()).searchParams.get("tab"), "quotes");
    await home.getByTestId("supplier-overview").click();
    const link = page.getByRole("link", { name: entry[lang], exact: true });
    await link.waitFor();
    assert.equal(await home.locator("h1").count(), 1);
    await shot(page, `home-${lang}-${width}`);

    // Quotes opens from it, after signing in.
    await link.click();
    await at(page, "/sign-in");
    await settle(page);
    await page.fill("#email", world.people[person].email);
    await page.fill("#password", world.people[person].password);
    await page.press("#password", "Enter");
    await at(page, "/supplier/quotes");
    await seen.ready();
    assert.equal(new URL(page.url()).searchParams.get("store"), "sup-one");
    assert.equal(await page.locator("main h1").innerText(), heading[lang]);
    await sound(page, width, "main");
    await shot(page, `quotes-${lang}-${width}`, true);

    // Back returns to the dashboard.
    await page.goto(origin + "/supplier/home");
    await link.click();
    await at(page, "/supplier/quotes");
    await seen.ready();
    await page.goBack();
    await at(page, "/supplier/home");
    await home.waitFor();
    await link.click();
    await at(page, "/supplier/quotes");
    await seen.ready();

    // Every tab: find the quote, open it, compare it with what is stored.
    for (const [state, quote] of Object.entries(stored)) {
      const tab = tabOf(state);
      await page.locator("section nav a").filter({ hasText: tabs[tab].words[side] }).click();
      await page.waitForFunction(name => document.querySelector("section nav a[aria-current]")?.textContent.includes(name) && !document.querySelector('main [aria-busy="true"]'), tabs[tab].words[side]);
      await page.locator('input[type="search"]').fill(quote.number);
      await page.waitForURL(url => url.searchParams.get("search") === quote.number);
      await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 1 && !document.querySelector('main [aria-busy="true"]'));
      const row = page.locator("tbody tr");
      assert.match(await row.innerText(), new RegExp(quote.number));
      await rest(page);
      await seen.row(quote.id).click();
      await drawer.waitFor();
      const text = await drawer.innerText(), offer = quote.offers[0] ?? quote.draft;
      for (const part of [quote.number, quote.partner.name[lang], statusWords[state][side], ...(offer ? [money(offer.totalMinor, lang)] : []),
        ...(offer ?? quote.request).lines.flatMap(line => [lang === "ar" ? line.nameAr : line.nameEn, money(line.totalMinor, lang)])])
        assert.ok(text.includes(part), `${state}: the detail shows ${part}`);
      assert.equal(await drawer.getAttribute("data-revision"), quote.revision);
      // Nothing here but closing, and the way to the form (SUP-005) while the request can be answered: an expired offer can be renewed.
      const answer = { requested: ["إعداد العرض", "Prepare the quote"], offered: ["تعديل العرض", "Change the quote"], expired: ["تعديل العرض", "Change the quote"] }[state];
      assert.deepEqual(await drawer.locator("a").evaluateAll(all => all.map(a => [a.textContent, a.getAttribute("href")])), answer ? [[answer[side], `/supplier/quotes/new?store=sup-one&quote=${quote.id}`]] : []);
      assert.equal(await drawer.locator("button").count(), 1);
      // Right after opening no press gets through: see question.ts.
      await rest(page);
      if (state === "offered") { await sound(page, width, "dialog[open]"); await shot(page, `detail-${lang}-${width}`); }
      if (state === "requested") await page.goBack(); else await page.keyboard.press("Escape");
      await drawer.waitFor({ state: "detached" });
      await page.waitForURL(url => !url.searchParams.has("quote"));
      assert.equal(new URL(page.url()).searchParams.get("search"), quote.number, "closing keeps the search");
      await rest(page);
    }
    // A search without a result, and the way out of it.
    await page.locator('input[type="search"]').fill("zzzz");
    await page.waitForURL(url => url.searchParams.get("search") === "zzzz");
    await page.locator("section").getByRole("button").click();
    await page.waitForURL(url => !url.searchParams.has("search"));
    return seen;
  };

  const nothingOf = async page => {
    const html = await page.content();
    for (const { number, partner } of Object.values(stored)) for (const secret of [number, partner.name.ar]) assert.ok(!html.includes(secret), "no data of the quote in the page: " + secret);
  };
  const notice = { denied: "You do not have the right to open this page", missing: "We could not find this quote in your store" };

  await run({
    "journey ar 1366": journey("ar", 1366, "supplier"),
    "journey en 1366": journey("en", 1366, "supplierWriter"),
    "journey ar 390": journey("ar", 390, "supplier"),
    "journey en 390": journey("en", 390, "supplierWriter"),
    "another supplier": async () => {
      const seen = await open("supplierEmpty", "en", 1366), { page, go } = seen;
      await go("/supplier/quotes?store=sup-empty");
      assert.match(await page.locator("main").innerText(), /No quotes yet/);
      const own = page.url();
      for (const { id } of Object.values(stored)) {
        await go("/supplier/quotes?store=sup-empty&quote=" + id);
        assert.match(await page.locator("main").innerText(), new RegExp(notice.missing));
        // The address of the page holds the id that was asked for, so only the trader can give something away.
        const text = await page.locator("main").innerText();
        for (const { number, partner } of Object.values(stored)) assert.ok(!text.includes(number) && !text.includes(partner.name.ar) && !text.includes(partner.name.en));
      }
      await go("/supplier/quotes?store=sup-one&quote=" + stored.offered.id);
      assert.match(await page.locator("main").innerText(), new RegExp(notice.denied));
      assert.equal(await page.locator("dialog, table").count(), 0);
      await go(new URL(own).pathname + new URL(own).search);
      return seen;
    },
    "no right to read quotes": async () => {
      const seen = await open("supplierReads", "en", 390), { page, go } = seen;
      for (const path of ["/supplier/quotes", "/supplier/quotes?store=sup-one"]) {
        await go(path);
        assert.match(await page.locator("main").innerText(), new RegExp(notice.denied));
        await nothingOf(page);
      }
      await sound(page, 390, "main");
      return seen;
    },
    "two stores": async () => {
      const seen = await open("supplierTwo", "en", 390), { page, go } = seen;
      await go("/supplier/quotes");
      assert.equal(await page.locator("main ul a").count(), 2);
      await page.locator('main ul a[href$="sup-empty"]').click();
      await page.waitForURL(url => url.searchParams.get("store") === "sup-empty");
      return seen;
    },
    "a right withdrawn while the page is open": async () => {
      const seen = await open("supplierWithout", "en", 1366), { page, go } = seen;
      await go("/supplier/quotes");
      await page.locator("tbody tr").first().waitFor();
      await as(null, "UPDATE souqak.memberships SET permissions = '{}' WHERE user_id = $1", [world.people.supplierWithout.accountId]);
      await page.evaluate(() => dispatchEvent(new Event("focus")));
      await page.getByText(notice.denied).waitFor();
      assert.equal(await page.locator("tbody tr").count(), 0);
      return seen;
    },
  });
  assert.equal(JSON.stringify(await everything()), before, "reading changed no quote");
  for (const [state, id] of Object.entries(quotes)) {
    const now = await world.readQuote(id);
    assert.deepEqual([now.status, now.revision], [stored[state].status, stored[state].revision]);
  }
  console.log("Stored quotes are the same before and after.");
}
