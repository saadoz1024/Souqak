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

  /** How this list differs from the approved drawing. Said all at once, so that one difference does not hide the next one. */
  async function differences(at, lang, count) {
    const t = (ar, en) => lang === "ar" ? ar : en, wrong = [];
    const names = await main(at).locator("ul").first().locator("li").evaluateAll(all => all.map(e => e.lastElementChild.firstElementChild.textContent));
    if (names.join() !== [t("متوسط مدة التنفيذ", "Average production time"), t("جاهزة للتسعير", "Ready to price"), t("قيد المراجعة", "In review"), t("طلبات جديدة", "New requests")].join()) wrong.push("the figures stand as " + names.join(", "));
    const lines = await rows(at).evaluateAll(all => all.map(({ cells: { 7: cell } }) => { const words = new Range(); words.selectNodeContents(cell); return new Set([...words.getClientRects()].map(({ top }) => Math.round(top))).size; }));
    if (Math.max(...lines) > 1) wrong.push(`a date takes ${Math.max(...lines)} lines`);
    if (!await main(at).getByText(t(`عرض 1 إلى ${count} من ${count} نتيجة`, `Showing 1 to ${count} of ${count} results`), { exact: true }).count()) wrong.push("nothing says how many are shown");
    return wrong;
  }

  for (const lang of ["ar", "en"]) for (const width of widths) cases[`look-F002-${lang}-${width}`] = async () => {
    const at = await open("maker", lang, width), t = (ar, en) => lang === "ar" ? ar : en;
    await at.go(list);
    assert.equal(await at.page.locator("html").getAttribute("dir"), t("rtl", "ltr"));
    assert.equal(await at.page.title(), t("سوقك | طلبات التصنيع", "Souqak | Manufacturing requests"));
    assert.equal(await rows(at).count(), all);
    assert.deepEqual(await differences(at, lang, all), []);
    assert.deepEqual(await main(at).locator("ul").first().locator("b").allInnerTexts(), [t("أقل من يوم", "Less than a day"), "1", "1", "1"]);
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

  // Alone at the end, because the longer list would change what the others count. The trader's own list has the same page numbers.
  const last = {};
  last["pages"] = async () => {
    for (let n = all; n < 45; n++) await world.request("sent");
    for (const [who, address, name, lang, width] of [["maker", list, "F002", "en", 1440], ["buyer", "/supplier/manufacturing?store=ask-one", "own", "ar", 390], ["maker", list, "F002", "ar", 1440]]) {
      const at = await open(who, lang, width), { page } = at, t = (ar, en) => lang === "ar" ? ar : en, nav = main(at).getByRole("navigation", { name: t("الصفحات", "Pages"), exact: true });
      const says = (from, to) => main(at).getByText(t(`عرض ${from} إلى ${to} من 45 نتيجة`, `Showing ${from} to ${to} of 45 results`), { exact: true }).waitFor();
      const numbers = async () => (await nav.locator("[aria-current], [aria-disabled], a").allInnerTexts()).map(text => text.trim());
      await at.go(address);
      await says(1, 20);
      assert.deepEqual(await numbers(), [t("السابق", "Previous"), "1", "2", "3", t("التالي", "Next")]);
      assert.deepEqual([await nav.locator("[aria-current]").innerText(), await nav.locator("[aria-disabled]").innerText()], ["1", t("السابق", "Previous")]);
      await rest(page);
      await nav.getByRole("link", { name: t("صفحة 2", "Page 2"), exact: true }).click();
      assert.equal(await after(at, "page", "2"), 20);
      await says(21, 40); await rest(page);
      await shot(page, `${name}-second-page-${lang}-${width}`, true);
      await sound(page, width, "main");
      await nav.getByRole("link", { name: t("التالي", "Next"), exact: true }).click();
      assert.equal(await after(at, "page", "3"), 5);
      await says(41, 45);
      assert.equal(await nav.locator("[aria-disabled]").innerText(), t("التالي", "Next"));
      // Another choice begins at the first page again.
      await rest(page); await status(at).selectOption({ index: 1 });
      await page.waitForURL(url => url.searchParams.has("status") && !url.searchParams.has("page"));
      assert.deepEqual(at.errors, []); await at.context.close();
    }
  };

  return run(cases, last);
}
