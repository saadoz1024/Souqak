// S014 and S015 in a real browser, signed in as an invented supplier, with two invented factories in the list. After `next build`:
//   node tools/app-local.mjs 3166 tools/checks/factories.mjs
// The settings stand in supplier-browser.mjs.
import assert from "node:assert/strict";
import { addFactories } from "../../tests/fixtures/factory-people.mjs";
import { openBrowser, out, widths } from "./supplier-browser.mjs";

const list = "/supplier/factories?store=ask-one";

export default async function check({ origin, as }) {
  const world = await addFactories({ as, database: await globalThis.souqakDatabase });
  const { open, rest, sound, run } = await openBrowser({ origin, world });
  const one = `/supplier/factories/${world.ids["fab-one"]}?store=ask-one`;
  const cases = {}, cards = at => at.page.locator("main li:has(h2)"), main = at => at.page.getByRole("main");

  for (const lang of ["ar", "en"]) for (const width of widths) for (const [screen, address] of [["S014", list], ["S015", one]]) cases[`look-${screen}-${lang}-${width}`] = async () => {
    const at = await open("buyer", lang, width);
    await at.go(address);
    assert.equal(await at.page.locator("html").getAttribute("dir"), lang === "ar" ? "rtl" : "ltr");
    const names = screen === "S014" ? { ar: "المصانع", en: "Factories" } : { ar: "تفاصيل المصنع", en: "Factory details" };
    assert.equal(await at.page.title(), (lang === "ar" ? "سوقك | " : "Souqak | ") + names[lang]);
    if (screen === "S014") assert.equal(await cards(at).count(), 2);
    await main(at).getByText(lang === "ar" ? "20 يومًا" : "20 days").first().waitFor();
    assert.equal(await main(at).getByText(/NaN|undefined|null/).count(), 0);
    // Nobody has rated them, so no star may stand there.
    assert.equal(await main(at).getByText(lang === "ar" ? "التقييم" : "Rating").count(), 0);
    await rest(at.page);
    if (out) await at.page.screenshot({ path: `${out}/${screen}-${lang}-${width}.png`, fullPage: true });
    await sound(at.page, width, "main");
    return at;
  };

  for (const [name, address] of [["list", list], ["page", one]]) cases["act-heart-" + name] = async () => {
    const at = await open("buyer"), posts = [], heart = at.page.locator("main button[aria-pressed]").first();
    at.page.on("request", request => request.method() === "POST" && request.url().includes("/favorite-factories/") && posts.push(request.postDataJSON()));
    await at.go(address);
    const before = await heart.getAttribute("aria-pressed");
    await heart.dblclick();
    await at.page.locator(`main button[aria-pressed="${before === "true" ? "false" : "true"}"]`).first().waitFor();
    assert.equal(posts.length, 1, "a double press counts once");
    // Read again from the server, not from the screen.
    await at.page.reload();
    assert.notEqual(await heart.getAttribute("aria-pressed"), before);
    return at;
  };

  cases["act-search-and-open"] = async () => {
    const at = await open("buyer", "en"), box = at.page.getByRole("searchbox", { name: "Search for a factory" });
    await at.go(list);
    await box.fill("no such factory");
    await box.press("Enter");
    await at.page.getByText("No factory matches. Change the search.").waitFor();
    assert.equal(new URL(at.page.url()).searchParams.get("search"), "no such factory");
    await box.fill("factory one");
    await box.press("Enter");
    await cards(at).filter({ hasText: "Invented factory one" }).waitFor();
    assert.equal(await cards(at).count(), 1);
    await cards(at).getByRole("link", { name: "View factory", exact: true }).click();
    await at.page.getByRole("heading", { name: "Factory details" }).waitFor();
    const ask = await at.page.getByRole("link", { name: "Request manufacturing", exact: true }).getAttribute("href");
    assert.equal(new URL(ask, origin).searchParams.get("factory"), world.ids["fab-one"]);
    return at;
  };

  cases["state-missing"] = async () => {
    const at = await open("buyer", "en");
    await at.go("/supplier/factories/no-such-factory?store=ask-one");
    await at.page.getByText("This factory is not in the list now.").waitFor();
    return at;
  };

  // Somebody who only reads sees no heart and no way to ask, and somebody without the right sees nothing.
  cases["state-rights"] = async () => {
    const at = await open("buyerReads", "en");
    await at.go(list);
    assert.equal(await cards(at).count(), 2);
    assert.equal(await at.page.locator("main button[aria-pressed]").count() + await at.page.getByRole("link", { name: "Request manufacturing" }).count(), 0);
    return at;
  };
  cases["state-denied"] = async () => {
    const at = await open("buyerWithout", "en");
    await at.go(list);
    await at.page.getByText("You do not have the right to open this page.").first().waitFor();
    assert.equal(await cards(at).count(), 0);
    return at;
  };

  return run(cases);
}
