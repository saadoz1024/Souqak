// The website editor in Chrome, on the real app with an embedded database. SOUQAK_SHOTS=<folder> keeps pictures there.
//   node tools/app-local.mjs 3161 --dev tests/site-editor-browser.mjs
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const shots = process.env.SOUQAK_SHOTS;
const store = "test-two";

export default async function check({ origin, people, as }) {
  const browser = await chromium.launch({ channel: "chrome" });
  const problems = [];
  const stored = async () => (await as(null, "SELECT revision::text, data FROM appearance_private.site_drafts WHERE merchant_id=$1", [store]))[0];
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    context.setDefaultTimeout(60_000); // the first use of each page builds it
    const { email, password, accountId } = people.twoStores;
    assert.ok((await context.request.post(origin + "/api/account/sign-in", { headers: { origin }, data: { email, password }, timeout: 60_000 })).ok(), "sign in");
    const page = await context.newPage();
    page.on("console", message => { if (message.type() === "error") problems.push(message.text()); });
    page.on("pageerror", error => problems.push(String(error)));
    page.on("request", request => { if (!request.url().startsWith(origin) && /^https?:/.test(request.url())) problems.push("outside address: " + request.url()); });
    const shot = async (name, on = page) => { if (shots) await on.screenshot({ path: join(shots, name + ".png") }); };
    const step = name => console.log("ok", name);

    await page.goto(`${origin}/vendor/site?store=${store}`, { timeout: 90_000 });
    assert.equal(await page.locator('nav [aria-current="page"]').innerText(), "موقعي");
    await shot("my-website-1440");
    await page.getByRole("link", { name: "ابدأ الآن" }).click({ noWaitAfter: true });
    await page.getByRole("button", { name: /سوقك/ }).waitFor({ timeout: 90_000 }); // a development build makes the page now
    // Pressed again until the page answers: a press before React has taken over the page does nothing.
    const chosen = page.waitForResponse(response => response.request().method() === "POST" && response.url().endsWith("/home"), { timeout: 45_000 });
    let answered = false;
    void chosen.then(() => { answered = true; }, () => {});
    while (!answered && await page.getByRole("button", { name: /سوقك/ }).click({ timeout: 2000 }).then(() => true, () => false)) await page.waitForTimeout(500);
    await chosen;
    const shop = page.frameLocator("#preview-frame");
    await shop.locator(".shop-head").waitFor({ timeout: 45_000 });
    assert.equal((await stored()).revision, "1");
    step("a ready page opens in the editor");

    // By mouse, because choosing a block on the page is the point here.
    await shop.locator(".shop-banner h2").first().click();
    const title = page.getByRole("textbox", { name: "العنوان" }).first();
    await title.fill("كراسي تعيش معك");
    await shop.getByRole("heading", { name: "كراسي تعيش معك" }).waitFor();
    assert.equal(await page.getByRole("status").first().innerText(), "تغييرات لم تُحفظ");
    await page.getByRole("button", { name: "حفظ", exact: true }).click();
    await page.getByText(/^حُفظ/).waitFor();
    const saved = await stored();
    assert.equal(saved.revision, "2");
    assert.deepEqual(saved.data.content[1].props.title, { ar: "كراسي تعيش معك", en: "Your headline" });
    step("typing shows at once, and saving stores it");
    await shot("editor-1440");

    await page.reload();
    await shop.getByRole("heading", { name: "كراسي تعيش معك" }).waitFor({ timeout: 60_000 });
    step("it is still there after opening again");

    // A colleague saves in between.
    const theirs = structuredClone(saved.data);
    theirs.content[1].props.title = { ar: "عنوان الزميل", en: "" };
    const other = await context.request.post(`${origin}/api/vendor/site/${store}/home`, { headers: { origin, "x-souqak-account": accountId }, data: { action: "save", revision: "2", data: theirs } });
    assert.ok(other.ok());
    await shop.locator(".shop-banner h2").first().click();
    await title.fill("عنواني أنا");
    await page.getByRole("button", { name: "حفظ", exact: true }).click();
    const question = page.getByRole("dialog");
    await question.waitFor();
    assert.equal((await stored()).data.content[1].props.title.ar, "عنوان الزميل");
    await shot("two-people-1440");
    // The question takes no press in its first moment (components/store/question.ts).
    await page.waitForTimeout(1000);
    await question.getByRole("button", { name: "أظهر النسخة الأخرى" }).click();
    await shop.getByRole("heading", { name: "عنوان الزميل" }).waitFor();
    await page.waitForTimeout(1000);
    await page.getByRole("button", { name: "أظهر نسختي" }).click();
    await shop.getByRole("heading", { name: "عنواني أنا" }).waitFor();
    await page.waitForTimeout(1000);
    await page.getByRole("button", { name: "حفظ", exact: true }).click();
    await page.getByText(/^حُفظ/).waitFor();
    assert.equal((await stored()).data.content[1].props.title.ar, "عنواني أنا");
    step("two people: both versions stay at hand, and the chosen one is stored");

    // A second clash on the same open page. The version kept aside from the first one must not disappear.
    const again = structuredClone(theirs);
    again.content[1].props.title = { ar: "عنوان الزميل الثاني", en: "" };
    assert.ok((await context.request.post(`${origin}/api/vendor/site/${store}/home`, { headers: { origin, "x-souqak-account": accountId }, data: { action: "save", revision: (await stored()).revision, data: again } })).ok());
    await shop.locator(".shop-banner h2").first().click();
    await title.fill("عنواني الأخير");
    await page.getByRole("button", { name: "حفظ", exact: true }).click();
    await question.waitFor();
    await page.waitForTimeout(1000);
    await question.getByRole("button", { name: "احفظ نسختي مكانها" }).click();
    const kept = page.locator('[class*="aside"] li');
    await kept.nth(1).waitFor();
    assert.equal((await stored()).data.content[1].props.title.ar, "عنواني الأخير");
    await shot("versions-aside-1440");
    for (const words of ["عنوان الزميل", "عنوان الزميل الثاني"]) {
      await kept.filter({ hasText: "نسخة الشخص الآخر" }).first().getByRole("button", { name: "أظهر النسخة الأخرى" }).click();
      await shop.getByRole("heading", { name: words, exact: true }).waitFor();
      assert.equal(await kept.count(), 2, "nothing leaves the list by itself");
    }
    await kept.filter({ hasText: "نسختك" }).getByRole("button", { name: "أظهر نسختي" }).click();
    await shop.getByRole("heading", { name: "عنواني الأخير", exact: true }).waitFor();
    step("a second clash keeps every version");

    // The save over a colleague's page arrives, but its answer and the look-up after it are lost. Their page has left the server.
    const third = structuredClone(theirs), home = `**/api/vendor/site/${store}/home`;
    third.content[1].props.title = { ar: "عنوان الزميل الثالث", en: "" };
    assert.ok((await context.request.post(`${origin}/api/vendor/site/${store}/home`, { headers: { origin, "x-souqak-account": accountId }, data: { action: "save", revision: (await stored()).revision, data: third } })).ok());
    await shop.locator(".shop-banner h2").first().click();
    await title.fill("عنواني بعد الانقطاع");
    await page.getByRole("button", { name: "حفظ", exact: true }).click();
    await question.waitFor();
    await page.waitForTimeout(1000);
    await page.route(home, async route => { if (route.request().method() === "POST") await route.fetch(); await route.abort(); });
    await question.getByRole("button", { name: "احفظ نسختي مكانها" }).click();
    await page.getByRole("alert").filter({ hasText: "انقطع الاتصال" }).waitFor();
    assert.equal((await stored()).data.content[1].props.title.ar, "عنواني بعد الانقطاع", "it did arrive");
    await page.unroute(home);
    await page.getByRole("button", { name: "حفظ", exact: true }).click();
    await page.getByText(/^حُفظ/).waitFor();
    await kept.filter({ hasText: "نسخة الشخص الآخر" }).last().getByRole("button", { name: "أظهر النسخة الأخرى" }).click();
    await shop.getByRole("heading", { name: "عنوان الزميل الثالث", exact: true }).waitFor();
    await kept.filter({ hasText: "نسختك" }).last().getByRole("button", { name: "أظهر نسختي" }).click();
    await shop.getByRole("heading", { name: "عنواني بعد الانقطاع", exact: true }).waitFor();
    step("their version stays at hand when the answer to one's own save is lost");
    await context.storageState().then(async state => {
      const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce", storageState: { ...state, origins: [] } })).newPage();
      phone.on("pageerror", error => problems.push("phone: " + error));
      await phone.goto(`${origin}/vendor/site/edit?store=${store}`);
      await phone.frameLocator("#preview-frame").getByRole("heading", { name: "عنواني بعد الانقطاع" }).waitFor({ timeout: 60_000 });
      await phone.waitForTimeout(700);
      await shot("editor-390", phone);
      const wide = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(wide <= 0, `the phone page is ${wide} too wide`);
      step("opens on a phone without sideways scroll");
      await phone.goto(`${origin}/vendor/site?store=${store}`);
      await shot("my-website-390", phone);
    });
    // Chrome reports the three refused saves of the two people, the save and the look-up that were cut off, and the save after them: refused,
    // because the lost one did arrive. Nothing else may be there.
    assert.deepEqual(problems.map(one => one.replace(/^Failed to load resource.*409 \(Conflict\)$/, "the refused save").replace(/^Failed to load resource: net::ERR_FAILED$/, "cut off")),
      [...Array(3).fill("the refused save"), "cut off", "cut off", "the refused save"], "no errors in the browser");
    step("no errors, and nothing from an outside address");
  } catch (error) {
    if (shots) for (const [n, one] of browser.contexts().flatMap(context => context.pages()).entries()) await one.screenshot({ path: join(shots, `failed-${n}.png`) }).catch(() => {});
    console.log("problems:", problems.slice(0, 8));
    throw error;
  } finally {
    await browser.close();
  }
}
