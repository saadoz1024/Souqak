// The drawer of a supplier's order shows the reference of each document paired with it, and nothing else about one.
// After a build: node tools/app-local.mjs <free port> tools/checks/supplier-order-documents.mjs
import assert from "node:assert/strict";
import { orderDocuments } from "../../tests/fixtures/order-documents.mjs";
import { addSuppliers } from "../../tests/fixtures/supplier-people.mjs";
import { openBrowser } from "./supplier-browser.mjs";

const list = "/supplier/orders?store=sup-one", read = "supplier.order.read", see = "supplier.document.read";
const words = {
  title: { ar: "المستندات", en: "Documents" },
  pluralLabel: { ar: "مراجع المستندات", en: "Document references" },
  label: { ar: "مرجع المستند", en: "Document reference" },
  none: { ar: "لا يوجد مستند متاح لهذا الطلب.", en: "No document is available for this order." },
  denied: { ar: "ليست لديك صلاحية الاطلاع على مستندات الطلبات.", en: "You do not have the right to see order documents." },
  failed: { ar: "تعذّرت قراءة مستندات هذا الطلب الآن. افتح الطلب مرة أخرى بعد قليل.", en: "The documents of this order could not be read just now. Open the order again in a moment." },
};
const long = "doc-" + "synthetic-agreement-".repeat(5) + "end";

