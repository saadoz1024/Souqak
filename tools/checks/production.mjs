// F003, the steps of production and the supplier's own requests in a real browser: an invented factory and an invented supplier. After `next build`:
//   node tools/app-local.mjs 3169 tools/checks/production.mjs
// The settings stand in supplier-browser.mjs.
import assert from "node:assert/strict";
import { addFactories } from "../../tests/fixtures/factory-people.mjs";
import { readManufacturing } from "../../lib/server/manufacturing.ts";
import { openBrowser, widths } from "./supplier-browser.mjs";

export default async function check({ origin, as }) {
  const world = await addFactories({ as, database: await globalThis.souqakDatabase });
  const { open, rest, shot, sound, run } = await openBrowser({ origin, world });
  const cases = {}, main = at => at.page.getByRole("main"), form = at => at.page.locator("dialog[open]"), button = (where, name) => where.getByRole("button", { name, exact: true });
  const made = id => `/factory/requests/${id}?store=fab-one`, own = id => `/supplier/manufacturing/${id}?store=ask-one`, mine = "/supplier/manufacturing?store=ask-one";
  const field = (at, name) => at.page.locator(`dialog[open] [id="${name}"]`), day = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  /** What is written, as it leaves the page. */
  const writes = ({ page }) => { const sent = []; page.on("request", request => request.method() === "POST" && request.url().includes("/manufacturing/") && sent.push(request.postDataJSON())); return sent; };
  const actions = sent => sent.map(({ action }) => action);
  const quiet = at => { at.errors.length = 0; return at; }; // the browser writes every refusal into its console
  /** Read again from the server, not from the screen. */
  const read = async (side, id) => { const answer = await readManufacturing(side, world.member(side === "factory" ? "maker" : "buyer"), id); assert.ok(answer.ok); return answer.value; };
  const pill = (at, words) => main(at).locator("h1 + span").getByText(words, { exact: true }).waitFor();
  const press = async (at, where, name, times = 2) => { await button(where, name).click({ clickCount: times }); };
  /** A slow double click: the second press lands on the button that came in the place of the first one, half a second after the
   *  first by the browser's own time, however long this computer took. Two quick presses never get that far: the first is still on its way. */
  const slowly = async (at, first, next) => {
    const cdp = await at.context.newCDPSession(at.page), began = Date.now() / 1000;
    for (const [where, timestamp] of [[first, began], [next, began + .5]]) {
      await where.scrollIntoViewIfNeeded(); // waits until it is there
      const { x, y, width, height } = await where.boundingBox();
      for (const type of ["mousePressed", "mouseReleased"]) await cdp.send("Input.dispatchMouseEvent", { type, x: x + width / 2, y: y + height / 2, button: "left", clickCount: 1, timestamp });
    }
  };
  const opened = async at => { await form(at).waitFor(); await rest(at.page); }, closed = async at => { await form(at).waitFor({ state: "hidden" }); await rest(at.page); };

  // ---------- how the pages look ----------
  const seen = { planned: await world.request("planned"), handed: await world.request("handed"), ready: await world.request("ready"), accepted: await world.request("accepted"), finished: await world.request("finished"), draft: await world.request("draft") };
  const looks = { F003: ["maker", made(seen.planned.offer), ["تفاصيل الطلب", "Request details"]], own: ["buyer", mine, null], "own-one": ["buyer", own(seen.handed.id), null] };
  for (const [screen, [who, address, title]] of Object.entries(looks)) for (const lang of ["ar", "en"]) for (const width of widths) cases[`look-${screen}-${lang}-${width}`] = async () => {
    const at = await open(who, lang, width), t = (ar, en) => lang === "ar" ? ar : en;
    await at.go(address);
    assert.equal(await at.page.locator("html").getAttribute("dir"), t("rtl", "ltr"));
    if (title) assert.equal(await at.page.title(), t("سوقك | ", "Souqak | ") + t(...title));
    assert.equal(await main(at).getByText(/NaN|undefined|null/).count(), 0);
    if (screen === "F003") assert.equal(await main(at).getByText(t("قص", "Cutting"), { exact: true }).count(), 1);
    if (screen === "own") {
      const count = await main(at).locator("tbody tr").count();
      assert.ok(count >= 6);
      await main(at).getByText(t(`عرض 1 إلى ${count} من `, `Showing 1 to ${count} of `)).waitFor();
    }
    // The history says which step of the plan was started and finished.
    if (screen === "own-one") for (const words of [t("بدأت مرحلة (الدفعة 1): قص", "A step started (batch 1): Cutting"), t("انتهت مرحلة (الدفعة 1): تجميع", "A step finished (batch 1): Assembly")])
      assert.equal(await main(at).locator("li").getByText(words, { exact: true }).count(), 1, words);
    await rest(at.page);
    await shot(at.page, `${screen}-${lang}-${width}`, true);
    await sound(at.page, width, "main");
    return at;
  };
  const forms = { quote: ["maker", made(seen.ready.offer), ["إنشاء عرض سعر", "Create quote"]], reject: ["maker", made(seen.ready.offer), ["رفض الطلب", "Reject request"]], plan: ["maker", made(seen.accepted.offer), ["خطة إنتاج جديدة", "New production plan"]],
    handover: ["maker", made(seen.finished.offer), ["تسليم الدفعة", "Hand over the batch"]], receive: ["buyer", own(seen.handed.id), ["تم استلام البضاعة", "Goods received"]] };
  for (const [name, [who, address, words]] of Object.entries(forms)) for (const lang of ["ar", "en"]) for (const width of [1440, 390]) cases[`look-form-${name}-${lang}-${width}`] = async () => {
    const at = await open(who, lang, width), t = (ar, en) => lang === "ar" ? ar : en;
    await at.go(address);
    await button(main(at), t(...words)).click(); await opened(at);
    await shot(at.page, `form-${name}-${lang}-${width}`);
    await sound(at.page, width, "dialog[open]");
    await button(form(at), t("رجوع", "Go back")).click(); await closed(at);
    return at;
  };

  // ---------- the factory ----------
  cases["act-quote"] = async () => {
    const { offer } = await world.request("sent"), at = await open("maker", "en"), { page } = at, sent = writes(at);
    await at.go(made(offer));
    await slowly(at, button(main(at), "Start the review"), button(main(at), "Ready to price")); await rest(page);
    assert.deepEqual(actions(sent), ["review"], "the second press takes no other step");
    await press(at, main(at), "Ready to price"); await button(main(at), "Ready to price").waitFor({ state: "hidden" }); await rest(page);
    assert.deepEqual(actions(sent), ["review", "ready"], "and a quick one takes the same step once");
    await button(main(at), "Create quote").click(); await opened(at);
    assert.equal(await field(at, "quantity").inputValue(), "100", "what the trader asked for stands there");
    await button(form(at), "Send the quote").click(); await form(at).getByText("This field is required.").first().waitFor();
    assert.deepEqual([await form(at).getByText("This field is required.").count(), await page.evaluate(() => document.activeElement.id), sent.length], [2, "totalMinor", 2]);
    await field(at, "totalMinor").fill("١٬٢٥٠٫٥"); await field(at, "readyOn").fill(day(30)); await rest(page);
    await press(at, form(at), "Send the quote"); await closed(at); await pill(at, "Quote sent");
    const { status, quote } = await read("factory", offer);
    assert.deepEqual([actions(sent).slice(2), status, quote.quantity, quote.totalMinor, quote.readyOn], [["quote"], "quoted", 100, 125050, day(30)]);
    await button(main(at), "Change the quote").click(); await opened(at);
    assert.deepEqual([await field(at, "totalMinor").inputValue(), await field(at, "readyOn").inputValue()], ["1250.50", day(30)]);
    return at;
  };

  cases["act-reject"] = async () => {
    const { offer } = await world.request("review"), at = await open("maker", "en"), sent = writes(at);
    await at.go(made(offer));
    await button(main(at), "Reject request").click(); await opened(at);
    await button(form(at), "Reject request").click(); await form(at).getByText("This field is required.").waitFor(); await rest(at.page);
    await field(at, "reason").fill(" No line is free "); await press(at, form(at), "Reject request"); await closed(at); await pill(at, "Declined");
    assert.deepEqual([actions(sent), (await read("factory", offer)).reason, await main(at).getByRole("button").count()], [["reject"], "No line is free", 0]);
    return at;
  };

  cases["act-production"] = async () => {
    const { offer } = await world.request("accepted"), at = await open("maker", "en"), { page } = at, sent = writes(at);
    await at.go(made(offer));
    await button(main(at), "New production plan").click(); await opened(at);
    await field(at, "steps.0.name").fill("Cutting"); await field(at, "steps.0.endsOn").fill(day(3));
    await button(form(at), "Add a step").click(); await field(at, "steps.1.name").waitFor(); await rest(page);
    assert.equal(await field(at, "steps.1.startsOn").inputValue(), day(3), "a step starts where the one before it ends");
    await button(form(at), "Save the plan").click(); await form(at).getByText("This field is required.").first().waitFor(); await rest(page);
    assert.deepEqual([await form(at).getByText("This field is required.").count(), await page.evaluate(() => document.activeElement.id)], [2, "steps.1.name"]);
    await field(at, "steps.1.name").fill("Assembly"); await field(at, "steps.1.endsOn").fill(day(2));
    await button(form(at), "Save the plan").click(); await form(at).getByText("This date cannot be before the one it follows.").waitFor(); await rest(page);
    await field(at, "steps.1.endsOn").fill(day(5)); await press(at, form(at), "Save the plan"); await closed(at);
    for (const name of ["Cutting", "Assembly"]) {
      const step = main(at).getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });
      await press(at, step, "Start the step"); await button(step, "Finish the step").waitFor(); await rest(page);
      await press(at, step, "Finish the step"); await step.getByText("Finished", { exact: true }).waitFor(); await rest(page);
    }
    await button(main(at), "Hand over the batch").click(); await opened(at);
    assert.equal(await field(at, "quantity").inputValue(), "100");
    await field(at, "quantity").fill("101"); await button(form(at), "Hand over the batch").click(); await form(at).getByText("This is more than what is there.").waitFor(); await rest(page);
    await field(at, "quantity").fill("90"); await press(at, form(at), "Hand over the batch"); await closed(at);
    await main(at).getByText("Handed over, waiting for receipt").waitFor();
    const { batches: [batch] } = await read("factory", offer);
    assert.deepEqual([actions(sent), batch.status, batch.handed, batch.steps.map(({ name }) => name.en)], [["plan", "start", "finish", "start", "finish", "handover"], "handed_over", 90, ["Cutting", "Assembly"]]);
    return at;
  };

  cases["act-lost-answer"] = async () => {
    const { offer } = await world.request("ready"), at = await open("maker", "en"), { page } = at, sent = writes(at);
    await at.go(made(offer)); await button(main(at), "Create quote").click(); await opened(at);
    await field(at, "totalMinor").fill("900"); await field(at, "readyOn").fill(day(20));
    await page.route("**/api/factory/manufacturing/**", async route => { await route.fetch(); await route.abort(); }, { times: 1 });
    await button(form(at), "Send the quote").click(); await button(form(at), "Try again").waitFor(); await rest(page);
    assert.ok(await field(at, "totalMinor").isDisabled(), "nothing may change until it is known what was saved");
    await press(at, form(at), "Try again"); await closed(at); await pill(at, "Quote sent");
    assert.deepEqual([sent.length, sent[0].key, (await read("factory", offer)).timeline.filter(({ action }) => action === "quote").length], [2, sent[1].key, 1]);
    return quiet(at);
  };

  cases["act-stale"] = async () => {
    const { offer } = await world.request("sent"), at = await open("maker", "en");
    await at.go(made(offer)); await button(main(at), "Reject request").click(); await opened(at);
    await world.step("maker", "factory", offer, "review");
    await field(at, "reason").fill("Too late"); await button(form(at), "Reject request").click();
    const now = form(at).getByRole("link", { name: "Show the request as it is now" });
    await now.waitFor();
    assert.deepEqual([await field(at, "reason").inputValue(), (await read("factory", offer)).status], ["Too late", "review"], "nothing is lost and nothing was done");
    await rest(at.page); await now.click(); await pill(at, "In review");
    return quiet(at);
  };

  // Two factories are asked and the other one makes it. Nothing here tells that another one was asked.
  cases["state-closed"] = async () => {
    const { id } = await world.request("sent", { factories: [world.ids["fab-one"], world.ids["fab-two"]] }), { offers } = await read("supplier", id);
    const [first, second] = ["fab-one", "fab-two"].map(store => offers.find(({ factory }) => factory.id === world.ids[store]).id);
    await world.step("makerTwo", "factory", second, "quote", { quantity: 100, totalMinor: 5000, currency: "SAR", readyOn: day(9) });
    await world.step("buyer", "supplier", id, "accept", { offer: second });
    const at = await open("maker", "en");
    await at.go(made(first)); await pill(at, "Closed by the trader");
    assert.deepEqual([await main(at).getByRole("button").count(), await main(at).getByText(/Invented factory two|other factor|another factory/i).count()], [0, 0]);
    return at;
  };
  cases["state-reads-only"] = async () => {
    const at = await open("makerReads", "en");
    await at.go(made(seen.finished.offer)); await pill(at, "In production");
    assert.equal(await main(at).getByRole("button").count(), 0);
    return at;
  };
  cases["state-missing"] = async () => {
    const at = await open("makerTwo", "en");
    for (const id of [seen.planned.offer, "00000000-0000-4000-8000-000000000001"]) { await at.go(`/factory/requests/${id}?store=fab-two`); await main(at).getByText("This request is not in your factory.").waitFor(); }
    return at;
  };

  // ---------- the supplier ----------
  cases["act-own-list"] = async () => {
    const { number } = await world.request("draft"), at = await open("buyer", "en"), { page } = at, box = main(at).getByRole("searchbox"), rows = main(at).locator("tbody tr");
    await at.go(mine); await box.fill("#" + number); await box.press("Enter");
    await page.waitForURL(url => url.searchParams.get("search") === "#" + number); await at.ready(); await rest(page);
    assert.equal(await rows.count(), 1);
    await main(at).locator("form select").first().selectOption("sent"); await main(at).getByText("No request matches.").waitFor(); await rest(page);
    await button(main(at), "Show all requests").click(); await rows.nth(1).waitFor(); await rest(page);
    assert.equal(new URL(page.url()).search, "?store=ask-one");
    await box.fill("#" + number); await box.press("Enter"); await page.waitForURL(url => url.searchParams.has("search")); await at.ready(); await rest(page);
    await main(at).getByRole("link", { name: "Go on with draft " + number, exact: true }).click();
    await page.waitForURL(url => url.pathname.startsWith("/supplier/manufacturing/"));
    return at;
  };
  cases["act-own-accept"] = async () => {
    const { id, offer } = await world.request("quoted"), at = await open("buyer", "en"), sent = writes(at);
    await at.go(own(id)); await button(main(at), "Accept the quote").click(); await opened(at);
    await form(at).getByText("12,500").waitFor();
    await press(at, form(at), "Accept the quote"); await closed(at); await pill(at, "In progress");
    assert.deepEqual([sent.map(({ action, offer }) => [action, offer]), (await read("supplier", id)).status, await button(main(at), "Accept the quote").count()], [[["accept", offer]], "accepted", 0]);
    return at;
  };
  cases["act-own-receive"] = async () => {
    const { id } = await world.request("handed"), at = await open("buyer", "en"), sent = writes(at);
    await at.go(own(id)); await button(main(at), "Goods received").click(); await opened(at);
    assert.deepEqual([await field(at, "accepted").inputValue(), await field(at, "damaged").inputValue()], ["100", "0"]);
    await field(at, "accepted").fill("101"); await button(form(at), "Confirm receipt").click(); await rest(at.page);
    assert.equal(sent.length, 0, "more than was handed over is not sent");
    await field(at, "accepted").fill("90"); await field(at, "damaged").fill("٤"); await press(at, form(at), "Confirm receipt"); await closed(at);
    await button(main(at), "End the request").click(); await opened(at); await press(at, form(at), "End the request"); await closed(at); await pill(at, "Completed");
    const { batches: [batch] } = (await read("supplier", id)).offers[0];
    assert.deepEqual([actions(sent), batch.accepted, batch.damaged, batch.missing], [["receive", "end"], 90, 4, 6]);
    return at;
  };
  for (const [state, name, words] of [["sent", "Withdraw the request", "Cancelled"], ["draft", "Delete the draft", null]]) cases["act-own-" + name.split(" ")[0].toLowerCase()] = async () => {
    const { id } = await world.request(state), at = await open("buyer", "en"), sent = writes(at);
    await at.go(own(id)); await button(main(at), name).click(); await opened(at);
    await button(form(at), "Go back").click(); await closed(at); assert.equal(sent.length, 0);
    await button(main(at), name).click(); await opened(at); await press(at, form(at), name);
    if (words) await pill(at, words); else await at.page.waitForURL(url => url.pathname === "/supplier/manufacturing");
    assert.equal(sent.length, 1);
    return at;
  };
  cases["state-own-empty"] = async () => {
    const at = await open("buyerEmpty", "en", 390);
    await at.go("/supplier/manufacturing?store=ask-empty"); await main(at).getByText("No requests yet.").waitFor(); await sound(at.page, 390, "main");
    return at;
  };
  cases["state-own-reads-only"] = async () => {
    const at = await open("buyerDrafts", "en");
    await at.go(own(seen.handed.id)); assert.equal(await main(at).getByRole("button").count(), 0);
    return at;
  };
  cases["state-own-denied"] = async () => {
    const at = await open("buyerReads", "en");
    for (const address of [mine, own(seen.handed.id)]) { await at.go(address); await at.page.getByText("You do not have the right to open this page.").first().waitFor(); }
    return at;
  };
  cases["state-own-missing"] = async () => {
    const at = await open("buyerEmpty", "en");
    await at.go(`/supplier/manufacturing/${seen.handed.id}?store=ask-empty`); await main(at).getByRole("link", { name: "See all requests" }).waitFor();
    assert.equal(await main(at).getByText("#" + seen.handed.number).count(), 0);
    return at;
  };

  return run(cases);
}
