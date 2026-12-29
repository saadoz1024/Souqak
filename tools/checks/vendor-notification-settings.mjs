// VEN-034. After a build, run through tools/app-local.mjs on an unused loopback port. Needs Chrome. With
// SOUQAK_TEST_PG_BIN it runs on a temporary native PostgreSQL. SOUQAK_SHOTS=<folder> keeps pictures.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

const rights = ["vendor.order.read", "vendor.catalog.read"];
const list = "/vendor/home?tab=notifications&store=test-one";
const address = list + "&view=settings";
const words = {
  title: "تفضيلات الإشعارات", save: "حفظ", saved: "تم حفظ التفضيلات.", denied: "لا يمكنك عرض هذه اللوحة.",
  equal: "اختر وقتين مختلفين للبداية والنهاية.", stale: "تغيّرت تفضيلاتك في مكان آخر، ولم يُحفظ هذا التغيير.",
  reload: "تحميل أحدث التفضيلات", quiet: "تفعيل وضع عدم الإزعاج", from: "من", to: "إلى",
  email: "البريد الإلكتروني", sms: "رسائل SMS", push: "الإشعارات الفورية",
};
const shipped = "vendor.order.shipped";

export default async function check({ origin, as, addPerson }) {
  const owner = await addPerson("settingsOwner");
  const colleague = await addPerson("settingsColleague");
  const withoutOrders = await addPerson("settingsWithoutOrders");
  for (const [person, names] of [[owner, rights], [colleague, rights], [withoutOrders, [rights[1]]]])
    await as(null, "INSERT INTO souqak.memberships VALUES ($1,'test-one',true,$2)", [person.accountId, names]);
  // The colleague has choices of their own, which nothing below may change.
  await as(null, "INSERT INTO souqak.notification_settings VALUES ($1,4,true,'20:15','05:45')", [colleague.accountId]);
  await as(null, "INSERT INTO souqak.notification_choices VALUES ($1,$2,true,true,true,false)", [colleague.accountId, shipped]);

  const settings = async person => (await as(null, `SELECT revision::int AS revision, quiet, quiet_from::text AS "from",
    quiet_to::text AS "to" FROM souqak.notification_settings WHERE person_id=$1`, [person.accountId]))[0];
  const choices = person => as(null, `SELECT kind, enabled, email, sms, push FROM souqak.notification_choices
    WHERE person_id=$1 ORDER BY kind`, [person.accountId]);
  const everything = async person => JSON.stringify([await settings(person), await choices(person)]);
  const ofColleague = await everything(colleague);

  const browser = await chromium.launch({ channel: "chrome" });
  const shots = process.env.SOUQAK_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const step = text => console.log("ok - " + text);

  async function visitor() {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await context.addCookies([{ url: origin, name: "souqak-lang", value: "ar" }]);
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const problems = [];
    page.on("pageerror", error => problems.push(error.message));
    return { context, page, problems };
  }
  async function signIn(page, person) {
    await page.locator("#email").fill(person.email);
    await page.locator("#password").fill(person.password);
    await page.locator("#password").press("Enter");
  }

  try {
    const outcomes = await Promise.allSettled([change(), refuse()]);
    for (const { status, reason } of outcomes) if (status === "rejected") throw reason;
    assert.equal(await everything(colleague), ofColleague, "another person's settings changed");
    step("the colleague's settings are exactly as they were");
  } finally {
    await browser.close();
  }

  async function change() {
    const { context, page, problems } = await visitor();
    const shot = name => shots && page.screenshot({ path: `${shots}/${name}.png` });
    const event = name => page.getByRole("group", { name, exact: true });
    const way = (name, label) => event(name).getByRole("checkbox", { name: label });
    const save = page.getByRole("button", { name: words.save, exact: true });
    const heading = page.getByRole("heading", { level: 1, name: words.title });
    const from = page.getByLabel(words.from, { exact: true });
    const to = page.getByLabel(words.to, { exact: true });
    const quiet = page.getByRole("switch", { name: words.quiet });

    // Signed out: the address leads to sign-in, shows nothing, and comes back here.
    await page.goto(origin + address);
    await expect(page).toHaveURL(url => url.pathname === "/sign-in");
    assert.equal((await page.content()).includes("quietFrom"), false);
    await signIn(page, owner);
    await expect(heading).toBeVisible({ timeout: 30_000 });
    step("signed out, the address asks for sign-in and then opens the preferences");

    await page.goto(origin + list);
    await page.getByRole("link", { name: words.title, exact: true }).click();
    await expect(page).toHaveURL(origin + address);
    await expect(page.getByText("بتوقيت الرياض")).toContainText("إشعارات الأمان تصلك فورًا");
    await expect(quiet).not.toBeChecked();
    await expect(from).toHaveValue("22:00");
    await expect(to).toHaveValue("07:00");
    await expect(event("تم شحن الطلب").getByRole("switch")).toBeChecked();
    await expect(save).toHaveAttribute("aria-disabled", "true");
    // Only the account's own events and a vendor's.
    const [{ count }] = await as(null, "SELECT count(*)::int AS count FROM souqak.notification_kinds WHERE area IN ('account','vendor')");
    await expect(page.getByRole("group")).toHaveCount(count);
    await shot("opened");
    step(`the notifications page links to the preferences, with ${count} events, channels, quiet times and the Riyadh note`);

    const password = event("تم تغيير كلمة المرور");
    for (const control of [password.getByRole("switch"), password.getByRole("checkbox", { name: words.email }),
      event("لم تصل الأرباح إلى حسابك").getByRole("switch")]) {
      await expect(control).toBeChecked();
      await expect(control).toBeDisabled();
    }
    await expect(password.getByRole("checkbox", { name: words.sms })).toBeEnabled();
    const layout = await page.evaluate(() => ({
      wide: document.documentElement.scrollWidth > innerWidth,
      small: [...document.querySelectorAll("main a, main button, main input")].filter(node => {
        const box = node.getBoundingClientRect();
        return box.width < 44 || box.height < 44;
      }).map(node => node.outerHTML.slice(0, 120)),
    }));
    assert.deepEqual(layout, { wide: false, small: [] });
    step("fixed choices are on and locked, nothing is wider than the phone, every control is at least 44 pixels");

    await quiet.check();
    await to.fill("22:00");
    await expect(page.getByRole("alert").filter({ hasText: words.equal })).toBeVisible();
    await save.click();
    await expect(to).toBeFocused();
    assert.equal(await settings(owner), undefined, "equal times were saved");
    await shot("equal-times");
    // The page is not the only guard: the service refuses the same thing.
    const post = body => page.evaluate(async ([sent, account]) => {
      const response = await fetch("/api/notifications/settings", { method: "POST", body: JSON.stringify(sent),
        headers: { "Content-Type": "application/json", "x-souqak-account": account } });
      return { status: response.status, body: await response.json() };
    }, [body, owner.accountId]);
    assert.deepEqual(await post({ revision: "0", quietFrom: "09:00", quietTo: "09:00" }),
      { status: 400, body: { error: "invalid", fields: { quietTo: "invalid" } } });
    assert.deepEqual(await post({ revision: "0", choices: { "account.password.changed": { email: false } } }),
      { status: 400, body: { error: "invalid", fields: { "choices.account.password.changed.email": "locked" } } });
    step("equal times are refused with a clear message, and the service refuses them and a fixed choice too");

    await from.fill("23:30");
    await to.fill("06:15");
    await way("تم شحن الطلب", words.push).uncheck();
    await way("تم شحن الطلب", words.email).check();
    await event("تقييم أو مراجعة جديدة").getByRole("switch").uncheck();
    await expect(way("تقييم أو مراجعة جديدة", words.push)).toBeDisabled();
    // Leaving the page and coming back hides it until the session is checked. What was chosen stays.
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(from).toHaveValue("23:30");
    await save.click();
    await expect(page.getByRole("status").filter({ hasText: words.saved })).toBeVisible();
    await shot("saved");
    assert.deepEqual(await settings(owner), { revision: 1, quiet: true, from: "23:30:00", to: "06:15:00" });
    assert.deepEqual(await choices(owner), [
      { kind: shipped, enabled: null, email: true, sms: null, push: false },
      { kind: "vendor.review.new", enabled: false, email: null, sms: null, push: null },
    ], "only what was changed is stored");
    const kept = async () => {
      await expect(quiet).toBeChecked();
      await expect(from).toHaveValue("23:30");
      await expect(to).toHaveValue("06:15");
      await expect(way("تم شحن الطلب", words.push)).not.toBeChecked();
      await expect(way("تم شحن الطلب", words.email)).toBeChecked();
      await expect(event("تقييم أو مراجعة جديدة").getByRole("switch")).not.toBeChecked();
    };
    await page.reload();
    await kept();
    step("the changes are saved, stored for this person only, and there after a reload");

    // The same person on another page saves first. This page still has the older revision.
    const second = await context.newPage();
    await second.goto(origin + address);
    await second.getByLabel(words.to, { exact: true }).fill("08:45");
    await second.getByRole("button", { name: words.save, exact: true }).click();
    await expect(second.getByRole("status").filter({ hasText: words.saved })).toBeVisible();
    await second.close();
    const newer = await everything(owner);
    await quiet.uncheck();
    await to.fill("05:00");
    await save.click();
    await expect(page.getByRole("alert").filter({ hasText: words.stale })).toBeVisible();
    assert.equal(await everything(owner), newer, "an old page overwrote newer choices");
    await shot("stale");
    await page.getByRole("button", { name: words.reload }).click();
    await expect(to).toHaveValue("08:45");
    await expect(quiet).toBeChecked();
    step("a save from an old page is refused, the newer choices stay and can be loaded");

    // The page is open for the owner, and then the colleague signs in on the same browser.
    const other = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const theirs = await other.newPage();
    await theirs.goto(origin + address);
    await signIn(theirs, colleague);
    await expect(theirs.getByLabel(words.from, { exact: true })).toHaveValue("20:15", { timeout: 30_000 });
    await quiet.uncheck();
    await context.clearCookies();
    await context.addCookies(await other.cookies());
    await save.click();
    await expect(from).toHaveValue("20:15", { timeout: 30_000 });
    assert.equal(await everything(owner), newer);
    assert.equal(await everything(colleague), ofColleague);
    await other.close();
    step("when another person has signed in meanwhile, nothing is saved and they see only their own settings");

    await as(null, "UPDATE souqak.memberships SET active=false WHERE user_id=$1", [colleague.accountId]);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByRole("alert").filter({ hasText: words.denied })).toBeVisible({ timeout: 30_000 });
    await expect(quiet).toHaveCount(0);
    step("access withdrawn while the page is open removes the settings");
    assert.deepEqual(problems, []);
  }

  async function refuse() {
    const { page, problems } = await visitor();
    await page.goto(origin + address);
    await signIn(page, withoutOrders);
    await expect(page.getByRole("alert").filter({ hasText: words.denied })).toBeVisible({ timeout: 30_000 });
    const html = await page.content();
    for (const text of ["quietFrom", shipped, words.quiet]) assert.equal(html.includes(text), false, "a refused page shows " + text);
    await expect(page.getByRole("switch")).toHaveCount(0);
    assert.deepEqual(problems, []);
    step("without the order list grant the page is refused and holds no settings");
  }
}
