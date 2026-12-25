// What the Chrome checks of the website editor share: a store with a saved page, an open editor, and typing into it.
import assert from "node:assert/strict";

export function editorTools({ browser, origin, people, as, problems }) {
  const heading = (value, id = "one") => ({ type: "Heading", props: { id, value, level: "h2" } });
  const stored = async store => (await as(null, "SELECT revision::text, data FROM appearance_private.site_drafts WHERE merchant_id=$1", [store]))[0];
  const text = async store => { const value = (await stored(store)).data.content[0].props.value; return value.ar ?? value; };
  const signIn = async (context, { email, password }) => assert.ok((await context.request.post(origin + "/api/account/sign-in", { headers: { origin }, data: { email, password } })).ok());
  const put = async (context, { accountId }, store, value) => assert.ok((await context.request.post(`${origin}/api/vendor/site/${store}/home`, { headers: { origin, "x-souqak-account": accountId },
    data: { action: "save", revision: (await stored(store))?.revision ?? "0", data: { root: { props: {} }, content: [heading(value)] } } })).ok());
  // One session for all parts: the app refuses a person who signs in many times in a row.
  let session;
  const vendorCookies = () => session ??= (async () => { const one = await browser.newContext(); await signIn(one, people.vendor); const cookies = await one.cookies(); await one.close(); return cookies; })();
  const start = async (store, { more = [], lang, init } = {}) => {
    await as(null, "INSERT INTO souqak.stores VALUES ($1,true)", [store]);
    for (const one of [people.vendor, ...more]) await as(null, "INSERT INTO souqak.memberships SELECT $1, $2, true, permissions FROM souqak.memberships WHERE merchant_id='test-one' AND user_id=$3", [one.accountId, store, people.vendor.accountId]);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    context.setDefaultTimeout(20_000);
    if (init) await context.addInitScript(init);
    if (lang) await context.addCookies([{ name: "souqak-lang", value: lang, url: origin }]);
    context.on("weberror", error => problems.push(String(error.error()).slice(0, 300)));
    await context.addCookies(await vendorCookies());
    await put(context, people.vendor, store, "محفوظ");
    return context;
  };
  const open = async (context, store, page) => {
    page ??= await context.newPage();
    page.on("dialog", one => one.accept());
    await page.goto(`${origin}/vendor/site/edit?store=${store}`);
    const shop = page.frameLocator("#preview-frame");
    await shop.locator(".shop h2").first().waitFor();
    return { page, shop, question: page.getByRole("dialog", { name: /هل تكمل عملك|Continue your unsaved work/ }) };
  };
  const type = async ({ page, shop }, value) => {
    await shop.locator(".shop h2").first().click();
    await page.getByRole("textbox", { name: "النص" }).filter({ visible: true }).first().fill(value);
    await shop.getByRole("heading", { name: value }).waitFor();
    await page.waitForTimeout(700); // the copy is written 0.4 seconds after the last change
  };
  // A question takes no press in its first moment (components/store/question.ts).
  const press = async (page, dialog, name) => { await dialog.waitFor(); await page.waitForTimeout(1000); await dialog.getByRole("button", { name }).first().click(); };
  return { heading, stored, text, signIn, put, start, open, type, press };
}

/** Runs the parts side by side, each in a store of its own, and says which one failed. */
export async function runParts(parts, { browser, problems, shots }) {
  try {
    const done = await Promise.allSettled(Object.entries(parts).map(async ([name, part]) => { try { await part(); } catch (error) { console.log("FAILED", name, String(error?.stack ?? error).slice(0, 1200)); throw error; } }));
    if (shots && done.some(({ status }) => status === "rejected")) for (const [n, one] of browser.contexts().flatMap(context => context.pages()).entries()) await one.screenshot({ path: shots + `/failed-${n}.png`, timeout: 4000 }).catch(() => {});
    console.log("problems:", problems.slice(0, 8));
    assert.ok(done.every(({ status }) => status === "fulfilled"), "a part failed");
    assert.deepEqual(problems, [], "no errors in the browser");
  } finally {
    await browser.close();
  }
}
