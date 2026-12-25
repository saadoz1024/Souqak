// The wallet of a vendor (V018, V020) and of a supplier (S012), taking money out of it (V019, S013) and the investor's plan (I004), in a real browser.
//   node tools/app-local.mjs 3150 tools/checks/wallet.mjs          (after a build)
// SOUQAK_SHOTS=<folder> keeps pictures. SOUQAK_STEPS=<pattern> runs only such cases. "^(wallet|closed)", "^journey" and "^plan" share
// nothing, so they can run side by side, each with an app of its own.
//
// NOT RUN YET in a browser. Without one, on the embedded database: `prepare` and `prepareInvestor` run, and the server then opens both wallets and the plan.
// "^plan" needs tests/fixtures/investor-people.mjs of T4.4.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { approveStore, nameOwners } from "../../tests/fixtures/team-people.mjs";
import { launch, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, wanted = new RegExp(process.env.SOUQAK_STEPS ?? "");
/** Who signs in, and their business. */
const shops = { vendor: "test-one", supplier: "invented-supplier" };
const words = {
  trial: ["أموال تجريبية", "Trial money"], take: ["سحب الرصيد", "Withdraw balance"], confirm: ["تأكيد سحب الرصيد", "Confirm withdrawal"], save: ["حفظ الحساب", "Save the account"], close: ["إغلاق", "Close"],
  need: ["اكتب كلمة المرور.", "Write your password."], wrong: ["كلمة المرور غير صحيحة.", "The password is not right."], lost: ["لن يُسحب مرتين", "never taken twice"], made: ["وصلنا طلب السحب", "Your withdrawal request is in"],
  still: ["ولم يتغير شيء", "and nothing changed"], again: ["بدء طلب جديد", "Start a new request"], alike: ["في قائمتك سحب بالمبلغ نفسه", "A withdrawal of the same amount is in your list"],
  newer: ["سحب أحدث لم يكن ظاهرًا هنا", "a newer withdrawal that was not shown here"],
  owner: ["وحده مالك المتجر يسحب الأموال", "Only the owner of the store takes money out"], open: ["السعر لم يُحدَّد بعد", "Price not set yet"], basic: ["اختر الأساسية", "Choose Basic"], mine: ["هذه باقتك", "This is your plan"],
  stop: ["إيقاف الباقة", "Stop the plan"], keep: ["إبقاء الباقة", "Keep the plan"], ends: ["أوقفت باقة", "You stopped the"],
};

export default async function check({ origin, people, as, addPerson, database }) {
  if (out) mkdirSync(out, { recursive: true });
  const browser = await launch(), sessions = new Map(), failures = [], cases = [];
  let passed = 0;

  async function prepare() {
    const query = async (sql, values) => ({ rows: await as(null, sql, values) });
    // The store of the test people has no owner on record, and then nobody takes money out of it. The supplier's business is a new one.
    await nameOwners(query, { [shops.vendor]: [people.vendor.accountId] });
    await approveStore({ db: { query } }, shops.supplier, (await addPerson("supplier")).accountId, "supplier");
    // An invented balance of 1,000 riyals each: a withdrawal that came back.
    for (const shop of Object.values(shops)) await as(null, `WITH made AS (INSERT INTO money.events (key,kind,merchant_id,withdrawal_id,gross_minor,occurred_at,actor)
        VALUES ('check-' || $1,'withdrawal_cancelled',$1,gen_random_uuid(),100000,now(),'check') RETURNING id)
      INSERT INTO money.entries SELECT id, l.account, l.amount FROM made, (VALUES ('store',100000),('bank',-100000)) l(account, amount)`, [shop]);
    // A colleague who may look at the money and never move it.
    await as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3) ON CONFLICT DO NOTHING", [people.twoStores.accountId, shops.vendor, ["vendor.money.read"]]);
  }
  async function prepareInvestor() {
    await (await import("../../tests/fixtures/investor-people.mjs")).addInvestors({ as, addPerson, database });
    // An approved investor holds this right. The one of the fixture does not.
    await as(null, "UPDATE souqak.memberships SET permissions = permissions || ARRAY['business.plan.manage'] WHERE user_id = $1", [people.investor.accountId]);
  }
  async function enter(name) {
    const context = await browser.newContext(), page = await context.newPage();
    await page.goto(origin + "/sign-in");
    await settle(page);
    await page.fill("#email", people[name].email);
    await page.fill("#password", people[name].password);
    await page.press("#password", "Enter");
    await page.waitForURL(url => url.pathname !== "/sign-in", { timeout: 60_000 });
    const cookies = await context.cookies();
    await context.close();
    return cookies;
  }
  const session = name => { if (!sessions.has(name)) sessions.set(name, enter(name)); return sessions.get(name); };
  async function open(name, lang, width, address) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([...(await session(name)).filter(one => one.name !== "souqak-lang"), { name: "souqak-lang", value: lang, url: origin }]);
    return { context, ...await visit(context, lang, address) };
  }
  /** One tab. Several of one browser belong to the same person, and each has a memory of its own. */
  async function visit(context, lang, address) {
    const page = await context.newPage(), errors = [], n = lang === "ar" ? 0 : 1;
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
    await page.goto(origin + address);
    await settle(page);
    return { page, errors, button: (key, inside = page.locator("main")) => inside.getByRole("button", { name: words[key][n], exact: true }), says: key => page.getByText(words[key][n]).first().waitFor() };
  }
  async function healthy(page, errors, width, name) {
    if (out) await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    // A box that is too narrow cuts its word without a sign: "All months" once read "All montl".
    if (width < 500) assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main select")].filter(e => e.checkVisibility()).flatMap(e => {
      const style = getComputedStyle(e), word = document.createElement("span"), room = e.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      word.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${style.font};letter-spacing:${style.letterSpacing}`;
      word.textContent = e.selectedOptions[0].textContent;
      document.body.append(word);
      const { width: needs } = word.getBoundingClientRect();
      word.remove();
      return needs > room + 0.5 ? [`"${word.textContent}" needs ${Math.ceil(needs)}, has ${Math.floor(room)}`] : [];
    })), [], "the chosen word of every filter can be read whole");
    if (width < 500) assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main button, main label, main select")].filter(e => e.checkVisibility() && e.getBoundingClientRect().height < 43.5)
      .map(e => e.outerHTML.slice(0, 120))), [], "every control is large enough for a finger");
    assert.deepEqual((await new AxeBuilder({ page }).include("main").analyze()).violations.map(v => v.id + ": " + v.nodes[0].html.slice(0, 140)), []);
    assert.deepEqual(errors, []);
  }
  const taken = async (shop, minor) => Number((await as(null, "SELECT count(*) AS n FROM money.withdrawals WHERE merchant_id = $1 AND amount_minor = $2", [shop, minor]))[0].n);
  const add = (id, work) => wanted.test(id) && cases.push([id, work]);

  for (const lang of ["ar", "en"]) {
    for (const width of [1440, 390]) {
      for (const [kind, shop] of Object.entries(shops)) add(`wallet-${kind}-${lang}-${width}`, async () => {
        const { context, page, errors, button, says } = await open(kind, lang, width, `/${kind}/wallet?store=${shop}`);
        await says("trial");
        assert.equal(await button("take").count(), 1);
        assert.equal(await page.locator("#list-title ~ * select").count(), 2, "the list has its two filters");
        await healthy(page, errors, width, `wallet-${kind}-${lang}-${width}`);
        await context.close();
      });
      add(`plan-${lang}-${width}`, async () => {
        const { context, page, errors, says } = await open("investor", lang, width, "/investor/plan?store=fund-one");
        await says("open");
        assert.doesNotMatch(await page.locator("main").innerText(), /free|مجان/i);
        await healthy(page, errors, width, `plan-${lang}-${width}`);
        await context.close();
      });
    }
    add(`closed-${lang}`, async () => {
      const { context, page, errors, button, says } = await open("twoStores", lang, 1440, "/vendor/wallet?store=" + shops.vendor);
      await says("owner");
      assert.equal(await button("take").count(), 0);
      await healthy(page, errors, 1440, `closed-${lang}`);
      await context.close();
    });

    for (const [kind, shop] of Object.entries(shops)) add(`journey-${kind}-${lang}`, async () => {
      const { context, page, button, says } = await open(kind, lang, 1440, `/${kind}/wallet?store=${shop}`), sheet = page.getByRole("dialog"), { password } = people[kind];
      const plain = lang === "ar" ? "200" : "210", doubtful = lang === "ar" ? "150" : "160";
      await button("take").click();
      if (await page.locator("#withdraw-label").count()) {
        // The first time the bank account comes before the amount.
        for (const [name, value] of [["label", "Invented account"], ["bankName", "Bank of Nowhere"], ["lastFour", "0000"], ["password", password]]) await page.fill("#withdraw-" + name, value);
        await button("save", sheet).click();
      }
      await page.fill("#withdraw-amount", plain);
      await button("confirm", sheet).click();
      await says("need");
      await page.fill("#withdraw-password", "not-the-password");
      await button("confirm", sheet).click();
      await says("wrong");
      assert.equal(await taken(shop, plain * 100), 0, "nothing is taken without the right password");
      await page.fill("#withdraw-password", password);
      await button("confirm", sheet).click();
      await says("made");
      assert.equal(await taken(shop, plain * 100), 1);
      await button("close", sheet).click();
      // The page reads itself again. A window opened before that would rightly say that its list is old.
      await page.getByRole("row", { name: new RegExp(`(^|\\D)${plain}(\\D|$)`) }).first().waitFor();

      // First the server's figures cannot be read. Then the request arrives twice, and its answers, the list and the fresh page after it are all lost.
      let silent = true, broken = false;
      const sent = [];
      await page.route(url => url.pathname.endsWith("/withdrawals") || url.searchParams.has("_rsc"), async route => {
        const request = route.request(), figures = request.url().includes("?amount=");
        if (!(figures ? silent : broken)) return route.continue();
        if (request.method() === "POST") { sent.push(request.postDataJSON().key); await route.fetch(); }
        await route.abort();
      });
      const ask = async () => { await page.fill("#withdraw-password", password); await button("confirm", sheet).click(); };
      await button("take").click();
      await page.fill("#withdraw-amount", doubtful);
      await ask();
      await says("still");
      assert.deepEqual([await taken(shop, doubtful * 100), sent.length], [0, 0], "without the server's figures nothing is sent");
      silent = false;
      broken = true;
      await ask();
      await says("lost");
      assert.deepEqual([sent.length, new Set(sent).size], [2, 1], "the same request once more, with the same key");
      assert.equal(await taken(shop, doubtful * 100), 1, "it did arrive");
      await button("close", sheet).click();
      await button("take").click();
      await says("lost");
      assert.deepEqual([await page.inputValue("#withdraw-amount"), await page.locator("#withdraw-amount").isEditable()], [doubtful, false], "the same amount stands there and cannot be changed");
      broken = false;
      await button("again", sheet).click();
      await says("alike");
      assert.deepEqual([await page.inputValue("#withdraw-amount"), await page.locator("#withdraw-amount").isEditable()], [doubtful, false], "a withdrawal in the list does not end the doubt so soon");
      await ask();
      await says("made");
      assert.equal(await taken(shop, doubtful * 100), 1, "a lost answer never takes the money twice");
      await context.close();
    });
  }
  // In each row the money is taken once, and the tab that took nothing says why and wants an amount again.
  for (const [n, lang] of ["ar", "en"].entries()) for (const [kind, shop] of Object.entries(shops)) add(`journey-tabs-${kind}-${lang}`, async () => {
    const address = `/${kind}/wallet?store=${shop}`, { context, page } = await open(kind, lang, 1440, address), { password } = people[kind], isPost = route => route.request().method() === "POST";
    const tab = async riyals => {
      const one = await visit(context, lang, address), sheet = one.page.getByRole("dialog");
      await one.button("take").click();
      await one.page.fill("#withdraw-amount", String(riyals));
      return { ...one, press: async () => { await one.page.fill("#withdraw-password", password); await one.button("confirm", sheet).click(); } };
    };
    const once = async (riyals, old, row) => {
      await old.says("newer");
      assert.deepEqual([await taken(shop, riyals * 100), await old.page.inputValue("#withdraw-amount")], [1, ""], row);
      if (out) await old.page.screenshot({ path: `${out}/tabs-${kind}-${lang}-${riyals}.png` });
    };
    const [same, after, doubt] = [31, 32, 33].map(riyals => riyals + 10 * n);
    await page.close();

    // Both requests wait for each other, so neither tab can learn from the balance that the other one was faster.
    let a = await tab(same), b = await tab(same), posts = 0, go;
    const both = new Promise(done => { go = done; });
    for (const { page: one } of [a, b]) await one.route("**/withdrawals", async route => { if (isPost(route)) { if (++posts === 2) go(); await both; } await route.continue(); });
    await Promise.all([a.press(), b.press()]);
    const slower = await Promise.any([a, b].map(async one => { await one.says("newer"); return one; }));
    await (slower === a ? b : a).says("made");
    await once(same, slower, "two tabs at the same moment");

    [a, b] = [await tab(after), await tab(after)];
    await a.press();
    await a.says("made");
    await b.press();
    await once(after, b, "one tab after the other");

    a = await tab(doubt);
    let held = null;
    await a.page.route("**/withdrawals", async route => { if (!isPost(route)) return route.continue(); held = route.request(); await route.abort(); });
    await a.press();
    await a.says("lost");
    b = await tab(doubt);
    await b.press();
    await b.says("made");
    assert.equal((await context.request.fetch(held)).status(), 409, "the first request arrives late");
    await a.page.unroute("**/withdrawals");
    await a.press();
    await once(doubt, a, "a new tab while the first one is in doubt");
    await context.close();
  });
  add("plan-journey", async () => {
    const { context, page, button, says } = await open("investor", "en", 1440, "/investor/plan?store=fund-one"), ask = page.getByRole("dialog");
    await button("basic").click();
    await button("mine").waitFor();
    await button("stop").click();
    await button("keep", ask).click();
    assert.equal(await button("mine").count(), 1, "stopping asks first");
    await button("stop").click();
    await button("stop", ask).click();
    await says("ends");
    await context.close();
  });
  assert.ok(cases.length, "no case has such a name");

  async function run([id, work]) {
    try { await work(); passed++; console.log("ok   " + id); } catch (error) { failures.push(id); console.log("FAIL " + id + "\n     " + error.message.split("\n").slice(0, 9).join("\n     ")); }
  }
  // The journeys change what the other cases read, so they come last and one at a time.
  const last = cases.filter(([id]) => id.includes("journey")), first = cases.filter(one => !last.includes(one));
  try {
    if (cases.some(([id]) => !id.startsWith("plan"))) await prepare();
    if (cases.some(([id]) => id.startsWith("plan"))) await prepareInvestor();
    await Promise.all([1, 2, 3].map(async () => { for (let one; (one = first.shift());) await run(one); }));
    for (const one of last) await run(one);
  } finally { await browser.close(); }
  console.log(`${passed} of ${passed + failures.length} passed`);
  assert.deepEqual(failures, []);
}
