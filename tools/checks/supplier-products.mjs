// S009 and the supplier's product form in a real browser, signed in. Needs the wishes of T4.2. After `next build`:
//   SOUQAK_PICTURES=ready node tools/app-local.mjs 3163 tools/checks/supplier-products.mjs
// The settings stand in supplier-browser.mjs.
import assert from "node:assert/strict";
import { addSuppliers } from "../../tests/fixtures/supplier-people.mjs";
import { calm } from "./quick-presses.mjs";
import { openBrowser, out, widths } from "./supplier-browser.mjs";

const base = "/supplier/products", list = base + "?store=sup-one";

export default async function check({ origin, as }) {
  const world = await addSuppliers({ as, database: await globalThis.souqakDatabase });
  const { open, rest, sound, run } = await openBrowser({ origin, world });
  const cases = {}, last = {}, rows = at => at.page.locator("main tbody tr");
  const path = at => new URL(at.page.url()).pathname;

  const press = async button => { await calm(button); await button.click(); };
  /** Step 3 of a stored product, where the box "Minimum order" stands. */
  async function toPrice(page) {
    await press(page.locator("main ol button").filter({ has: page.locator("b", { hasText: "3" }) }));
    await page.getByLabel(/^(Minimum order|الحد الأدنى للطلب)/).waitFor();
  }

  for (const lang of ["ar", "en"]) for (const width of widths) cases[`look-${lang}-${width}`] = async () => {
    const at = await open("keeper", lang, width);
    for (const [name, address, before] of [["S009", list], ["S009-new", `${base}/new?store=sup-one`], ["S009-minimum", `${base}/oak-chair?store=sup-one`, toPrice]]) {
      await at.go(address);
      await before?.(at.page);
      await rest(at.page);
      assert.equal(await at.page.locator("html").getAttribute("dir"), lang === "ar" ? "rtl" : "ltr");
      if (out) await at.page.screenshot({ path: `${out}/${name}-${lang}-${width}.png`, fullPage: true });
      await sound(at.page, width, "main");
    }
    return at;
  };

  cases["show-minimum"] = async () => {
    const [product] = await as(null, "SELECT id FROM souqak.products WHERE merchant_id = 'sup-one' ORDER BY number DESC LIMIT 1");
    await as(null, "INSERT INTO sourcing.minimums AS m (product_id, quantity) VALUES ($1, 7) ON CONFLICT (product_id) DO UPDATE SET quantity = 7", [product.id]);
    const at = await open("keeper", "en");
    await at.go(list);
    assert.match(await rows(at).first().innerText(), /7 pieces/);
    await at.page.getByText("Total products").waitFor();
    return at;
  };

  // What is written in the box is sent alone, is there after loading again, and stands in the list. An empty box takes it away.
  last["act-minimum"] = async () => {
    const id = "linen-sheet", at = await open("keeper", "en"), { page } = at, box = page.getByLabel("Minimum order (optional)"), sent = [];
    const [had] = await as(null, "SELECT revision::integer FROM sourcing.minimums WHERE product_id = $1", [id]), from = had?.revision ?? 0;
    page.on("request", one => one.method() !== "GET" && one.url().includes("/api/") && sent.push([new URL(one.url()).pathname, one.postDataJSON()]));
    const form = async () => { await at.go(`${base}/${id}?store=sup-one`); await toPrice(page); };
    const save = async (text, words) => { await box.fill(text); await press(page.getByRole("button", { name: "Save changes", exact: true })); await page.getByText(words).waitFor(); };
    const listed = async () => { await at.go(list); return (await rows(at).filter({ hasText: "Linen sheet" }).locator('td[data-l="Minimum order"]').innerText()).trim(); };
    await form();
    await save("0", "Write a whole number from 1 to 1,000,000, such as 20.");
    await save("20", "The changes are saved, and traders see them now.");
    assert.equal(await listed(), "20 pieces");
    await form();
    assert.equal(await box.inputValue(), "20");
    await save("", "The changes are saved, and traders see them now.");
    assert.equal(await listed(), "No minimum");
    const to = "/api/supplier/quotes/sup-one/minimums/" + id;
    assert.deepEqual(sent, [[to, { quantity: 20, revision: String(from) }], [to, { quantity: 1, revision: String(from + 1) }]]);
    const kept = await as(null, "SELECT quantity FROM sourcing.minimum_history WHERE product_id = $1 ORDER BY id DESC LIMIT 2", [id]);
    assert.deepEqual(kept.map(one => one.quantity), [1, 20]);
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
  return run(cases, last);
}
