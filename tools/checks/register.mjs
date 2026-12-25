// Registering in a real browser, on the embedded database: W016 to W021, V003 and V004.
//   npm run build && node tools/app-local.mjs 3150 tools/checks/register.mjs
// With SOUQAK_SHOTS=<folder> it also keeps pictures there, beside the approved pages. SOUQAK_STEPS=<pattern> runs only the
// cases with such a name. No other setting is needed: this file is the mailbox too, and opens registering for this run.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import AxeBuilder from "@axe-core/playwright";
import { launch, openFrame, serve, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS;
export const sizes = [["ar", 1440], ["en", 1440], ["ar", 390], ["en", 390]];
export const password = "A long sample password";

/** The mailbox of this run. The app reads the three settings with its first request for accounts. */
export async function mailbox() {
  const mails = [], box = { takes: true };
  const server = createServer(async (request, response) => {
    let text = "";
    for await (const part of request) text += part;
    if (box.takes && request.url === "/api/v1/send") {
      const { To, Text } = JSON.parse(text);
      mails.push({ to: To[0].Email, text: Text, code: Text.split("\n\n")[1].trim() });
    }
    response.writeHead(box.takes ? 200 : 503).end("{}");
  });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  Object.assign(process.env, { SOUQAK_REGISTRATION: "1", SOUQAK_CODE_DIGITS: "8", SOUQAK_LOCAL_MAILBOX: `http://127.0.0.1:${server.address().port}` });
  // Whatever was made before has no mailbox.
  delete globalThis.souqakAccounts;
  const own = to => mails.filter(mail => mail.to === to);
  return Object.assign(box, {
    count: to => own(to).length,
    /** The newest mail to an address, once there are `least`. */
    async mail(to, least = 1) {
      for (let n = 0; n < 100 && own(to).length < least; n++) await new Promise(done => setTimeout(done, 100));
      assert.ok(own(to).length >= least, `mail number ${least} to ${to}`);
      return own(to).at(-1);
    },
    close: () => server.close(),
  });
}

/** What the checks of registering, recovery and signing in share. */
export async function kit(origin) {
  if (out) mkdirSync(out, { recursive: true });
  const [gallery, browser] = [await serve(), await launch()], failures = [], wanted = new RegExp(process.env.SOUQAK_STEPS ?? "");
  let ran = 0;
  return {
    async step(name, work) {
      if (!wanted.test(name)) return;
      ran++;
      const contexts = [];
      /** A browser of its own for every page that a case opens. */
      const open = async (address, lang = "en", width = 1440, first) => {
        const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
        contexts.push(context);
        await context.addCookies([{ name: "souqak-lang", value: lang, url: origin }]);
        context.setDefaultTimeout(10_000);
        const page = await context.newPage(), errors = [], t = (ar, en) => lang === "ar" ? ar : en;
        page.on("pageerror", error => errors.push(error.message));
        // The browser writes a line for every refusal. Those are wanted here, a missing file is not.
        page.on("console", entry => entry.type() === "error" && !/Failed to load resource/.test(entry.text()) && errors.push(entry.text()));
        page.on("response", answer => answer.status() === 404 && errors.push("404 " + answer.url()));
        await first?.(page);
        await page.goto(origin + address, { waitUntil: "networkidle" });
        await settle(page);
        return {
          page, errors, t, lang, width,
          button: (ar, en) => page.getByRole("button", { name: t(ar, en), exact: true }),
          link: (ar, en) => page.getByRole("link", { name: t(ar, en), exact: true }),
          title: (ar, en) => page.getByRole("heading", { level: 1, name: t(ar, en) }).waitFor(),
          alert: page.locator('main [role="alert"]'),
          /** Asks our own server as the person who is signed in here. */
          ask: (path, body) => page.evaluate(async ([path, body]) => {
            const me = (await (await fetch("/api/account")).json()).result?.accountId;
            const answer = await fetch(path, { headers: { ...(me && { "X-Souqak-Account": me }), "Content-Type": "application/json" }, ...(body && { method: "POST", body: JSON.stringify(body) }) });
            return (await answer.json()).result;
          }, [path, body]),
          /** Nothing sticks out, everything can be touched, no fault for axe and no error in the browser. */
          async healthy(name, frame) {
            await settle(page);
            const file = `${lang}-${width}`;
            if (out) await page.screenshot({ path: `${out}/${name}-${file}-built.png`, fullPage: true });
            if (out && frame) {
              const { page: approved } = await openFrame(browser, gallery.origin, frame, lang, width);
              await approved.screenshot({ path: `${out}/${name}-${file}-approved.png`, fullPage: true });
              await approved.close();
            }
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, name + ": no sideways scrolling");
            if (width < 500) assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("header button,header a,main button,main label:has(input),main a,main select,main input,main textarea")].filter(e => e.checkVisibility())
              .map(e => [e.textContent.trim().slice(0, 20) || e.getAttribute("aria-label") || e.id, (e.closest("label") ?? e).getBoundingClientRect()]).filter(([, b]) => b.width < 43.5 || b.height < 43.5)
              .map(([n, b]) => `${n} ${Math.round(b.width)}x${Math.round(b.height)}`)), [], name + ": 44 px to touch");
            assert.deepEqual((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id + ": " + v.nodes[0].target), [], name);
            assert.deepEqual(errors, [], name);
          },
        };
      };
      try { await work(open); console.log("ok   " + name); } catch (error) {
        failures.push(name);
        console.log(`FAIL ${name}\n     ${error.message.split("\n").slice(0, 10).join("\n     ")}\n     ${error.stack.match(/[\w-]+\.mjs:\d+/g)?.slice(0, 4).join(" ")}`);
      }
      await Promise.all(contexts.map(context => context.close()));
    },
    async finish() {
      await browser.close();
      gallery.close();
      if (!ran) throw Error("No case has such a name: " + wanted);
      if (failures.length) throw Error(`${failures.length} failed: ${failures.join(", ")}`);
    },
  };
}

