// V030 in a real browser, signed in, with one invented supplier in the list. After `next build`:
//   SOUQAK_PICTURES=ready node tools/app-local.mjs 3162 tools/checks/vendor-suppliers.mjs
// The settings stand in supplier-browser.mjs.
import assert from "node:assert/strict";
import { addSuppliers } from "../../tests/fixtures/supplier-people.mjs";
import { openBrowser, out, widths } from "./supplier-browser.mjs";

const list = "/vendor/suppliers?store=trader-1";

export default async function check({ origin, as }) {
  const world = await addSuppliers({ as, database: await globalThis.souqakDatabase });
  const { open, rest, sound, run } = await openBrowser({ origin, world });
  const cases = {}, cards = at => at.page.locator("main li:has(h2)");

  for (const lang of ["ar", "en"]) for (const width of widths) cases[`look-${lang}-${width}`] = async () => {
    const at = await open("trader", lang, width);
    await at.go(list);
    assert.equal(await at.page.locator("html").getAttribute("dir"), lang === "ar" ? "rtl" : "ltr");
    assert.equal(await cards(at).count(), 1);
    await rest(at.page);
    if (out) await at.page.screenshot({ path: `${out}/V030-${lang}-${width}.png`, fullPage: true });
    await sound(at.page, width, "main");
    return at;
  };

  cases["act-heart"] = async () => {
    const at = await open("trader"), posts = [], heart = at.page.locator("main button[aria-pressed]");
    at.page.on("request", request => request.method() === "POST" && request.url().includes("/favorite-suppliers/") && posts.push(request.postDataJSON()));
    await at.go(list);
    await heart.dblclick();
    await at.page.locator('main button[aria-pressed="true"]').waitFor();
    assert.deepEqual(posts, [{ supplier: "north-supply", favorite: true }], "a double press counts once");
    // Read again from the server, not from the screen.
    await at.page.reload();
    await at.page.locator('main button[aria-pressed="true"]').waitFor();
    return at;
  };

  cases["act-search"] = async () => {
    const at = await open("trader", "en"), box = at.page.getByRole("searchbox", { name: "Search for a supplier" });
    await at.go(list);
    await box.fill("no such supplier");
    await box.press("Enter");
    await at.page.getByText("No supplier matches. Change the search.").waitFor();
    assert.equal(new URL(at.page.url()).searchParams.get("search"), "no such supplier");
    await box.fill("Furniture");
    await box.press("Enter");
    await cards(at).first().waitFor();
    assert.equal(await at.page.getByRole("link", { name: /^View products/ }).getAttribute("href"), "/vendor/suppliers/north-supply?store=trader-1");
    return at;
  };

  cases["state-no-right"] = async () => {
    const at = await open("supplier", "en");
    await at.go("/vendor/suppliers?store=sup-one");
    await at.page.getByRole("heading", { name: "Suppliers" }).waitFor();
    assert.equal(await cards(at).count(), 0);
    return at;
  };
  return run(cases);
}
