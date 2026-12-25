// F002 in a real browser, signed in as an invented factory that has a request in every state. After `next build`:
//   node tools/app-local.mjs 3168 tools/checks/factory.mjs
// The settings stand in supplier-browser.mjs.
import assert from "node:assert/strict";
import { addFactories } from "../../tests/fixtures/factory-people.mjs";
import { openBrowser, widths } from "./supplier-browser.mjs";

const list = "/factory/requests?store=fab-one", english = "Folding chairs with a very long name that was written in one language only";

export default async function check({ origin, as }) {
  const world = await addFactories({ as, database: await globalThis.souqakDatabase });
  const { open, rest, shot, sound, run } = await openBrowser({ origin, world });
  // One after the other, so that the newest number is the last one.
  const made = {}, chair = { sku: "chair-1", sizes: "S, M, L, XL, XXL", color: { ar: "كحلي", en: "Navy" } };
  for (const [state, fields] of Object.entries({ sent: chair, review: { sku: "chair-1", productType: { en: english } }, ready: { sku: "table-2" }, quoted: {}, accepted: {}, finished: {}, received: {} })) made[state] = await world.request(state, fields);
  made.rejected = await world.request("sent");
  await world.step("maker", "factory", made.rejected.offer, "reject", { reason: "No line is free" });
  const all = Object.keys(made).length;

  const cases = {}, rows = at => at.page.locator("main tbody tr"), row = (at, state) => rows(at).filter({ hasText: "#" + made[state].number }), main = at => at.page.getByRole("main");
  const pick = (at, name) => main(at).getByRole("combobox", { name, exact: true }), status = at => main(at).locator("form select").first();
  /** Waits until the list of the new address stands there, then counts it. */
  const after = async (at, name, value) => { await at.page.waitForURL(url => (url.searchParams.get(name) ?? "") === value); await at.ready(); return rows(at).count(); };

  for (const lang of ["ar", "en"]) for (const width of widths) cases[`look-F002-${lang}-${width}`] = async () => {
    const at = await open("maker", lang, width), t = (ar, en) => lang === "ar" ? ar : en;
    await at.go(list);
    assert.equal(await at.page.locator("html").getAttribute("dir"), t("rtl", "ltr"));
    assert.equal(await at.page.title(), t("سوقك | طلبات التصنيع", "Souqak | Manufacturing requests"));
    assert.equal(await rows(at).count(), all);
    assert.deepEqual(await main(at).locator("ul").first().locator("b").allInnerTexts(), ["1", "1", "1", t("أقل من يوم", "Less than a day")]);
    assert.equal(await main(at).getByText(/NaN|undefined|null/).count(), 0);
    // A word that has no Arabic stands on the Arabic page as it was written.
    assert.equal(await row(at, "review").getByText(english).count(), 1);
    for (const [state, words] of [["sent", t("جديد", "New")], ["quoted", t("أُرسل عرض السعر", "Quote sent")], ["finished", t("قيد التصنيع", "In production")], ["received", t("مكتمل", "Completed")], ["rejected", t("اعتذرت عنه", "Declined")]])
      assert.equal(await row(at, state).getByText(words, { exact: true }).count(), 1, state);
    await rest(at.page);
    await shot(at.page, `F002-${lang}-${width}`, true);
    await sound(at.page, width, "main");
    return at;
  };

  cases["act-filter"] = async () => {
    const at = await open("maker", "en"), { page } = at;
    await at.go(list);
    for (const [group, count] of [["progress", 5], ["quoted", 1], ["cancelled", 1], ["", all]]) {
      await status(at).selectOption(group);
      assert.equal(await after(at, "status", group), count, group);
      await rest(page);
    }
    await pick(at, "Product").selectOption("chair-1");
    assert.equal(await after(at, "sku", "chair-1"), 2);
    await rest(page);
    const month = await pick(at, "Period").locator("option").nth(1).getAttribute("value");
    await pick(at, "Period").selectOption(month);
    assert.equal(await after(at, "month", month), 2);
    assert.equal(new URL(page.url()).searchParams.get("sku"), "chair-1", "one filter keeps the other");
    await rest(page);
    // Read again from the address alone.
    await page.reload(); await at.ready();
    assert.deepEqual([await rows(at).count(), await pick(at, "Product").inputValue(), await pick(at, "Period").inputValue()], [2, "chair-1", month]);
    // An old link names a month that the choice does not offer any more.
    await at.go(list + "&month=2024-01");
    assert.deepEqual([await rows(at).count(), await pick(at, "Period").inputValue()], [0, "2024-01"]);
    await main(at).getByRole("button", { name: "Show all requests" }).click();
    assert.equal(await after(at, "month", ""), all);
    return at;
  };

  cases["act-search-and-open"] = async () => {
    const at = await open("maker", "en"), { page } = at, box = main(at).getByRole("searchbox", { name: "Trader or request number" }), { number } = made.quoted;
    await at.go(list);
    await box.fill("#" + number); await box.press("Enter");
    assert.equal(await after(at, "search", "#" + number), 1);
    await rest(page);
    await box.fill("invented supplier"); await box.press("Enter");
    assert.equal(await after(at, "search", "invented supplier"), all, "the trader is found by the public name");
    await rest(page);
    await main(at).getByRole("link", { name: "View request " + number, exact: true }).click();
    await page.getByRole("heading", { level: 1, name: "Request details #" + number }).waitFor();
    await page.goBack(); await at.ready();
    assert.deepEqual([new URL(page.url()).searchParams.get("search"), await rows(at).count()], ["invented supplier", all], "back comes to the same list");
    return at;
  };

  // The last request of the last page may be gone: the page before it is shown.
  cases["state-page-gone"] = async () => {
    const at = await open("maker", "en");
    await at.go(list + "&page=9&status=progress");
    assert.deepEqual([new URL(at.page.url()).search, await rows(at).count()], ["?store=fab-one&status=progress", 5]);
    return at;
  };
  cases["state-empty"] = async () => {
    const at = await open("makerTwo", "en", 390);
    await at.go("/factory/requests?store=fab-two");
    await main(at).getByText("No requests yet.").waitFor();
    await main(at).getByText("Nothing completed yet").waitFor();
    await sound(at.page, 390, "main");
    return at;
  };
  cases["state-reads-only"] = async () => {
    const at = await open("makerReads", "en");
    await at.go(list);
    assert.equal(await rows(at).count(), all);
    return at;
  };
  cases["state-denied"] = async () => {
    const at = await open("makerWithout", "en");
    await at.go(list);
    await at.page.getByText("You do not have the right to open this page.").first().waitFor();
    assert.equal(await rows(at).count(), 0);
    return at;
  };
  cases["state-signed-out"] = async () => {
    const at = await open(null, "en");
    await at.page.goto(origin + list);
    await at.page.waitForURL(url => url.pathname === "/sign-in");
    assert.equal(new URL(at.page.url()).searchParams.get("next"), list);
    return at;
  };

  return run(cases);
}
