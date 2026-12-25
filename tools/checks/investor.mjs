// I001, I002, I003 and I005 in a real browser, signed in, on invented stores that agreed to show investors their figures. After `next build`:
//   SOUQAK_INVESTOR_FIGURES=1 SOUQAK_MESSAGES=1 SOUQAK_PICTURES=ready node tools/app-local.mjs 3161 tools/checks/investor.mjs
// Without SOUQAK_INVESTOR_FIGURES=1 only the closed state is checked. The other settings stand in supplier-browser.mjs.
//
// The people and stores come from tests/fixtures/investor-people.mjs:
//   people: `investor` with every investor right in the business `fund-one`, `reader` with investor.store.read alone.
//   stores: `full` agreed to all four groups and has orders in each of the last 13 whole weeks but one, which has too few;
//           `sales` agreed to its sales only; `few` agreed to everything and has too few orders in every week.
//   Each store is { id, ar, en }, and no name begins with the name of another one.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { addInvestors } from "../../tests/fixtures/investor-people.mjs";
import { openBrowser, widths } from "./supplier-browser.mjs";

const mine = "store=fund-one", figuresOpen = process.env.SOUQAK_INVESTOR_FIGURES === "1";

export default async function check({ origin, as, addPerson, database }) {
  const world = await addInvestors({ as, addPerson, database }), { full, sales, few } = world.stores;
  const { open, rest, sound, shot, run } = await openBrowser({ origin, world });
  const button = (at, name) => at.getByRole("button", { name, exact: true });
  const address = page => new URL(page.url()).pathname + decodeURIComponent(new URL(page.url()).search);
  const pages = {
    I001: `/investor/home?${mine}`, I002: `/investor/compare?${mine}&stores=${full.id},${sales.id},${few.id}&days=90`,
    I003: `/investor/stores?${mine}`, I005: `/investor/stores/${full.id}?${mine}&days=90`,
  };
  const cases = {}, last = {};

  if (!figuresOpen) {
    cases.closed = async () => {
      const at = await open("investor", "en", 1366), { page } = at;
      for (const name of ["I002", "I003", "I005"]) { await at.go(pages[name]); await page.getByText("Souqak has not opened stores' figures to investors yet", { exact: false }).waitFor(); }
      // The own enquiries do not depend on the stores' figures.
      await at.go(pages.I001);
      await page.getByRole("heading", { name: "Your enquiries" }).waitFor();
      assert.equal(await page.getByText("Stores' figures are not open to investors yet.").count(), 1);
      return at;
    };
    return run(cases);
  }

  for (const lang of ["ar", "en"]) for (const width of widths) for (const [name, path] of Object.entries(pages)) cases[`${name}-${lang}-${width}`] = async () => {
    const at = await open("investor", lang, width), { page } = at;
    await at.go(path);
    assert.equal(await page.locator("html").getAttribute("dir"), lang === "ar" ? "rtl" : "ltr");
    await shot(page, `${name}-${lang}-${width}`, true);
    await sound(page, width, "main");
    return at;
  };

  for (const lang of ["ar", "en"]) {
    const t = (ar, en) => lang === "ar" ? ar : en;
    cases[`chart-${lang}`] = async () => {
      const at = await open("investor", lang, 390), { page } = at, slider = page.getByRole("slider");
      await at.go(pages.I005);
      const table = page.getByRole("group", { name: t("الإيرادات أسبوعاً بأسبوع", "Revenue by week") }).locator("tbody tr"), told = [];
      assert.equal(await table.count(), 13);
      await slider.focus();
      // From the last week back to the first: what is said is what stands in the table, and the missing week says why.
      for (let week = 12; week >= 0; week--) {
        const row = await table.nth(week).locator("td").first().innerText(), value = await slider.getAttribute("aria-valuetext");
        assert.ok(value.endsWith(": " + row), `week ${week}: "${value}" and in the table "${row}"`);
        told.push(row);
        await page.keyboard.press("ArrowLeft");
      }
      assert.equal(told.filter(row => row === t("عدد الطلبات غير كافٍ", "Too few orders")).length, 1);
      // Time runs from left to right in both languages, and the missing week is a gap: two lines, not one.
      const plot = await page.locator("svg:has(polyline)").boundingBox();
      await page.mouse.click(plot.x + 1, plot.y + plot.height / 2);
      assert.equal(await slider.inputValue(), "0");
      assert.equal(await page.locator("polyline").count(), 2);
      await page.getByRole("link", { name: t("آخر 7 أيام", "Last 7 days") }).click(); await at.ready();
      assert.equal(await page.locator("polyline").count(), 0);
      await page.getByText(t("والأسبوع الواحد رقم واحد", "a single week is one figure"), { exact: false }).waitFor();
      return at;
    };
    cases[`compare-${lang}`] = async () => {
      const at = await open("investor", lang, 1366), { page, drawer } = at, add = button(page, t("إضافة متجر", "Add a store"));
      await at.go(`/investor/compare?${mine}`);
      assert.equal(await page.locator("main table").count(), 0);
      for (const store of [full, sales]) {
        await add.click(); await drawer.waitFor(); await rest(page);
        await drawer.getByRole("searchbox").fill(store[lang]); await page.keyboard.press("Enter");
        await Promise.all([page.waitForURL(url => url.search.includes(store.id)), drawer.locator("li", { hasText: store[lang] }).getByRole("button").click()]);
        await at.ready();
      }
      assert.equal(address(page), `/investor/compare?${mine}&stores=${full.id},${sales.id}`);
      const table = page.locator("main table").first(), heads = await table.locator("thead th").allInnerTexts();
      assert.deepEqual(heads.slice(1, 3), [full[lang], sales[lang]]);
      // The second store agreed to its sales only.
      assert.equal(await table.getByRole("row", { name: t("معدل النمو", "Growth rate") }).locator("td").nth(1).innerText(), t("لم يشاركه المتجر", "Not shared by the store"));
      const [file] = await Promise.all([page.waitForEvent("download"), button(page, t("تصدير التقرير", "Export report")).click()]);
      const csv = await readFile(await file.path(), "utf8");
      assert.ok(csv.includes(full[lang]) && csv.includes(sales[lang]), "the file names both stores");
      return at;
    };
  }

  cases.rights = async () => {
    const at = await open("reader", "en", 1366), { page } = at;
    await at.go(`/investor/stores/${full.id}?${mine}`);
    assert.equal(await page.getByRole("link", { name: "Compare with a store" }).count() + await button(page, "Message the owner").count(), 0);
    // The direct link does not help either.
    await at.go(pages.I002);
    await page.getByText("You do not have the right to open this page.", { exact: false }).waitFor();
    assert.equal(await page.locator("main table").count(), 0);
    return at;
  };

  // These two write, so they run alone and one after the other.
  last.favourite = async () => {
    const at = await open("investor", "en", 390), { page } = at, heart = button(page, "Favourite: " + full.en), row = page.locator("main tbody tr", { hasText: full.en });
    // The home page lists the favourites only, so the heart alone brings the store there.
    await at.go(pages.I001);
    assert.equal(await row.count(), 0);
    await at.go(pages.I005);
    assert.equal(await heart.getAttribute("aria-pressed"), "false");
    await Promise.all([page.waitForResponse(answer => answer.url().includes("/api/investor/watchlist/") && answer.ok()), heart.click()]);
    await at.go(pages.I001);
    await row.waitFor();
    return at;
  };
  last.letter = async () => {
    const at = await open("investor", "en", 390), { page, drawer } = at, words = "An invented question about the second branch", sent = [];
    page.on("request", request => request.method() === "POST" && request.url().includes("/api/investor/enquiries/") && sent.push(request.postDataJSON()));
    await at.go(pages.I005);
    await button(page, "Message the owner").click(); await drawer.waitFor(); await rest(page);
    await button(drawer, "Send").click();
    assert.equal(sent.length, 0, "an empty form is not sent");
    await drawer.getByRole("radio", { name: "Partnership" }).check();
    await drawer.getByLabel("Amount to invest").fill("100000"); await drawer.getByLabel("Goal of the investment").fill("A second branch");
    await drawer.getByLabel("Write your message").fill(words);
    // Closing the window loses nothing that was written.
    await button(drawer, "Close").click(); await rest(page); await button(page, "Message the owner").click(); await drawer.waitFor(); await rest(page);
    assert.equal(await drawer.getByLabel("Write your message").inputValue(), words);
    await button(drawer, "Send").dblclick();
    await page.getByText(words).waitFor();
    assert.equal(sent.length, 1, "two quick presses send one message");
    await at.go(pages.I001);
    const row = page.locator("main li", { hasText: words }), question = page.getByRole("dialog");
    assert.equal(await row.getByText("New", { exact: true }).count(), 1);
    await row.getByRole("button", { name: "Withdraw" }).click(); await question.waitFor(); await rest(page);
    await button(question, "Keep the enquiry").click(); await rest(page);
    assert.equal(sent.length, 1, "keeping it asks the server nothing");
    await row.getByRole("button", { name: "Withdraw" }).click(); await question.waitFor(); await rest(page);
    await button(question, "Withdraw the enquiry").click();
    await row.getByText("Withdrawn", { exact: true }).waitFor();
    assert.equal(await row.getByRole("button", { name: "Withdraw" }).count(), 0);
    return at;
  };
  await run(cases, last);
}