export async function until(what, read, expected) {
  let last;
  for (let n = 0; n < 60; n++) {
    last = await read();
    try { return assert.deepEqual(last, expected); } catch { await new Promise(done => setTimeout(done, 100)); }
  }
  assert.deepEqual(last, expected, what);
}
/** The field that has the keyboard. */
export const focused = page => page.evaluate(() => document.activeElement.id);
/** The fields that are marked, by name. */
export const wrong = page => page.evaluate(() => [...document.querySelectorAll('[aria-invalid="true"],[class*="wrong"] button[id]')].map(e => e.id).sort());

/** At most four browsers at once, for the sake of the PC. */
export async function together(cases) {
  const left = [...cases];
  await Promise.all(Array.from({ length: 4 }, async () => { while (left.length) await left.shift()(); }));
}

export default async function check({ origin, people }) {
  const box = await mailbox(), { step, finish } = await kit(origin);
  const rules = (await (await fetch(origin + "/api/account/register")).json()).result;
  assert.deepEqual(rules, { open: true, passwordLength: 12, codeDigits: 8 }, "registering is open for this run");
  const post = (path, body) => fetch(origin + path, { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(body) });

  const shownCode = page => page.locator("#code ~ span").allInnerTexts();
  /** From the first page to the form of a shopper. */
  async function toDetails({ page, button }, email) {
    await page.fill("#email", email);
    await button("استمرار", "Continue").click();
    await button("تابع كعميل", "Continue as a shopper").click();
    await page.locator("#fullName").waitFor();
  }
  async function fillDetails({ page, t }) {
    await page.fill("#fullName", t("اسم تجريبي", "Sample Name"));
    await page.click("#country");
    await page.getByRole("combobox", { name: t("ابحث عن دولة", "Search for a country") }).fill(t("السعوديه", "saudi"));
    await page.keyboard.press("Enter");
    await until("the country", () => page.locator("#country-value").innerText(), t("السعودية", "Saudi Arabia"));
    await page.fill("#password", password);
  }
  async function toCode(one, email) {
    await toDetails(one, email);
    await fillDetails(one);
    await one.button("تأكيد", "Confirm").click();
    await one.title("تأكيد الحساب", "Verify your account");
  }

  /** A new address, without its short National Address. */
  async function fillAddress({ page, t }) {
    const field = name => page.locator(`main [name="${name}"]`), city = page.getByLabel(t("المدينة", "City"), { exact: true });
    for (const [name, value] of [["firstName", "اسم"], ["lastName", "تجريبي"], ["postalCode", "12345"], ["phone", "501234567"], ["fullAddress", "شارع تجريبي"]]) await field(name).fill(value);
    await city.fill(t("الرياض", "Riyadh"));
    await city.press("Tab");
    await field("region").selectOption("riyadh");
    await field("buildingType").selectOption("villa");
    return { short: field("shortAddress"), label: page.locator('main label[for$="shortAddress"]') };
  }

  const shoppers = sizes.map(([lang, width]) => () => step(`shopper ${lang} ${width}`, async open => {
    const email = `look-${lang}-${width}@example.test`, one = await open("/register", lang, width), { page, t, button, link, title, alert, ask, healthy } = one;
    await title("مرحبًا بعودتك !", "Welcome back!");
    await healthy("W016", "W016");
    await button("استمرار", "Continue").click();
    await until("an empty email is marked", () => wrong(page), ["email"]);
    await until("and has the keyboard", () => focused(page), "email");
    await page.fill("#email", email);
    await button("استمرار", "Continue").click();
    await title("ابدأ رحلتــــك مــــع التجــــارة الإلكترونيــــة", "Start your e-commerce journey");
    await healthy("W017", "W017");
    await button("تابع كعميل", "Continue as a shopper").click();
    await title("أنشئ حسابك", "Create your account");
    await healthy("W018", "W018");
    await button("تأكيد", "Confirm").click();
    await until("what is missing is marked", () => wrong(page), ["country", "fullName", "password"]);
    await until("the first of them has the keyboard", () => focused(page), "fullName");
    await healthy("W018-missing");
    await fillDetails(one);
    for (const [id, value] of [["birthDate", "1990"], ["birth-month", "٥"], ["birth-day", "17"]]) await page.fill("#" + id, value);
    await button("تأكيد", "Confirm").click();
    await title("تأكيد الحساب", "Verify your account");
    await healthy("W018-code");
    const { code } = await box.mail(email);
    await page.fill("#code", code === "00000000" ? "11111111" : "00000000");
    await button("تأكيد", "Confirm").click();
    await until("a wrong code says so", async () => (await alert.innerText()).trim(), t("هذا الرمز غير صحيح أو انتهت مدته. راجع آخر رسالة وصلتك، أو اطلب رمزًا جديدًا.", "This code is wrong or has ended. Look at the newest mail, or ask for a new code."));
    await healthy("W018-code-wrong");
    await page.fill("#code", code);
    await button("تأكيد", "Confirm").click();
    await page.waitForURL(origin + "/register/address");
    const { profile } = await ask("/api/account/profile");
    assert.deepEqual([profile.fullName, profile.country, profile.language, profile.birthDate, profile.email], [t("اسم تجريبي", "Sample Name"), "SA", lang, "1990-05-17", email]);

    await title("حدد وجهة التسليم", "Choose the delivery address");
    await healthy("W019", "W019");
    if (lang === "ar") {
      const { short, label } = await fillAddress(one);
      assert.equal(await label.innerText(), "العنوان الوطني المختصر (اختياري)");
      await short.fill("abcd ١٢٣٤");
      await button("تأكيد", "Confirm").click();
    } else await link("تخطي", "Skip").click();
    await page.waitForURL(origin + "/register/interests");
    assert.deepEqual((await ask("/api/account/addresses")).addresses.map(one => [one.isDefault, one.shortAddress]), lang === "ar" ? [[true, "ABCD1234"]] : []);

    await title("ما هو تخصصك", "What are you interested in?");
    await healthy("W020", "W020");
    const options = page.locator("main label:has(input)"), hint = page.locator("#interests-hint");
    assert.equal(await options.count(), 7);
    await options.nth(0).click();
    await button("تأكيد", "Confirm").click();
    await until("fewer than three are not saved", () => hint.innerText(), t("اختر 3 خيارات، أو اضغط تخطي.", "Choose 3 options, or skip."));
    for (const at of [2, 4, 6]) await options.nth(at).click();
    await until("a fourth is not taken", () => hint.innerText(), t("اخترت 3 خيارات. أزل واحدًا لتختار غيره.", "You chose 3 options. Remove one to choose another."));
    assert.equal(await page.locator("main input:checked").count(), 3);
    await healthy("W020-full");
    if (lang === "ar") await button("تأكيد", "Confirm").click(); else await link("تخطي", "Skip").click();
    await page.waitForURL(origin + "/register/done");
    assert.deepEqual((await ask("/api/account/profile")).profile.interests?.toSorted() ?? null, lang === "ar" ? ["beauty", "electronics", "home"] : null);

    await title("أنت جاهز تمامًا !", "You are all set!");
    await healthy("W021", "W021");
    await link("ابدأ التسوق", "Start shopping").click();
    await page.waitForURL(origin + "/search");
  }));

  const businesses = sizes.map(([lang, width]) => () => step(`business ${lang} ${width}`, async open => {
    const email = `business-${lang}-${width}@example.test`, kind = lang === "ar" ? "vendor" : "supplier";
    const { page, t, button, title, ask, healthy } = await open("/vendor/register/account?kind=" + kind, lang, width);
    await title("ابدأ رحلتك كتاجر", "Start your journey as a supplier");
    await healthy("V003", "V003");
    await button("استمرار", "Continue").click();
    await until("what is missing is marked", () => wrong(page), ["email", "fullName", "password", "phone"]);
    await until("the first of them has the keyboard", () => focused(page), "email");
    await healthy("V003-missing");
    for (const [id, value] of [["email", email], ["fullName", "Sample Owner"], ["phone", "٠٥٠١٢٣٤٥٦٧"], ["password", password]]) await page.fill("#" + id, value);
    await button("استمرار", "Continue").click();
    await title("تأكيد الحساب", "Verify your account");
    await healthy("V004", "V004");
    await page.fill("#code", (await box.mail(email)).code);
    await button("تأكيد واستمرار", "Confirm and continue").click();
    // The page after it belongs to another part of the plan and may not be there yet.
    await page.waitForURL(origin + "/vendor/register/activity");
    const { id, kind: saved, status, steps } = await ask("/api/applications");
    assert.deepEqual([saved, status, steps.person], [kind, "draft", { fullName: "Sample Owner", phone: "+966501234567", language: lang }]);

    // Signed in by now: the same page asks only for the application, and another kind changes it.
    await page.goto(origin + "/vendor/register/account?kind=factory", { waitUntil: "networkidle" });
    await settle(page);
    await title("ابدأ رحلتك كمصنع", "Start your journey as a factory");
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main input, main select")].map(e => [e.id, e.value])), [["fullName", "Sample Owner"], ["phone", "501234567"], ["language", lang]]);
    await page.fill("#phone", "555555555");
    await button("استمرار", "Continue").click();
    await page.waitForURL(origin + "/vendor/register/activity");
    const now = await ask("/api/applications");
    assert.deepEqual([now.id, now.kind, now.steps.person.phone], [id, "factory", "+966555555555"]);
  }));

  await together([...shoppers, ...businesses,
    () => step("an investor takes the email along", async open => {
      const { page, button, link, title } = await open("/register");
      await page.fill("#email", "investor@example.test");
      await button("", "Continue").click();
      await link("", "Continue as an investor").click();
      await page.waitForURL(origin + "/vendor/register/account?kind=investor");
      await title("", "Start your journey as an investor");
      await until("the email", () => page.inputValue("#email"), "investor@example.test");
      assert.equal(await page.evaluate(() => sessionStorage.getItem("souqak.register.email")), null, "it is not kept");
    }),
    () => step("back, forward and a new start", async open => {
      const one = await open("/register"), { page, title } = one;
      await toDetails(one, "back@example.test");
      await page.fill("#fullName", "Sample Name");
      await page.goBack();
      await title("", "Start your e-commerce journey");
      await page.goBack();
      await until("the email is still there", () => page.inputValue("#email"), "back@example.test");
      await page.goForward();
      await page.goForward();
      await until("and so is the name", () => page.inputValue("#fullName"), "Sample Name");
      await page.reload({ waitUntil: "networkidle" });
      await until("a new start has no email", () => page.inputValue("#email"), "");
      await page.goBack();
      await until("and no later step", () => page.locator("#email").isVisible(), true);
      assert.deepEqual(one.errors, []);
    }),
    () => step("typing, changing and pasting the code", async open => {
      const one = await open("/register"), { page, button } = one, input = page.locator("#code");
      await toCode(one, "typing@example.test");
      await input.click();
      await page.keyboard.type("١٢٣4");
      await until("Arabic digits are digits", () => shownCode(page), ["1", "2", "3", "4", "", "", "", ""]);
      const { width } = await input.boundingBox();
      await input.click({ position: { x: width / 8 * 1.5, y: 20 } });
      await page.keyboard.type("9");
      await until("a pressed box takes the new digit", () => shownCode(page), ["1", "9", "3", "4", "", "", "", ""]);
      await page.keyboard.press("End");
      await page.keyboard.press("Backspace");
      await until("the last one goes away", () => shownCode(page), ["1", "9", "3", "", "", "", "", ""]);
      await button("", "Confirm").click();
      await until("a short code is not sent", () => page.locator("#code-error").innerText(), "Enter all 8 digits.");
      await input.evaluate(field => {
        const data = new DataTransfer();
        data.setData("text/plain", "Your code from 2026 is 12345678. It works for 60 minutes.");
        field.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      });
      await until("a pasted mail gives its code", () => shownCode(page), [..."12345678"]);
      assert.deepEqual(one.errors, []);
    }),
    () => step("a double press sends one mail", async open => {
      const one = await open("/register"), { page, button, title } = one;
      let asked = 0;
      page.on("request", request => { if (request.method() === "POST" && request.url().endsWith("/api/account/register")) asked++; });
      await toDetails(one, "double@example.test");
      await fillDetails(one);
      await button("", "Confirm").dblclick();
      await title("", "Verify your account");
      await box.mail("double@example.test");
      await page.waitForTimeout(500);
      assert.deepEqual([asked, box.count("double@example.test")], [1, 1]);
    }),
    () => step("a lost answer to the code", async open => {
      const one = await open("/register"), { page, button } = one;
      await toCode(one, "lost@example.test");
      await page.route("**/api/account/register/confirm", async route => { await route.fetch(); await route.abort(); });
      await page.fill("#code", (await box.mail("lost@example.test")).code);
      await button("", "Confirm").click();
      await page.waitForURL(origin + "/register/address");
    }),
    () => step("the account is open and the details are not saved", async open => {
      const one = await open("/register", "en", 390), { page, button, title, alert, healthy, ask } = one;
      await toCode(one, "unsaved@example.test");
      const refuse = route => route.fulfill({ status: 409, contentType: "application/json", body: '{"error":"other_account"}' });
      await page.route("**/api/account/profile", refuse);
      await page.fill("#code", (await box.mail("unsaved@example.test")).code);
      await button("", "Confirm").click();
      await title("", "Your account is ready");
      await until("it says why", async () => (await alert.innerText()).trim(), "Another account is signed in on this browser now. Nothing was saved.");
      await healthy("W018-unsaved");
      await page.unroute("**/api/account/profile", refuse);
      await button("", "Save again").click();
      await page.waitForURL(origin + "/register/address");
      assert.equal((await ask("/api/account/profile")).profile.fullName, "Sample Name");
    }),
    () => step("an address that has an account", async open => {
      const one = await open("/register"), { page, button, alert } = one, { email } = people.shopper;
      await toCode(one, email);
      await page.waitForTimeout(700);
      assert.equal(box.count(email), 0, "no mail goes out");
      assert.doesNotMatch(await page.locator("main").innerText(), /is taken|already exists|already registered/i);
      await page.fill("#code", "12345678");
      await button("", "Confirm").click();
      await until("the answer is that of any wrong code", async () => (await alert.innerText()).startsWith("This code is wrong or has ended."), true);
    }),
    () => step("too many mails", async open => {
      const email = "many@example.test", one = await open("/register"), { button, alert } = one;
      for (let n = 0; n < 3; n++) assert.equal((await post("/api/account/register", { email, password })).status, 200);
      await toDetails(one, email);
      await fillDetails(one);
      await button("", "Confirm").click();
      await until("it says how long", async () => /^Too many tries\. Wait \d+ minutes, then try again\.$/.test((await alert.innerText()).trim()), true);
    }),
    () => step("who may open which page", async open => {
      const { page } = await open("/sign-in");
      for (const path of ["/register/address", "/register/interests", "/register/done"]) {
        await page.goto(origin + path);
        assert.equal(page.url(), `${origin}/sign-in?next=${path}`);
      }
      await settle(page);
      await page.fill("#email", people.applicantChecking.email);
      await page.fill("#password", people.applicantChecking.password);
      await page.press("#password", "Enter");
      await page.waitForURL(origin + "/register/done");
      await page.goto(origin + "/register");
      assert.equal(page.url(), origin + "/", "who has an account makes no second one");
      // This person's application is with the staff.
      await page.goto(origin + "/vendor/register/account");
      assert.equal(page.url(), origin + "/vendor/start");
    }),
  ]);

  // These three change the server for everybody, so nothing else runs beside them.
  await step("every address needs its short one", async open => {
    const email = "needed@example.test", one = await open("/register", "en", 390), { page, button, healthy, ask } = one, sent = [];
    page.on("request", request => { if (request.method() === "POST" && request.url() === origin + "/api/account/addresses") sent.push(request.postDataJSON().address.shortAddress); });
    await toCode(one, email);
    await page.fill("#code", (await box.mail(email)).code);
    process.env.SOUQAK_NATIONAL_ADDRESS_REQUIRED = "1";
    try {
      await button("", "Confirm").click();
      await page.waitForURL(origin + "/register/address");
      await settle(page);
      const { short, label } = await fillAddress(one);
      assert.equal(await label.innerText(), "Short National Address", "it is not called optional");
      await button("", "Confirm").click();
      await page.getByText("Enter the short National Address.").waitFor();
      assert.deepEqual([await short.getAttribute("aria-invalid"), await short.evaluate(field => field === document.activeElement), sent], ["true", true, []], "said at the field, and nothing is sent");
      await healthy("W019-short-needed");
      await short.fill("ABCD1234");
      await button("", "Confirm").click();
      await page.waitForURL(origin + "/register/interests");
      assert.deepEqual([sent, (await ask("/api/account/addresses")).addresses.map(one => one.shortAddress)], [["ABCD1234"], ["ABCD1234"]]);
    } finally { delete process.env.SOUQAK_NATIONAL_ADDRESS_REQUIRED; }
  });
  await step("no mail can go out", async open => {
    const one = await open("/register"), { page, button, title, alert } = one;
    await toDetails(one, "no-mail@example.test");
    await fillDetails(one);
    box.takes = false;
    try {
      await button("", "Confirm").click();
      await until("it says so", async () => (await alert.innerText()).startsWith("We cannot send mail right now"), true);
    } finally { box.takes = true; }
    assert.deepEqual([await page.inputValue("#fullName"), await page.inputValue("#password")], ["Sample Name", password], "nothing typed is lost");
    await button("", "Confirm").click();
    await title("", "Verify your account");
  });
  await step("registering is closed", async open => {
    const one = await open("/register"), { button, alert } = one;
    await toDetails(one, "closed@example.test");
    await fillDetails(one);
    process.env.SOUQAK_REGISTRATION = "";
    try {
      await button("", "Confirm").click();
      await until("in the middle", async () => (await alert.innerText()).trim(), "Creating an account is not available here yet.");
      for (const [path, words] of [["/register", "Creating an account is not available here yet."], ["/vendor/register/account", "Registering a business is not available here yet."]]) {
        const closed = await open(path, "en", 390);
        assert.equal((await closed.alert.innerText()).trim(), words);
        assert.ok(await closed.button("", "Continue").isDisabled());
        await closed.healthy("closed" + path.replaceAll("/", "-"));
      }
    } finally { process.env.SOUQAK_REGISTRATION = "1"; }
  });

  await finish();
  box.close();
}
