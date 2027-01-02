import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { png } from "../../tests/file-samples.ts";
import { openBrowser } from "./supplier-browser.mjs";

const store = "test-one";
const item = "test-one-product-9";
const pictures = [png(600, 700), png(700, 600)];
const path = product => `/vendor/home?tab=products&store=${store}&product=${product}`;

export default async function check({ origin, as, addPerson, people, uploads }) {
  assert.ok(uploads, "Run with SOUQAK_TEST_UPLOADS=1 for local synthetic pictures");
  const admin = (sql, values) => as(null, sql, values);
  await admin("UPDATE souqak.products SET price_halalas=41725, published=false WHERE id=$1", [item]);
  await admin("UPDATE inventory.stock SET on_hand=27 WHERE product_id=$1", [item]);
  await admin(`INSERT INTO souqak.product_specifications
    (product_id, merchant_id, position, label_ar, label_en, text_ar, text_en)
    VALUES ($1,$2,1,'الخامة','Material','خشب تجريبي','Synthetic wood')`, [item, store]);
  const reader = await addPerson("merchandisingReader");
  await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [reader.accountId, store, ["vendor.catalog.read", "vendor.order.read"]]);
  const { open, run, shot, sound } = await openBrowser({ origin, world: { people: { ...people, reader } } });

  const owner = await open("vendor", "en", 1366);
  const ids = [];
  try {
    for (const [position, data] of [...pictures, png(800, 600)].entries()) {
      if (position === pictures.length) assert.equal(await uploads.scan(), pictures.length);
      const sent = await owner.context.request.post(`${origin}/api/files/of/${store}/product-picture/${item}`, {
        data, headers: { origin, "x-souqak-account": people.vendor.accountId, "x-file-name": `synthetic-${position}.png`, "x-upload-key": randomUUID() },
      });
      assert.equal(sent.status(), 201, await sent.text());
      ids.push((await sent.json()).result.id);
    }
  } finally {
    await owner.context.close();
  }

  const db = async () => JSON.stringify(await admin(`SELECT p.*, s.on_hand,
    (SELECT jsonb_agg(f ORDER BY f.position) FROM souqak.files f WHERE f.parent_id=p.id) AS files,
    (SELECT jsonb_agg(x ORDER BY x.position) FROM souqak.product_specifications x WHERE x.product_id=p.id) AS specs,
    (SELECT jsonb_agg(h ORDER BY h.id) FROM souqak.product_history h WHERE h.product_id=p.id) AS history
    FROM souqak.products p JOIN inventory.stock s ON s.product_id=p.id WHERE p.id=$1`, [item]));
  const before = await db();
  const pictureUrl = (id, acting = store) => `${origin}/api/files/${id}?as=${acting}`;
  const journey = (lang, width) => async () => {
    const seen = await open("vendor", lang, width);
    await seen.go(path(item));
    await seen.drawer.waitFor();
    const text = await seen.drawer.innerText();
    assert.match(text, lang === "ar" ? /417\.25 ر\.س/ : /417\.25 SAR/);
    assert.match(text, lang === "ar" ? /27 قطعة/ : /27 pieces/);
    assert.match(text, lang === "ar" ? /خشب تجريبي/ : /Synthetic wood/);
    assert.match(text, lang === "ar" ? /مسودة/ : /Draft/);
    assert.equal(await seen.drawer.locator("footer button:disabled").count(), 2);

    const main = seen.drawer.getByRole("img");
    const buttons = seen.drawer.locator("button[aria-pressed]");
    assert.equal(await buttons.count(), 2, "the still-pending picture is omitted");
    await seen.page.waitForFunction(() => document.querySelector("dialog img").naturalWidth === 600);
    assert.equal(new URL(await main.getAttribute("src"), origin).href, pictureUrl(ids[0]));
    await buttons.nth(1).press("Enter");
    await seen.page.waitForFunction(() => document.querySelector("dialog img").naturalWidth === 700);
    assert.equal(await buttons.nth(1).getAttribute("aria-pressed"), "true");
    assert.equal(new URL(await main.getAttribute("src"), origin).href, pictureUrl(ids[1]));
    const file = await seen.context.request.get(pictureUrl(ids[1]));
    assert.equal(file.headers()["cache-control"], "private, no-store");
    assert.deepEqual(await file.body(), pictures[1]);
    await sound(seen.page, width, "dialog", "#product-text, #product-text *");
    await shot(seen.page, `ven-017-merchandising-${lang}-${width}`);
    await seen.drawer.getByTestId("back").click();
    await seen.page.waitForURL(url => !url.searchParams.has("product"));
    return seen;
  };

  await run({
    "stored merchandising en desktop": journey("en", 1366),
    "stored merchandising ar desktop": journey("ar", 1366),
    "stored merchandising en phone": journey("en", 390),
    "stored merchandising ar phone": journey("ar", 390),
    "unknown stock differs from zero, with absent pictures and specifications": async () => {
      const seen = await open("vendor", "en", 1366);
      for (const [product, expected] of [["test-one-product-12", /Stock\s+Unavailable here/], ["test-one-product-8", /Stock\s+0 pieces/]]) {
        await seen.go(path(product));
        await seen.drawer.waitFor();
        const text = await seen.drawer.innerText();
        assert.match(text, expected);
        assert.match(text, /Specifications\s+Unavailable here/);
        assert.match(text, /Product images are unavailable here/);
      }
      return seen;
    },
    "catalog reader without inventory entitlement; foreign store and public denial": async () => {
      const seen = await open("reader", "en", 390);
      await seen.go(path(item));
      await seen.drawer.waitFor();
      assert.match(await seen.drawer.innerText(), /Stock\s+Unavailable here/);
      assert.match(await seen.drawer.innerText(), /Synthetic wood/);
      assert.equal((await seen.context.request.get(pictureUrl(ids[0]))).status(), 200);
      assert.equal((await seen.context.request.get(pictureUrl(ids[2]))).status(), 409);
      await seen.go(path("test-two-product-9"));
      await seen.drawer.waitFor();
      assert.match(await seen.drawer.innerText(), /couldn’t find this product/);
      const outsider = await open("twoStores", "en", 390);
      try {
        assert.equal((await outsider.context.request.get(pictureUrl(ids[0], "test-two"))).status(), 404);
      } finally {
        await outsider.context.close();
      }
      assert.equal((await fetch(pictureUrl(ids[0]))).status, 401);
      return seen;
    },
  });
  assert.equal(await db(), before, "read and denial leave visibility and stored data unchanged");
}
