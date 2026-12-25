// S009 and the supplier's product form in a real browser, signed in. Needs the wishes of T4.2. After `next build`:
//   SOUQAK_PICTURES=ready node tools/app-local.mjs 3163 tools/checks/supplier-products.mjs
// The settings stand in supplier-browser.mjs.
import assert from "node:assert/strict";
import { addSuppliers } from "../../tests/fixtures/supplier-people.mjs";
import { openBrowser, out, widths } from "./supplier-browser.mjs";

const base = "/supplier/products", list = base + "?store=sup-one";

export default async function check({ origin, as }) {
  const world = await addSuppliers({ as, database: await globalThis.souqakDatabase });
  const { open, rest, sound, run } = await openBrowser({ origin, world });
  const cases = {}, rows = at => at.page.locator("main tbody tr");
  const path = at => new URL(at.page.url()).pathname;

  for (const lang of ["ar", "en"]) for (const width of widths) cases[`look-${lang}-${width}`] = async () => {
    const at = await open("keeper", lang, width);
    for (const [name, address] of [["S009", list], ["S009-new", `${base}/new?store=sup-one`]]) {
      await at.go(address);
      await rest(at.page);
      assert.equal(await at.page.locator("html").getAttribute("dir"), lang === "ar" ? "rtl" : "ltr");
      if (out) await at.page.screenshot({ path: `${out}/${name}-${lang}-${width}.png`, fullPage: true });
      await sound(at.page, width, "main");
    }
    return at;
  };

  cases["show-minimum"] = async () => {
    const { rows: [product] } = await as(null, "SELECT id FROM souqak.products WHERE merchant_id = 'sup-one' ORDER BY number DESC LIMIT 1");
    await as(null, "INSERT INTO sourcing.minimums AS m (product_id, quantity) VALUES ($1, 7) ON CONFLICT (product_id) DO UPDATE SET quantity = 7", [product.id]);
    const at = await open("keeper", "en");
    await at.go(list);
    assert.match(await rows(at).first().innerText(), /7 pieces/);
    await at.page.getByText("Total products").waitFor();
    return at;
  };

  // Every link of the list and of the form stays with the supplier.
  cases["act-stay"] = async () => {
    const at = await open("keeper", "en");
    await at.go(list);
    assert.equal(await at.page.locator('main a[href^="/vendor/"]').count(), 0);
    await at.page.locator(`main tbody a[href^="${base}/"]`).first().click();
    await at.page.waitForURL(url => /^\/supplier\/products\/(?!new)[^/]+$/.test(url.pathname));
    assert.equal(await at.page.locator('main a[href^="/vendor/"]').count(), 0);
    await at.go(`${base}/new?store=sup-one`);
    assert.equal(path(at), base + "/new");
    return at;
  };

  cases["state-no-right"] = async () => {
    const at = await open("trader", "en");
    await at.go(list);
    await at.page.getByText("You do not have the right to open this page.").waitFor();
    assert.equal(await rows(at).count(), 0);
    return at;
  };
  return run(cases);
}
