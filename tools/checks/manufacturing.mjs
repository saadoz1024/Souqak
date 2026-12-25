// S016 to S018 in a real browser: an invented supplier asks invented factories. After `next build`:
//   node tools/app-local.mjs 3167 tools/checks/manufacturing.mjs
// With SOUQAK_TEST_UPLOADS=1 the simulated storage takes files too. The other settings stand in supplier-browser.mjs.
import assert from "node:assert/strict";
import { png } from "../../tests/file-samples.ts";
import { addFactories } from "../../tests/fixtures/factory-people.mjs";
import { listManufacturing, readManufacturing } from "../../lib/server/manufacturing.ts";
import { openBrowser, widths } from "./supplier-browser.mjs";

const form = "/supplier/manufacturing/new?store=ask-one";
const picture = { name: "invented-chair.png", mimeType: "image/png", buffer: png(1, 1) };

export default async function check({ origin, as, uploads }) {
  const world = await addFactories({ as, database: await globalThis.souqakDatabase });
  const { open, rest, sound, shot, run } = await openBrowser({ origin, world });
  const cases = {}, one = form + "&factory=" + world.ids["fab-one"];
  /** What is written, as it leaves the page. */
  const writes = page => { const sent = []; page.on("request", request => request.method() === "POST" && request.url().includes("/api/supplier/manufacturing/") && sent.push(request.postDataJSON())); return sent; };
  const button = (at, name) => at.getByRole("button", { name, exact: true });
  const quiet = at => { at.errors.length = 0; return at; }; // the browser writes every refusal into its console
  const step = (page, name) => page.locator("main h2[tabindex]").getByText(name, { exact: true }).last().waitFor();
  /** Read again from the server, not from the screen. */
  const read = async id => { const answer = await readManufacturing("supplier", world.member("buyer"), id); assert.ok(answer.ok); return answer.value; };
  const idOf = page => new URL(page.url()).searchParams.get("request");
  const fill = async (page, words) => { for (const [field, text] of Object.entries(words)) await page.fill("#" + field, text); };
  const chairs = { category: "Furniture", productType: "Oak chairs", quantity: "1,500" };

  for (const lang of ["ar", "en"]) for (const width of widths) cases[`look-${lang}-${width}`] = async () => {
    const at = await open("buyer", lang, width), { page } = at, t = (ar, en) => lang === "ar" ? ar : en, next = button(page, t("التالي", "Next"));
    const look = async name => {
      await rest(page);
      assert.equal(await page.getByRole("main").getByText(/NaN|undefined|null/).count(), 0);
      await shot(page, `${name}-${lang}-${width}`, true);
      await sound(page, width, "main");
    };
    await at.go(one);
    assert.deepEqual([await page.locator("html").getAttribute("dir"), await page.title()], [t("rtl", "ltr"), t("سوقك | طلب تصنيع جديد", "Souqak | New manufacturing request")]);
    await next.click(); await page.locator("#category[aria-invalid]").waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), "category", "the first wrong field has the keyboard");
    await look("S016-errors");
    await fill(page, { category: t("أثاث", "Furniture"), productType: t("كراسي بلوط", "Oak chairs"), quantity: t("١٥٠٠", "1,500"), color: t("بني فاتح", "Light brown") });
    await look("S016");
    await next.click(); await step(page, t("الملفات والتصاميم", "Files and designs"));
    await page.fill("#notes", t("ملاحظة مخترعة", "An invented note"));
    await look("S017");
    await rest(page); await next.click(); await step(page, t("الشحن والتفاصيل", "Shipping and details"));
    // The form ignores a click right after a step, so that a double click hits nothing new.
    await rest(page);
    await page.locator('input[name="packaging"][value="custom"]').check({ force: true });
    await look("S018");
    return at;
  };

  // Every press is a double press.
  cases["act-send"] = async () => {
    const at = await open("buyer", "en"), { page } = at, sent = writes(page), main = page.getByRole("main");
    await at.go(form);
    await button(page, "Next").dblclick(); await page.getByText("Choose at least one factory.").waitFor(); await rest(page);
    await page.locator("#find-factory").fill("invented"); await page.keyboard.press("Enter");
    await button(main, "Choose: Invented factory two").waitFor();
    await button(main, "Choose: Invented factory one").dblclick(); await rest(page);
    const chosen = main.getByRole("list", { name: "Chosen factories" }).getByRole("listitem");
    assert.equal(await chosen.count(), 1, "the second press chooses no other factory");
    await button(main, "Choose: Invented factory two").click(); await rest(page);
    assert.equal(await chosen.count(), 2);
    await button(main, "Remove: Invented factory one").dblclick(); await rest(page);
    assert.equal(await chosen.count(), 1, "and removes no other one"); assert.ok((await chosen.innerText()).includes("Invented factory two"));
    await fill(page, chairs);
    await button(page, "Next").dblclick(); await step(page, "Files and designs"); await rest(page);
    await page.getByText("Files and designs").first().waitFor();
    assert.equal(await page.locator("#requirements").count(), 0, "a double click goes one step");
    await button(page, "Next").click(); await step(page, "Shipping and details"); await rest(page);
    await button(page, "Send the request").click(); await page.getByText("Choose the packaging.").waitFor(); await rest(page);
    assert.deepEqual(sent, [], "nothing leaves the page before it is complete");
    await page.locator('input[name="packaging"][value="custom"]').check({ force: true });
    await button(page, "Send the request").dblclick();
    await page.waitForURL(/\/supplier\/manufacturing\/[0-9a-f-]{36}\?store=ask-one/);
    assert.deepEqual(sent.map(({ action }) => action), [undefined, "send"]);
    assert.notEqual(sent[0].key, sent[1].key);
    const saved = await read(new URL(page.url()).pathname.split("/").pop());
    assert.deepEqual([saved.status, saved.specification.quantity, saved.specification.category, saved.specification.speed, saved.offers.map(({ factory }) => factory.id)],
      ["sent", 1500, { en: "Furniture" }, "normal", [world.ids["fab-two"]]]);
    const list = await listManufacturing("factory", world.member("makerTwo"), new URLSearchParams());
    assert.ok(list.ok && list.value.items.some(({ number }) => number === saved.number), "the factory has it");
    return at;
  };

  cases["act-draft"] = async () => {
    const at = await open("buyer", "ar", 390), { page } = at, sent = writes(page), save = button(page, "حفظ كمسودة");
    await at.go(one);
    await fill(page, { category: "أثاث", quantity: "كثير" });
    await save.click(); await page.getByText("اكتب رقمًا من 1 إلى 10,000,000.").waitFor(); await rest(page);
    assert.deepEqual([sent.length, await page.inputValue("#quantity")], [0, "كثير"], "nothing is dropped in silence");
    await page.fill("#quantity", "٥٠٠");
    await save.dblclick(); await page.getByText("حُفظت المسودة.").waitFor(); await rest(page);
    assert.equal(sent.length, 1);
    await page.fill("#color", "أبيض"); await save.click(); await page.waitForFunction(() => !document.querySelector("main fieldset:disabled")); await rest(page);
    const saved = await read(idOf(page));
    assert.deepEqual([saved.status, saved.specification.quantity, saved.specification.color, saved.factories.map(({ id }) => id)], ["draft", 500, { ar: "أبيض" }, [world.ids["fab-one"]]]);
    await page.reload(); await at.ready();
    assert.deepEqual([await page.inputValue("#category"), await page.inputValue("#quantity"), await page.inputValue("#color")], ["أثاث", "500", "أبيض"], "it goes on after loading again");
    return at;
  };

  // The answer is lost on its way back: the same request goes out again, and nothing is saved twice.
  cases["act-lost-answer"] = async () => {
    const at = await open("buyer", "en"), { page } = at, sent = writes(page);
    await at.go(one); await fill(page, { ...chairs, productType: "Lost answer chairs" });
    await page.route("**/api/supplier/manufacturing/**", async route => { await route.fetch(); await route.abort(); }, { times: 1 });
    await button(page, "Save as draft").click(); await page.getByText("The connection was lost").waitFor(); await rest(page);
    assert.ok(await page.locator("#category").isDisabled(), "nothing may change until it is known what was saved");
    await button(page, "Try again").dblclick(); await page.getByText("The draft is saved.").waitFor(); await rest(page);
    assert.deepEqual([sent.length, sent[0].key], [2, sent[1].key]);
    const list = await listManufacturing("supplier", world.member("buyer"), new URLSearchParams({ q: "Lost answer" }));
    assert.equal(list.value.items.length, 1);
    return quiet(at);
  };

  cases["act-stale"] = async () => {
    const { id } = await world.request("draft"), at = await open("buyer", "en"), { page } = at;
    await at.go(form + "&request=" + id);
    await world.step("buyer", "supplier", id, "edit", { quantity: 7 });
    await page.fill("#quantity", "8"); await button(page, "Save as draft").click();
    await page.getByText("The request was changed somewhere else before you saved. Nothing was saved.").waitFor();
    assert.deepEqual([await page.inputValue("#quantity"), (await read(id)).specification.quantity], ["8", 7]);
    await page.evaluate(() => { onbeforeunload = null; }); page.once("dialog", dialog => dialog.accept());
    await page.getByRole("link", { name: "Open the request as it is now" }).click(); await page.waitForFunction(() => document.querySelector("#quantity")?.value === "7");
    return quiet(at);
  };

  if (uploads) cases["act-files"] = async () => {
    const at = await open("buyer", "en"), { page } = at;
    await at.go(one); await fill(page, chairs);
    // The field opens once the page knows what may be uploaded. Playwright would put a file into a closed one, where it is lost.
    await page.locator('main input[type="file"]:enabled').setInputFiles(picture);
    await page.locator('input[name="picture"]').waitFor({ state: "attached" }); await rest(page);
    await button(page, "Next").click(); await step(page, "Files and designs"); await rest(page);
    await page.getByRole("list", { name: "Attached files" }).getByText(picture.name).waitFor();
    await button(page, "Save as draft").click(); await page.getByText("The draft is saved.").waitFor();
    assert.ok((await read(idOf(page))).specification.picture);
    return at;
  };
  else cases["state-no-files"] = async () => {
    const at = await open("buyer", "en"), { page } = at;
    await at.go(one); await page.getByText("Files cannot be uploaded at the moment.").waitFor();
    assert.ok(await page.locator('main input[type="file"]').isDisabled());
    return at;
  };
  cases["state-may-not-send"] = async () => {
    const { id } = await world.request("draft"), at = await open("buyerDrafts", "en"), { page } = at;
    await at.go(form + "&request=" + id); await button(page, "Next").click(); await step(page, "Files and designs"); await rest(page);
    await button(page, "Next").click(); await page.getByText("You do not have the right to send requests.").waitFor();
    assert.equal(await button(page, "Send the request").count(), 0);
    return at;
  };
  cases["state-sent-already"] = async () => {
    const { id } = await world.request("sent"), at = await open("buyer", "en");
    await at.page.goto(origin + form + "&request=" + id); await at.page.waitForURL(new RegExp(`/supplier/manufacturing/${id}\\?`));
    return at;
  };
  // Another store's request looks as one that does not exist.
  cases["state-missing"] = async () => {
    const { id } = await world.request("draft", {}, "ask-empty"), at = await open("buyer", "en");
    await at.go(form + "&request=" + id); await at.page.getByText("This request is not in your store.").waitFor();
    return at;
  };
  cases["state-factory-gone"] = async () => {
    const at = await open("buyer", "en");
    await at.go(form + "&factory=no-such-factory"); await at.page.getByText("One of the factories is not in the list any more.").waitFor();
    return at;
  };
  cases["state-denied"] = async () => {
    const at = await open("buyerReads", "en");
    await at.go(form); await at.page.getByText("You do not have the right to open this page.").first().waitFor();
    assert.equal(await at.page.locator("#category").count(), 0);
    return at;
  };

  return run(cases);
}