export default async function check({ origin, as, database }) {
  const world = await addSuppliers({ as, database });
  const { team, add } = orderDocuments((sql, values) => as(null, sql, values));
  const id = name => world.people[name].accountId;
  const place = async n => (await world.readQuote(await world.quote("accepted", n, [{ productId: "oak-chair", quantity: 6 }]))).orderId;
  const one = await place(0), several = await place(1), bare = await place(2), unready = await place(3);
  const give = name => as(null, "UPDATE souqak.memberships SET permissions = array_append(array_remove(permissions, $2), $2) WHERE user_id = $1", [id(name), see]);
  for (const name of ["supplier", "supplierTwo"]) await give(name);
  const members = [["supplier", [read, see]], ["supplierTwo", [read, see]], ["supplierReads", [read]]].map(([name, rights]) => [id(name), rights]);
  await team("sup-one", members);
  await team("sup-empty", members.slice(1, 2));
  await add("doc-one", "sup-one", one);
  await add("doc-several-b", "sup-one", several);
  await add("doc-several-a", "sup-one", several);
  await add(long, "sup-one", several);
  const states = ["pending", "failed", "revoked", "expired"];
  for (const state of states) await add("doc-hidden-" + state, "sup-one", unready, state);
  const references = ["doc-one", "doc-several-a", "doc-several-b", long];
  const never = ["doc-hidden", "application/pdf", "4321987", "supplier-document", "mediaType", "media_type", "storage_key"];

  const { open, rest, sound, shot, run } = await openBrowser({ origin, world });
  const box = page => page.locator("dialog[open] section[aria-labelledby=order-documents]");
  /** Everything the server sends, and any request that is not a read. */
  function watch({ page, errors }) {
    const sent = [];
    page.on("request", asked => { if (!["GET", "HEAD"].includes(asked.method())) errors.push(`This screen sent a change: ${asked.method()} ${asked.url()}`); });
    page.on("response", answer => { if (answer.url().includes("/supplier/orders")) sent.push(answer.text().catch(() => "")); });
    return async forbidden => {
      const all = [...await Promise.all(sent), await page.content()];
      assert.ok(all.some(text => text.includes("order-title") || text.includes("placedAt") || text.includes("لم نجد") || text.includes("could not find")), "the answers were read");
      for (const text of all) for (const word of forbidden) assert.ok(!text.includes(word), "not sent to the browser: " + word);
    };
  }
  async function compare(page, lang, wanted) {
    await box(page).waitFor();
    assert.equal(await box(page).locator("h3").innerText(), words.title[lang]);
    if (Array.isArray(wanted)) {
      assert.equal(await box(page).locator("dt").innerText(), words[wanted.length > 1 ? "pluralLabel" : "label"][lang]);
      assert.deepEqual(await box(page).locator("dd").allInnerTexts(), wanted);
      assert.deepEqual(await box(page).locator('dd > bdi[dir="ltr"]').allTextContents(), wanted);
    } else {
      assert.equal(await box(page).locator("p").innerText(), words[wanted][lang]);
      assert.equal(await box(page).locator("dd").count(), 0);
    }
    assert.equal(await box(page).locator("a, button, input, img, iframe, [href], [download]").count(), 0, "nothing to open or download");
    assert.equal(await page.locator("dialog[open] section[aria-labelledby=order-timeline] li").count(), 1, "the timeline is still there");
  }
  const every = (lang, width, person, wanted, forbidden) => async () => {
    const seen = await open(person, lang, width), { page, drawer, go, row } = seen, sent = watch(seen);
    await go(list);
    for (const [name, order] of Object.entries({ one, several, bare, unready })) {
      await rest(page);
      // By keyboard on the computer, by touch on the phone.
      if (width > 500) { await row(order).focus(); await page.keyboard.press("Enter"); } else await row(order).tap();
      await compare(page, lang, wanted[name]);
      await rest(page);
      await sound(page, width, "dialog[open]");
      await box(page).evaluate(part => part.scrollIntoView({ block: "center" }));
      await shot(page, `documents-${person}-${name}-${lang}-${width}`);
      await page.keyboard.press("Escape");
      await drawer.waitFor({ state: "detached" });
      await page.waitForURL(url => !url.searchParams.has("order"));
      assert.equal(await page.evaluate(() => document.activeElement.id), "open-" + order, "back on the same row");
    }
    await sent(forbidden);
    return seen;
  };
  const holds = { one: ["doc-one"], several: ["doc-several-a", "doc-several-b", long].sort(), bare: "none", unready: "none" };
  const lacks = { one: "denied", several: "denied", bare: "denied", unready: "denied" };
  const elsewhere = (person, path, text) => async () => {
    const seen = await open(person, "en", 1366), { page, go } = seen, sent = watch(seen);
    await go(path);
    await page.getByText(text, { exact: true }).waitFor();
    assert.equal(await page.locator("dialog, #order-documents").count(), 0);
    await sent([...references, ...never]);
    return seen;
  };
  const lost = "We could not find this order in your store.";

  await run({
    ...Object.fromEntries(["ar", "en"].flatMap(lang => [1366, 390].flatMap(width => [
      [`references ${lang} ${width}`, every(lang, width, "supplier", holds, never)],
      [`no document right ${lang} ${width}`, every(lang, width, "supplierReads", lacks, [...references, ...never])],
    ]))),
    "another store": elsewhere("supplierTwo", `/supplier/orders?store=sup-empty&order=${one}`, lost),
    "an unknown order": elsewhere("supplier", `${list}&order=so-2026-99999`, lost),
  }, {
    // Last and alone: these change what everybody else reads.
    "the documents cannot be read, the order can": async () => {
      for (const [lang, width] of [["ar", 390], ["en", 1366]]) {
        const seen = await open("supplier", lang, width), { page, go } = seen, sent = watch(seen);
        await as(null, "ALTER FUNCTION souqak.my_team_place(text) RENAME TO my_team_place_off");
        try {
          await go(`${list}&order=${one}`);
          await compare(page, lang, "failed");
          await rest(page);
          await sound(page, width, "dialog[open]");
          await box(page).evaluate(part => part.scrollIntoView({ block: "center" }));
          await shot(page, `documents-failed-${lang}-${width}`);
          await sent([...references, ...never]);
        } finally {
          await as(null, "ALTER FUNCTION souqak.my_team_place_off(text) RENAME TO my_team_place");
        }
        await go(`${list}&order=${one}`);
        await compare(page, lang, holds.one);
        assert.deepEqual(seen.errors, []);
        await seen.context.close();
      }
    },
    "a right withdrawn while the page is open": async () => {
      const seen = await open("supplier", "en", 1366), { page, go } = seen;
      await go(`${list}&order=${one}`);
      await compare(page, "en", holds.one);
      await as(null, "UPDATE souqak.memberships SET permissions = array_remove(permissions, $2) WHERE user_id = $1", [id("supplier"), see]);
      try {
        const sent = watch(seen);
        await go(`${list}&order=${one}`);
        await compare(page, "en", "denied");
        await sent([...references, ...never]);
      } finally { await give("supplier"); }
      return seen;
    },
  });
}
