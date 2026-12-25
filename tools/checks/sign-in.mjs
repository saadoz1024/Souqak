// The sign-in of a business in a real browser, on the embedded database: V001. The sign-in of a shopper (W011, W012) is the
// same part and has its own test, tests/sign-in-page.
//   npm run build && node tools/app-local.mjs 3150 tools/checks/sign-in.mjs
// SOUQAK_SHOTS and SOUQAK_STEPS as in register.mjs.
import assert from "node:assert/strict";
import { focused, kit, sizes, together, until } from "./register.mjs";

export default async function check({ origin, people }) {
  const { step, finish } = await kit(origin);
  async function enter({ page }, { email, password }) {
    await page.fill("#email", email);
    await page.fill("#password", password);
    await page.press("#password", "Enter");
  }
  await together([
    ...sizes.map(([lang, width], at) => () => step(`business sign-in ${lang} ${width}`, async open => {
      const one = await open("/vendor/sign-in", lang, width), { page, t, title, healthy } = one, person = people[["shopper", "vendor", "twoStores", "applicantDraft"][at]];
      await title("مرحبًا بعودتك !", "Welcome back!");
      await healthy("V001", "W011");
      await enter(one, { ...person, password: "not this password" });
      await until("a wrong password says so", () => page.locator("#sign-in-answer").innerText(), t("البريد الإلكتروني أو كلمة المرور غير صحيحة. حاول مرة أخرى.", "Wrong email or password. Try again."));
      await until("and gets the keyboard", () => focused(page), "password");
      await healthy("V001-wrong", "W012");
      await enter(one, person);
      await page.waitForURL(origin + "/vendor/start");
      await page.goto(origin + "/vendor/sign-in");
      assert.equal(page.url(), origin + "/vendor/start", "nobody signs in twice");
    })),
    () => step("where it leads", async open => {
      const inside = await open("/vendor/sign-in?next=%2Fvendor%2Fproducts");
      await enter(inside, people.vendor);
      await inside.page.waitForURL(origin + "/vendor/products");
      const outside = await open("/vendor/sign-in?next=https%3A%2F%2Felsewhere.example%2F");
      await enter(outside, people.vendor);
      await outside.page.waitForURL(origin + "/vendor/start");
    }),
    () => step("too many tries", async open => {
      const one = await open("/vendor/sign-in"), { email } = people.closedStore;
      for (let n = 0; n < 5; n++) await fetch(origin + "/api/account/sign-in", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ email, password: "not this password" }) });
      await enter(one, people.closedStore);
      await until("it says how long", async () => /^Too many tries\. Wait \d+ seconds?, then try again\.$/.test(await one.page.locator("#sign-in-answer").innerText()), true);
    }),
  ]);
  await finish();
}
