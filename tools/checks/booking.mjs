// Asking for a time with a model, and the bookings of a store, in a real browser.
//   node tools/app-local.mjs 3150 tools/checks/booking.mjs          (after a build)
// SOUQAK_SHOTS and SOUQAK_STEPS as in services.mjs. The switches are set here, for this process only: booking stays closed
// everywhere else until Souqak staff can answer a request.
import assert from "node:assert/strict";
import { flip, kit, provider, sees } from "./services.mjs";

const page1 = store => `/vendor/services/model/book-model?store=${store}`, list = store => `/vendor/services/bookings?store=${store}`;

export default async function check(app) {
  const { as } = app, { shop, visit, looks, all, end } = await kit(app);
  const own = ["book-one", "book-two", "book-lost"];
  for (const name of own) await shop(name);
  await shop("book-look", ["vendor.booking.request"]);
  await provider(as, "book-model", "model", "Model");
  // The tenth and eleventh of next month, so that no case depends on the day it runs. 06:00 UTC is 9:00 in Riyadh.
  const now = new Date(Date.now() + 3 * 36e5), month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString().slice(0, 7);
  for (const [id, moment] of Object.entries({ "book-t1": "10T06:00", "book-t2": "10T09:00", "book-t3": "10T12:00", "book-t4": "11T06:00" }))
    await as(null, "INSERT INTO souqak.service_times VALUES ($1,$2,$3)", [id, "book-model", `${month}-${moment}:00Z`]);
  const rows = time => as(null, "SELECT session, notes, state FROM souqak.service_bookings WHERE time_id=$1", [time]);
  const send = page => page.getByRole("button", { name: "Send the request" }), day = (page, number) => page.locator("table button", { hasText: new RegExp(`^${number}$`) });
  async function choose(page, hour, session = "Product shoot") {
    if (!await day(page, 10).count()) await page.getByRole("button", { name: "Next month" }).click();
    await day(page, 10).click();
    await page.getByRole("button", { name: hour, exact: true }).click();
    if (session) await page.getByLabel(session).check();
  }

  flip(["SOUQAK_SERVICES"], true); flip(["SOUQAK_BOOKING"], false);
  await all([
    visit("off-model", "book-one", page1("book-one"), async page => { await sees(page, "Booking is not open yet"); assert.equal(await send(page).count(), 0); }),
    visit("off-list", "book-one", list("book-one"), page => sees(page, "This service is not open yet.")),
  ]);
  flip(["SOUQAK_BOOKING"], true);
  await all([
    visit("empty-list", "book-one", list("book-one"), page => sees(page, "Your store has not asked for any time yet.")),
    visit("look-only", "book-look", page1("book-look") + "&month=" + month, async page => { await sees(page, "does not have permission to ask for a time"); assert.equal(await send(page).count(), 0); }),
  ]);
  await all([
    visit("ask", "book-one", page1("book-one") + "&month=" + month, async page => {
      await send(page).click(); await sees(page, "Choose one of the coloured days, then a time.");
      await choose(page, "9:00 am", ""); await send(page).click(); await sees(page, "Choose the kind of session.");
      await page.getByLabel("Product shoot").check();
      await page.fill("#booking-notes", "Invented note");
      await send(page).dblclick(); await sees(page, "Your request is sent"); await sees(page, "It is not a confirmed booking yet.");
      assert.deepEqual(await rows("book-t1"), [{ session: "products", notes: "Invented note", state: "waiting" }]);
      await page.getByRole("link", { name: "The store's bookings" }).click();
      await sees(page, "Waiting for an answer"); await sees(page, "Invented note");
    }),
    visit("taken", "book-two", page1("book-two"), async page => {
      await choose(page, "12:00 pm"); await page.fill("#booking-notes", "Stays here");
      // Somebody else is faster while this window is open.
      await page.context().newPage().then(async other => { await other.goto(page.url()); await choose(other, "12:00 pm", "Ads"); await send(other).click(); await sees(other, "Your request is sent"); });
      await send(page).click(); await sees(page, "took this time");
      await day(page, 10).click();
      assert.equal(await page.getByRole("button", { name: "12:00 pm", exact: true }).count(), 0);
      assert.equal(await page.inputValue("#booking-notes"), "Stays here");
      assert.equal((await rows("book-t2")).length, 1);
    }),
    visit("lost-answer", "book-lost", page1("book-lost"), async page => {
      let lost = 0;
      await page.route("**/model/book-model/bookings", async route => { if (lost++) return route.continue(); await route.fetch(); await route.abort(); });
      await choose(page, "3:00 pm", "Fashion shoot"); await send(page).click(); await sees(page, "Your request is sent");
      assert.equal(lost, 2);
      assert.equal((await rows("book-t3")).length, 1);
    }),
  ]);
  await all([...looks("model", "book-one", page1("book-one") + "&month=" + month, "table button"), ...looks("bookings", "book-one", list("book-one"), "main time")]);
  await end();
}
