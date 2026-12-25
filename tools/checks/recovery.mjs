// A forgotten password in a real browser, on the embedded database: W013 to W015.
//   npm run build && node tools/app-local.mjs 3150 tools/checks/recovery.mjs
// SOUQAK_SHOTS and SOUQAK_STEPS as in register.mjs, which also holds the mailbox.
import assert from "node:assert/strict";
import { focused, kit, mailbox, sizes, together, until, wrong } from "./register.mjs";

const fresh = "Another sample password";

export default async function check({ origin, people }) {
  const box = await mailbox(), { step, finish } = await kit(origin);
  const post = (path, body) => fetch(origin + path, { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const signsIn = async (email, password) => (await post("/api/account/sign-in", { email, password })).status;

  async function toCode({ page, button, title }, email) {
    await page.fill("#email", email);
    await button("إرسال الرمز", "Send the code").click();
    await title("أدخل رمز OTP", "Enter the OTP code");
  }
  async function toPassword(one, email, code) {
    await toCode(one, email);
    await one.page.fill("#code", code ?? (await box.mail(email)).code);
    await one.button("استمرار", "Continue").click();
    await one.title("إنشاء كلمة مرور جديدة", "Create a new password");
  }
  async function change({ page, button }) {
    await page.fill("#password", fresh);
    await page.fill("#again", fresh);
    await button("تأكيد", "Confirm").click();
  }

  await together([
    ...sizes.map(([lang, width], at) => () => step(`recovery ${lang} ${width}`, async open => {
      const { email, password: old } = people[["shopper", "vendor", "twoStores", "closedStore"][at]];
      const elsewhere = await open("/sign-in");
      await elsewhere.page.fill("#email", email);
      await elsewhere.page.fill("#password", old);
      await elsewhere.page.press("#password", "Enter");
      await elsewhere.page.waitForURL(origin + "/");
      assert.equal((await elsewhere.ask("/api/account")).accountId, people[["shopper", "vendor", "twoStores", "closedStore"][at]].accountId);

      const one = await open("/recovery", lang, width), { page, t, button, link, title, healthy } = one;
      await title("نسيت كلمة المرور؟", "Forgot your password?");
      await healthy("W013-email");
      await button("إرسال الرمز", "Send the code").click();
      await until("an empty email is marked", () => wrong(page), ["email"]);
      await toCode(one, email);
      await healthy("W013", "W013");
      await button("استمرار", "Continue").click();
      await until("without the code nobody goes on", () => page.locator("#code-error").innerText(), t("الصق الرمز كاملًا كما وصلك في الرسالة: 64 حرفًا ورقمًا.", "Paste the whole code from the mail: 64 letters and numbers."));
      const { text, code } = await box.mail(email);
      assert.match(code, /^[0-9a-f]{64}$/);
      await page.fill("#code", text);
      await until("the whole mail gives its code", () => page.inputValue("#code"), code);
      await healthy("W013-filled");
      await button("استمرار", "Continue").click();
      await title("إنشاء كلمة مرور جديدة", "Create a new password");
      await healthy("W014", "W014");
      await page.fill("#password", "short");
      await page.fill("#again", "another");
      await button("تأكيد", "Confirm").click();
      await until("both are marked", () => wrong(page), ["again", "password"]);
      await until("the first has the keyboard", () => focused(page), "password");
      await healthy("W014-wrong");
      await change(one);
      await title("تم التغيير بنجاح", "Password changed");
      await healthy("W015", "W015");
      assert.deepEqual([await signsIn(email, old), await signsIn(email, fresh)], [401, 200], "only the new password counts");
      assert.equal(await elsewhere.ask("/api/account"), undefined, "the other device is signed out");
      assert.equal((await post("/api/account/recovery/reset", { code, password: fresh })).status, 401, "a code counts once");
      await link("سجل الدخول مرة أخرى", "Sign in again").click();
      await page.waitForURL(origin + "/sign-in");
    })),
    () => step("a wrong code", async open => {
      const one = await open("/recovery"), { page, title, alert } = one;
      await toPassword(one, people.applicantDraft.email, "0".repeat(64));
      await change(one);
      await title("", "Enter the OTP code");
      await until("it says why", async () => (await alert.innerText()).trim(), "This code is wrong, has ended or was used before. Ask for a new one.");
      assert.equal(await page.inputValue("#code"), "");
      assert.equal(await signsIn(people.applicantDraft.email, people.applicantDraft.password), 200, "the old password still works");
    }),
    () => step("an address without an account", async open => {
      const one = await open("/recovery"), known = await open("/recovery");
      await toCode(one, "nobody@example.test");
      await toCode(known, people.reviewer.email);
      const words = async ({ page }, email) => (await page.locator("main").innerText()).replace(email, "").replace(/\d+ seconds?/, "");
      assert.equal(await words(one, "nobody@example.test"), await words(known, people.reviewer.email), "the page says the same");
      await box.mail(people.reviewer.email);
      assert.equal(box.count("nobody@example.test"), 0);
    }),
    () => step("a lost answer", async open => {
      const one = await open("/recovery"), { page, title } = one, { email } = people.applicantNew;
      await toPassword(one, email);
      await page.route("**/api/account/recovery/reset", async route => { await route.fetch(); await route.abort(); });
      await change(one);
      await title("", "Password changed");
      assert.equal(await signsIn(email, fresh), 200);
    }),
    () => step("back to the code, and a new start", async open => {
      const one = await open("/recovery"), { page, title } = one, code = "a".repeat(64);
      await toPassword(one, "back@example.test", code);
      await page.goBack();
      await until("the code is still there", () => page.inputValue("#code"), code);
      await page.goBack();
      await until("and so is the email", () => page.inputValue("#email"), "back@example.test");
      await page.goForward();
      await page.reload({ waitUntil: "networkidle" });
      await title("", "Forgot your password?");
      assert.deepEqual(one.errors, []);
    }),
    () => step("too many requests", async open => {
      const email = "many@example.test", one = await open("/recovery");
      for (let n = 0; n < 5; n++) assert.equal((await post("/api/account/recovery", { email })).status, 200);
      await one.page.fill("#email", email);
      await one.button("", "Send the code").click();
      await until("it says how long", async () => /^Too many tries\. Wait \d+ seconds?, then try again\.$/.test((await one.alert.innerText()).trim()), true);
    }),
  ]);

  // These two change the server for everybody, so nothing else runs beside them.
  await step("no mail can go out", async open => {
    const { page, button, alert, title } = await open("/recovery");
    await page.fill("#email", "later@example.test");
    box.takes = false;
    try {
      await button("", "Send the code").click();
      await until("it says so", async () => (await alert.innerText()).startsWith("We cannot send mail right now"), true);
    } finally { box.takes = true; }
    await button("", "Send the code").click();
    await title("", "Enter the OTP code");
  });
  await step("recovery is closed", async open => {
    process.env.SOUQAK_REGISTRATION = "";
    try {
      const { button, alert, healthy } = await open("/recovery", "en", 390);
      assert.equal((await alert.innerText()).trim(), "Recovering a password is not available here yet.");
      assert.ok(await button("", "Send the code").isDisabled());
      await healthy("recovery-closed");
    } finally { process.env.SOUQAK_REGISTRATION = "1"; }
  });

  await finish();
  box.close();
}
