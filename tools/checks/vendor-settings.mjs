// VEN-002. The way from the store settings to the other settings and back, and what the server answers at every address of
// the vendor's settings: the two sections that are stored, and those that are not built. After a build: node tools/app-local.mjs <free port> tools/checks/vendor-settings.mjs
// SOUQAK_TEST_PG_BIN=<folder> uses native PostgreSQL.
import assert from "node:assert/strict";
import { openBrowser } from "./supplier-browser.mjs";

const home = ["vendor.order.read", "vendor.catalog.read"], store = "set-one", other = "set-two";
const at = (tab, id = store, more = "") => `/vendor/home?tab=${tab}&store=${id}${more}`;
const preferences = (id = store) => at("notifications", id, "&view=settings");
const refused = "You can’t view this dashboard.", noStock = "You can’t see this store’s stock.";

export default async function check({ origin, as, addPerson }) {
  const admin = (sql, values) => as(null, sql, values), people = {};
  async function shop(id, cast) {
    const members = [];
    await admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1,true,'vendor',$2)", [id, "متجر " + id]);
    for (const [who, { rights = home, entitled = true }] of Object.entries(cast)) {
      const { accountId } = people[who] = await addPerson(who);
      await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [accountId, id, rights]);
      if (entitled) await admin("INSERT INTO inventory.entitlements VALUES ($1,$2,'v1','inventory.read')", [accountId, id]);
      members.push([accountId, { membershipVersion: "v1" }]);
    }
    await admin("INSERT INTO team_private.state (merchant_id, payload) VALUES ($1,$2)", [id, JSON.stringify({ members, pending: [], events: [] })]);
  }
  await shop(store, { reader: {}, writer: { rights: [...home, "vendor.stock.write"] }, unentitled: { entitled: false }, ordersOnly: { rights: [home[0]] } });
  await shop(other, { stranger: {} });

  const { open, sound, shot, run, settle } = await openBrowser({ origin, world: { people } });
  const get = async (seen, path) => {
    const answer = await seen.context.request.get(origin + path, { maxRedirects: 0 });
    return { status: answer.status(), to: answer.headers().location ?? "", text: await answer.text() };
  };
  // What only an opened section sends. The navigation names every section, also on a page that was refused or failed.
  // The names of data stand between escaped quotes in the page's inline script.
  const marks = { "Store settings": ["mayEdit", 'revision\\"', "settings-preferences"], "Notification preferences": ["quietFrom"], Overview: ["Store totals"] };
  const opened = ({ status, text }, title, path) => {
    assert.equal(status, 200, path);
    assert.ok(text.includes(`<h1>${title}</h1>`), `${path} is not ${title}`);
    for (const mark of marks[title]) assert.ok(text.includes(mark), `${path} opened without ${mark}`);
  };
  // Nothing of either form. "low-units" is the number's field: today the browser draws it, so only this side can look for it.
  const formless = (text, path) => { for (const mark of [...marks["Store settings"], ...marks["Notification preferences"], '"revision"', "low-units"]) assert.ok(!text.includes(mark), `${path} holds ${mark}`); };

  const unbuilt = { ar: ["بيانات المتجر", "الباقات والدفع", "الملف الاستثماري", "الشحن", "الأمان", "المظهر"], en: ["Store details", "Plans and payment", "Investment profile", "Shipping", "Security", "Appearance"] };
  const journey = (who, lang, width) => async () => {
    const seen = await open(who, lang, width), { page } = seen, t = (ar, en) => lang === "ar" ? ar : en, name = `${who}-${lang}-${width}`;
    await page.goto(origin + at("settings"));
    const panel = page.getByRole("region", { name: t("إعدادات أخرى", "Other settings"), exact: true });
    await panel.waitFor();
    await settle(page);
    assert.equal(await page.locator("main h1").innerText(), t("إعدادات المتجر", "Store settings"));

    // Only who may change the number gets something to change it with. Nothing else on the page suggests it.
    assert.equal(await page.locator("main :is(form, input, button, select, textarea, [role=switch], [contenteditable])").count() > 0, who === "writer");
    if (who === "reader") await page.getByText(t("يمكنك رؤية هذا الإعداد دون تغييره.", "You can see this setting but not change it.")).waitFor();

    // The sections that are not built: a named list, and nothing in it takes a press or the keyboard.
    const names = panel.getByRole("list", { name: t("غير متاحة في لوحة التحكم حاليًا:", "Not available in your dashboard at the moment:"), exact: true });
    assert.deepEqual((await names.getByRole("listitem").allInnerTexts()).map(text => text.trim()), unbuilt[lang]);
    assert.equal(await names.locator("a, button, input, [tabindex], [onclick], [role=button], [role=link]").count(), 0);
    assert.deepEqual(await names.locator("li").evaluateAll(all => [...new Set(all.map(one => { const { cursor, textDecorationLine, backgroundColor, borderTopWidth } = getComputedStyle(one); return [cursor, textDecorationLine, backgroundColor, borderTopWidth].join(); }))]),
      ["auto,none,rgba(0, 0, 0, 0),0px"], "a name does not look like a button or a link");
    assert.equal(await panel.locator("a, button").count(), 1);
    await sound(page, width, "main");
    await shot(page, "settings-" + name, true);

    const link = panel.getByRole("link", { name: t("تفضيلات الإشعارات", "Notification preferences") });
    // The place of the keyboard outlives the check of the session.
    await link.focus();
    const old = await link.elementHandle();
    await page.evaluate(() => dispatchEvent(new Event("focus")));
    await page.waitForFunction(old => !old.isConnected && document.activeElement?.id === "settings-preferences", old);
    await shot(page, "focus-" + name, true);

    await page.keyboard.press("Enter");
    await page.waitForURL(origin + preferences());
    await page.getByRole("heading", { level: 1, name: t("تفضيلات الإشعارات", "Notification preferences"), exact: true }).waitFor();
    await page.locator("main form, main input").first().waitFor();
    await page.goBack();
    await page.waitForURL(origin + at("settings"));
    await panel.waitFor();
    await settle(page);

    // By the keyboard the link of the panel is the last stop in the page. Last of all, because Tab then leaves the page, and coming back checks the session.
    await link.focus();
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => !!document.activeElement?.closest("main")), false, "Tab reaches none of the names");
    return seen;
  };

  await run({
    ...Object.fromEntries(["writer", "reader"].flatMap(who => ["ar", "en"].flatMap(lang => [1366, 390].map(width => [`journey ${who} ${lang} ${width}`, journey(who, lang, width)])))),
    "signed out: both sections ask for sign-in": async () => {
      const seen = await open(null, "en", 1366);
      for (const path of [at("settings"), preferences()]) {
        const { status, to, text } = await get(seen, path);
        assert.ok(to.includes("/sign-in") || text.includes("/sign-in"), `${path} ${status}`);
        formless(text, path);
      }
      return seen;
    },
    "each section opens with the rights it asks for today": async () => {
      const seen = await open("reader", "en", 1366);
      for (const [path, title] of [[at("settings"), "Store settings"], [preferences(), "Notification preferences"]]) {
        opened(await get(seen, path), title, path);
      }
      return seen;
    },
    "without the right to stock the store settings are refused, and the preferences open": async () => {
      const seen = await open("unentitled", "en", 1366), { text } = await get(seen, at("settings"));
      assert.ok(text.includes(noStock));
      formless(text, "settings");
      opened(await get(seen, preferences()), "Notification preferences", preferences());
      return seen;
    },
    ...Object.fromEntries(["ordersOnly", "stranger"].map(who => [`${who}: both sections are refused`, async () => {
      const seen = await open(who, "en", 1366);
      for (const path of [at("settings"), preferences()]) {
        const { text } = await get(seen, path);
        assert.ok(text.includes(refused), path);
        formless(text, path);
      }
      return seen;
    }])),
    "sections that are not built: no page and no answer to a change": async () => {
      const seen = await open("reader", "en", 1366), account = { origin, "x-souqak-account": people.reader.accountId };
      for (const path of ["/vendor/appearance", "/vendor/appearance?store=living", "/vendor/onboarding"]) assert.equal((await get(seen, path)).status, 404, path);
      // The services for the store's page and for shipping exist without a screen. They have rights of their own, which nobody here holds.
      for (const [path, data, wanted] of [
        [`/api/vendor/store/${store}`, { action: "publish", revision: "1" }, 403],
        [`/api/vendor/store/${store}/shipping`, { revision: "0", shipping: {} }, 403],
        ["/api/vendor/appearance/living", { action: "publish", revision: 1 }, 403],
      ]) for (const method of ["GET", "POST"]) {
        const answer = await seen.context.request.fetch(origin + path, { method, headers: account, ...(method === "POST" && { data }) });
        assert.equal(answer.status(), wanted, `${method} ${path} ${await answer.text()}`);
      }
      return seen;
    },
    "a section that is no tab shows the overview and no form": async () => {
      const seen = await open("reader", "en", 1366);
      for (const tab of ["appearance", "security", "shipping", "payment", "investment"]) {
        const answer = await get(seen, at(tab));
        opened(answer, "Overview", tab);
        formless(answer.text, tab);
      }
      return seen;
    },
  });
}
