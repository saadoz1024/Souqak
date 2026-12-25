// Registering, recovering a password and the first profile without a browser: what is sent, what is made of every
// answer, and what happens when an answer is lost on the way.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  applyAs, askRecovery, askRegistration, birthDate, changePassword, closedRules, countryName, emailFits, fieldWords, folded, interestWords,
  namedCountries, onlyDigits, openAccount, problemWords, recoveryCode, saudiPhone, saveDetails, shortCode, waitWords, whoIsIn, type Doing, type Problem,
} from "../lib/register.ts";
import { kinds } from "../lib/server/applications.ts";
import { leastPassword, normalizeEmail } from "../lib/server/auth.ts";
import { saudiMobile } from "../lib/server/own-records.ts";
import { countries, interests, validateProfile } from "../lib/server/profile.ts";
import { component } from "./fixtures/draw.ts";

const arabic = /[\u0600-\u06ff]/;
const ok = (result: unknown) => ({ status: 200, body: { result } });
const no = (status: number, error: string, more = {}) => ({ status, body: { error, ...more } });
const lost = null;

/** A server that gives these answers in this order, and remembers what it was asked. */
function server(...answers: ({ status: number; body: unknown } | null)[]) {
  const asked: { path: string; body: any; account: string | null }[] = [];
  const send = async (path: string, init: RequestInit = {}) => {
    asked.push({ path, body: init.body ? JSON.parse(String(init.body)) : undefined, account: new Headers(init.headers).get("X-Souqak-Account") });
    assert.ok(answers.length, `an answer for ${path}`);
    const next = answers.shift();
    if (!next) throw new TypeError("fetch failed");
    return Response.json(next.body, { status: next.status });
  };
  return { send, asked, left: answers };
}

test("asking for an account sends the address and the password once, and keeps the ticket", async () => {
  const one = server(ok({ next: "confirm", ticket: "t1" }));
  assert.deepEqual(await askRegistration(" new@example.test ", "a long password", one.send), { ticket: "t1" });
  assert.deepEqual(one.asked, [{ path: "/api/account/register", body: { email: "new@example.test", password: "a long password" }, account: null }]);
  assert.deepEqual(await askRegistration("a@example.test", "x", server(ok({ next: "confirm" })).send), { ticket: null });
});

test("every refusal becomes one problem, and an answer that is not ours is never a success", async () => {
  const said = async (answer: Parameters<typeof server>[0]) => (await askRegistration("a@example.test", "x", server(answer).send) as { problem: Problem }).problem;
  assert.deepEqual(await said(no(400, "invalid", { fields: { email: "invalid" } })), { code: "invalid", fields: { email: "invalid" } });
  assert.deepEqual(await said(no(429, "too_many", { retryAfterMs: 90_000 })), { code: "too_many", ms: 90_000 });
  assert.deepEqual(await said(no(429, "too_many")), { code: "too_many", ms: 60_000 });
  assert.deepEqual(await said(no(503, "registration_closed")), { code: "closed" });
  assert.deepEqual(await said(no(404, "missing")), { code: "closed" });
  assert.deepEqual(await said(no(503, "mail_unavailable")), { code: "no_mail" });
  assert.deepEqual(await said(no(503, "unavailable")), { code: "failed" });
  assert.deepEqual(await said(no(503, "unconfirmed")), { code: "lost" });
  assert.deepEqual(await said(no(502, "bad gateway")), { code: "lost" });
  assert.deepEqual(await said(lost), { code: "lost" });
  assert.deepEqual(await said(ok({ next: "elsewhere" })), { code: "failed" });
  assert.deepEqual(await said(ok(null)), { code: "failed" });
});

const typed = { email: "new@example.test", password: "a long password", code: "12345678", ticket: "t1" };

test("a right code opens the account and signs in to it", async () => {
  const one = server(ok({ next: "sign-in" }), ok({ next: "done" }), ok({ accountId: "a1" }));
  assert.deepEqual(await openAccount(typed, one.send), { accountId: "a1" });
  assert.deepEqual(one.asked.map(({ path, body }) => [path, body]), [
    ["/api/account/register/confirm", { code: "12345678", password: "a long password", ticket: "t1" }],
    ["/api/account/sign-in", { email: "new@example.test", password: "a long password" }],
    ["/api/account", undefined],
  ]);
  const long = server(ok({ next: "sign-in" }), ok({ next: "done" }), ok({ accountId: "a1" }));
  await openAccount({ ...typed, ticket: null }, long.send);
  assert.ok(!("ticket" in long.asked[0].body), "without short codes the server refuses a ticket");
});

test("a wrong code never tries to sign in", async () => {
  const one = server(no(401, "refused"));
  assert.deepEqual(await openAccount(typed, one.send), { problem: { code: "refused" } });
  assert.equal(one.asked.length, 1);
});

test("after a lost confirmation signing in shows whether it worked", async () => {
  assert.deepEqual(await openAccount(typed, server(lost, ok({ next: "done" }), ok({ accountId: "a1" })).send), { accountId: "a1" });
  assert.deepEqual(await openAccount(typed, server(lost, no(401, "refused")).send), { problem: { code: "lost" } });
});

test("a confirmed account whose sign-in failed says so, instead of asking for the used code again", async () => {
  assert.deepEqual(await openAccount(typed, server(ok({ next: "sign-in" }), lost).send), { problem: { code: "signed_out" } });
  assert.deepEqual(await openAccount(typed, server(ok({ next: "sign-in" }), no(429, "too_many", { retryAfterMs: 5000 })).send),
    { problem: { code: "too_many", ms: 5000 } });
  assert.deepEqual(await openAccount(typed, server(ok({ next: "sign-in" }), ok({ next: "done" }), lost).send), { accountId: "" });
});

test("recovery: the mail is asked for once, and a lost change of password is looked up", async () => {
  const mail = server(ok({ next: "reset" }));
  assert.deepEqual(await askRecovery(" a@example.test", mail.send), { sent: true });
  assert.deepEqual(mail.asked[0].body, { email: "a@example.test" });
  const change = { email: "a@example.test", code: "c".repeat(64), password: "another password" };
  const done = server(ok({ next: "sign-in" }));
  assert.deepEqual(await changePassword(change, done.send), { changed: true });
  assert.deepEqual(done.asked, [{ path: "/api/account/recovery/reset", body: { code: change.code, password: change.password }, account: null }]);
  assert.deepEqual(await changePassword(change, server(lost, ok({ next: "code" })).send), { changed: true });
  assert.deepEqual(await changePassword(change, server(lost, no(401, "refused")).send), { problem: { code: "lost" } });
  const refused = server(no(401, "refused"));
  assert.deepEqual(await changePassword(change, refused.send), { problem: { code: "refused" } });
  assert.equal(refused.asked.length, 1);
});

test("who is signed in: a number or nobody", async () => {
  assert.equal(await whoIsIn(server(ok({ accountId: "a1", businesses: [], staff: [] })).send), "a1");
  assert.equal(await whoIsIn(server(no(401, "signed_out")).send), null);
  assert.equal(await whoIsIn(server(lost).send), null);
});

const empty = { revision: "1", fullName: null, country: null, language: null, birthDate: null, phone: null, email: null, interests: null, since: null };
const details = { fullName: "  Sara   Ali ", country: "SA", language: "ar" as const };
const filled = { ...empty, revision: "2", fullName: "Sara Ali", country: "SA", language: "ar" as const };

test("the first profile is saved once, for the account that the page was opened for", async () => {
  const one = server(ok({ profile: empty }), ok({ profile: filled }));
  assert.deepEqual(await saveDetails("a1", details, one.send), { profile: filled });
  assert.deepEqual(one.asked.map(({ account }) => account), ["a1", "a1"]);
  assert.deepEqual(one.asked[1].body, { revision: "1", profile: details });
});

test("a lost answer is looked up first: what was saved is not written again", async () => {
  const kept = server(ok({ profile: empty }), lost, ok({ profile: filled }));
  assert.deepEqual(await saveDetails("a1", details, kept.send), { profile: filled });
  assert.equal(kept.asked.filter(({ body }) => body).length, 1);
  const again = server(ok({ profile: empty }), lost, ok({ profile: { ...empty, revision: "5" } }), ok({ profile: filled }));
  assert.deepEqual(await saveDetails("a1", details, again.send), { profile: filled });
  assert.equal(again.asked[3].body.revision, "5", "with the version that is there now");
});

test("an old version is read again, and a refusal stops at once", async () => {
  const stale = server(ok({ profile: empty }), no(409, "stale", { revision: "3" }), ok({ profile: { ...empty, revision: "3" } }), ok({ profile: filled }));
  assert.deepEqual(await saveDetails("a1", details, stale.send), { profile: filled });
  const other = server(ok({ profile: empty }), no(409, "other_account"));
  assert.deepEqual(await saveDetails("a1", details, other.send), { problem: { code: "other_account" } });
  assert.deepEqual(await saveDetails("a1", details, server(no(401, "signed_out")).send), { problem: { code: "signed_out" } });
  assert.deepEqual(await saveDetails("a1", details, server(lost).send), { problem: { code: "failed" } });
  const never = server(...Array.from({ length: 3 }, () => [ok({ profile: empty }), lost]).flat());
  assert.deepEqual(await saveDetails("a1", details, never.send), { problem: { code: "lost" } });
  assert.equal(never.left.length, 0);
});

test("the order of the three interests does not matter", async () => {
  const stored = { ...empty, interests: ["toys", "home", "beauty"] };
  const one = server(ok({ profile: stored }));
  await saveDetails("a1", { interests: ["beauty", "home", "toys"] }, one.send);
  assert.equal(one.asked.length, 1);
});

const person = { fullName: "Omar Ali", phone: "+966501234567", language: "en" as const };
const draft = { id: "p1", kind: "vendor", status: "draft", revision: "1", steps: {} };

test("a new application gets the person, and an older one of another kind is changed first", async () => {
  const done = { ...draft, revision: "2", steps: { person } };
  const fresh = server(ok(draft), ok(done));
  assert.deepEqual(await applyAs("a1", "vendor", person, fresh.send), { application: done });
  assert.deepEqual(fresh.asked, [
    { path: "/api/applications", body: { kind: "vendor" }, account: "a1" },
    { path: "/api/applications/p1", body: { action: "save", revision: "1", step: "person", value: person }, account: "a1" },
  ]);
  const investor = { ...draft, kind: "investor", revision: "2" };
  const changed = server(ok(draft), ok(investor), ok({ ...investor, revision: "3", steps: { person } }));
  await applyAs("a1", "investor", person, changed.send);
  assert.deepEqual(changed.asked.slice(1).map(({ body }) => [body.step, body.revision]), [["kind", "1"], ["person", "2"]]);
});

test("when staff asked for more, the person can change and the kind stays", async () => {
  const more = { ...draft, status: "more", steps: {} };
  const one = server(ok(more), ok({ ...more, revision: "2", steps: { person } }));
  await applyAs("a1", "factory", person, one.send);
  assert.deepEqual(one.asked.slice(1).map(({ body }) => body.step), ["person"]);
});

test("when nobody named a kind, an open application keeps its own", async () => {
  for (const kind of ["supplier", "factory", "investor"]) {
    const theirs = { ...draft, kind }, one = server(ok(theirs), ok({ ...theirs, revision: "2", steps: { person } }));
    await applyAs("a1", "vendor", person, one.send, false);
    assert.deepEqual(one.asked.slice(1).map(({ body }) => body.step), ["person"], kind);
  }
});

test("an application that was sent already is left alone", async () => {
  const sent = { ...draft, status: "submitted", steps: { person } };
  const one = server(ok(sent));
  assert.deepEqual(await applyAs("a1", "supplier", person, one.send), { application: sent });
  assert.equal(one.asked.length, 1);
});

test("a lost answer to the person's step is looked up with the same start", async () => {
  const done = { ...draft, revision: "2", steps: { person } };
  const one = server(ok(draft), lost, ok(done));
  assert.deepEqual(await applyAs("a1", "vendor", person, one.send), { application: done });
  const wrong = server(ok(draft), no(400, "invalid", { fields: { phone: "invalid" } }));
  assert.deepEqual(await applyAs("a1", "vendor", person, wrong.send), { problem: { code: "invalid", fields: { phone: "invalid" } } });
});

test("codes and numbers can be typed with Arabic digits or pasted with the words around them", () => {
  assert.equal(onlyDigits("١٢٣-٤٥٦ ۷۸"), "12345678");
  assert.equal(shortCode("The code works for 15 minutes:\n\n١٢٣٤٥٦٧٨\n", 8), "12345678");
  assert.equal(shortCode("1234 5678 9", 8), "12345678");
  assert.equal(shortCode("123", 8), "123");
  const code = "0123456789abcdef".repeat(4);
  for (const text of [code, ` ${code}\n`, code.toUpperCase(), `Your code:\n\n${code}\n\nIt works once.`, code.slice(0, 40) + "\r\n" + code.slice(40), "\u200f" + code])
    assert.equal(recoveryCode(text), code, JSON.stringify(text));
  for (const text of ["", "12345678", code.slice(1), code + "0", code.replace("a", "g")]) assert.equal(recoveryCode(text), "", text);
});

test("what the page lets through, the server reads the same way", () => {
  for (const email of ["a@example.test", " A.b+c@Example.co ", "a@b", "a b@example.test", "سارة@example.test", "@example.test", "x".repeat(250) + "@example.test"])
    assert.equal(emailFits(email), normalizeEmail(email) !== "", email);
  for (const phone of ["50 123 4567", "0501234567", "+966 50 123 4567", "00966501234567", "٠٥٠١٢٣٤٥٦٧", "401234567", "50123456", ""])
    assert.equal(saudiPhone(phone), saudiMobile(phone) ?? "", phone);
  assert.deepEqual(Object.keys(interestWords).sort(), [...interests].sort());
  assert.equal(closedRules.passwordLength, leastPassword({}));
  assert.deepEqual([...kinds], ["vendor", "supplier", "factory", "investor"]);
});

test("a birth date is a real day, or nothing at all", () => {
  assert.equal(birthDate("", "", ""), null);
  assert.equal(birthDate("1990", "5", "7"), "1990-05-07");
  const tomorrow = new Date(Date.now() + 86_400_000 + 3 * 3_600_000).toISOString().slice(0, 10).split("-") as [string, string, string];
  for (const [year, month, day] of [["1990", "2", "30"], ["1990", "", ""], ["90", "5", "7"], ["1899", "12", "31"], ["1990", "13", "1"], tomorrow]) {
    assert.equal(birthDate(year, month, day), undefined, [year, month, day].join());
    const typed = [year.padStart(4, "0"), month.padStart(2, "0"), day.padStart(2, "0")].join("-");
    assert.ok("errors" in validateProfile({ birthDate: typed }), typed);
  }
  assert.ok("fields" in validateProfile({ birthDate: "1990-05-07" }));
});

test("the list of countries starts with Saudi Arabia and is found by both languages", () => {
  for (const lang of ["ar", "en"] as const) {
    const list = namedCountries(countries, lang);
    assert.equal(list.length, countries.length);
    assert.equal(list[0].name, lang === "ar" ? "السعودية" : "Saudi Arabia");
    for (const { code, name } of list) assert.ok(name && name !== code, code);
    const found = (typed: string) => list.filter(({ words }) => words.includes(folded(typed))).map(({ code }) => code);
    for (const typed of ["المملكه العربيه", "saudi", "السعودية"]) assert.deepEqual(found(typed), ["SA"], typed);
    assert.deepEqual(found("اندونيسيا"), ["ID"]);
    assert.deepEqual(found(" CÔTE D’IVOIRE"), ["CI"]);
    assert.ok(found("الامارات").includes("AE"));
  }
  assert.equal(countryName("PS", "ar"), "فلسطين");
});

test("every problem has words in both languages for every step", () => {
  const problems: Problem[] = ["invalid", "refused", "too_many", "signed_out", "other_account", "denied", "stale", "closed", "no_mail", "lost", "failed"]
    .map(code => ({ code } as Problem));
  for (const doing of ["register", "code", "recovery", "reset", "profile", "application"] as Doing[]) for (const lang of ["ar", "en"] as const) {
    const texts = problems.map(problem => problemWords(problem, doing, lang));
    assert.equal(new Set(texts).size, problems.length, `${doing} ${lang}`);
    for (const text of texts) assert.equal(arabic.test(text), lang === "ar", text);
  }
  for (const [name, error] of [["email", "invalid"], ["password", "too_short"], ["password", "invalid"], ["again", "invalid"], ["phone", "invalid"],
    ["birthDate", "invalid"], ["code", "invalid"], ["country", "required"], ["fullName", "required"], ["fullName", "too_long"], ["fullName", "invalid"]]) {
    assert.match(fieldWords(name, error, "ar"), arabic);
    assert.doesNotMatch(fieldWords(name, error, "en"), arabic);
  }
  assert.match(fieldWords("password", "too_short", "en", 8), /at least 8 characters/);
  assert.match(fieldWords("password", "too_short", "ar", 8), /8 أحرف/);
  assert.match(fieldWords("password", "too_short", "ar"), /12 حرفًا/);
});

test("a wait is told in a unit that people use", () => {
  assert.deepEqual([400, 42_000, 100_000, 3_600_000, 7_200_000].map(ms => waitWords(ms, "en")), ["1 second", "42 seconds", "2 minutes", "60 minutes", "2 hours"]);
  assert.match(waitWords(42_000, "ar"), /42 ثانية/);
});

// The pages, drawn without a browser. The form of the address book has its own tests, so here a stand-in shows what it is given.
const react = import.meta.resolve("react");
registerHooks({ resolve: (name, context, next) => name === "./address-form" ? { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(
  `import { createElement } from ${JSON.stringify(react)}; export const AddressForm = props => createElement("form", { method: "post", "data-given": JSON.stringify(props) })`) } : next(name, context) });
const { Register, BusinessAccount, CodeStep, DeliveryAddress, Interests, AccountReady } = await component("store/register");
const rules = { open: true, passwordLength: 12, codeDigits: 8 };
const draw = (part: unknown, props: object) => renderToStaticMarkup(createElement(part as never, props));
const step = (lang: "ar" | "en", name?: string, more = {}) =>
  draw(Register, { lang, rules, countries, ...(name && { begin: { step: name, email: "new@example.test", password: "a long password" } }), ...more });

test("every step of registering has the approved words in both languages, and never writes into the address", () => {
  for (const [name, ar, en] of [
    [undefined, ["مرحبًا بعودتك !", "البريد الإلكتروني", "استمرار", "هل لديك حساب بالفعل؟"], ["Welcome back!", "Email", "Continue", "Already have an account?"]],
    ["kind", ["سجل كعميل", "تابع كبائع", "تابع كمستثمر"], ["Register as a shopper", "Continue as a seller", "Continue as an investor"]],
    ["details", ["أنشئ حسابك", "الاسم الكامل", "الدولة/المنطقة", "اللغة المفضلة", "تاريخ الميلاد", "كلمة المرور", "12 حرفًا على الأقل."],
      ["Create your account", "Full name", "Country/region", "Preferred language", "Date of birth", "Password", "At least 12 characters."]],
    ["code", ["تأكيد الحساب", "رمز التحقق من 8 أرقام", "قد يكون لديك حساب بالفعل"], ["Verify your account", "Code of 8 digits", "You may already have an account"]],
  ] as const) for (const [lang, words] of [["ar", ar], ["en", en]] as const) {
    const html = step(lang, name);
    for (const word of words) assert.ok(html.includes(word), `${lang} ${name}: ${word}`);
    assert.doesNotMatch(html, /MISSING-|Google|Apple|OTP/);
    assert.doesNotMatch(html, /<form(?![^>]* method="post")/, "a password never goes into the address");
    if (name) assert.match(html, name === "kind" ? /<bdi>1<\/bdi>/ : /<bdi>2<\/bdi>/);
    if (lang === "en") assert.doesNotMatch(html.replace("العربية", ""), arabic);
  }
});

test("no box is shown for a phone number that nothing could save", () => {
  assert.doesNotMatch(step("en", "details"), /type="tel"/);
});

test("the seller and the investor go to their own pages", () => {
  const html = step("en", "kind");
  assert.match(html, /href="\/vendor\/register"[^>]*>Continue as a seller/);
  assert.match(html, /href="\/vendor\/register\/account\?kind=investor"[^>]*>Continue as an investor/);
});

test("closed registering says so and stops at the first step", () => {
  const html = step("en", undefined, { rules: { ...rules, open: false } });
  assert.ok(html.includes("Creating an account is not available here yet."));
  assert.match(html, /<button type="submit" disabled=""/);
});

test("the code step says the same to everybody and takes the form that the server asks for", () => {
  const html = step("ar", "code");
  assert.match(html, /<input[^>]*id="code"[^>]*autoComplete="one-time-code"/i);
  assert.equal([...html.matchAll(/class="digit/g)].length, 8);
  assert.match(step("en", "code", { rules: { ...rules, codeDigits: null } }), /<textarea[^>]*id="code"/);
  const refused = draw(CodeStep, { lang: "en", digits: 8, email: "new@example.test", code: "1234", error: "invalid", trouble: "It did not work.", busy: false, sent: 1, moved: false, confirm: "Confirm" });
  assert.match(refused, /id="code"[^>]*aria-invalid="true" aria-describedby="code-error"/);
  assert.ok(refused.includes("Enter all 8 digits.") && refused.includes("It did not work."));
});

const business = (lang: "ar" | "en", more = {}) => draw(BusinessAccount, { lang, rules, kind: "vendor", ...more });

test("every kind of business has its own words, and its way back after signing in", () => {
  for (const [kind, ar, en] of [["vendor", "كتاجر", "a merchant"], ["supplier", "كمورّد", "a supplier"], ["factory", "كمصنع", "a factory"], ["investor", "كمستثمر", "an investor"]]) {
    assert.ok(business("ar", { kind }).includes("ابدأ رحلتك " + ar), kind);
    const html = business("en", { kind });
    assert.ok(html.includes("Start your journey as " + en), kind);
    assert.ok(html.includes(`href="/sign-in?next=%2Fvendor%2Fregister%2Faccount%3Fkind%3D${kind}"`), kind);
    assert.doesNotMatch(html.replace("العربية", ""), arabic);
  }
  const names = [...business("en").matchAll(/<(?:input|select)[^>]* id="(\w+)"/g)].map(match => match[1]);
  assert.deepEqual(names, ["email", "fullName", "phone", "language", "password"]);
  const code = business("ar", { begin: { step: "code", email: "new@example.test", password: "a long password" } });
  assert.ok(code.includes("تأكيد واستمرار") && code.includes("<bdi>3</bdi>"));
});

test("somebody who is signed in is asked for no email and no password, also while registering is closed", () => {
  const html = business("en", { owner: "a1", rules: { ...rules, open: false }, known: { fullName: "Sample Name", phone: "+966501234567", language: "ar" } });
  assert.doesNotMatch(html, /id="(?:email|password)"|disabled|not available/);
  assert.match(html, /id="fullName"[^>]*value="Sample Name"/);
  assert.match(html, /id="phone"[^>]*value="501234567"/);
  assert.match(html, /<option value="ar" selected="">/);
  const closed = business("en", { rules: { ...rules, open: false } });
  assert.ok(closed.includes("Registering a business is not available here yet."));
  assert.match(closed, /<button type="submit" disabled=""/);
});

// The pages of V003, V004 and W019 themselves, with stand-ins for Next and for what the server knows about the person.
const knows: { person: object | null; application: unknown; shortNeeded: boolean } = { person: { accountId: "a1" }, application: null, shortNeeded: false };
Object.assign(globalThis, { knows });
const standIns: Record<string, string> = {
  "next/headers": `export const cookies = async () => ({ get: () => ({ value: "en" }) }); export const headers = async () => new Headers();`,
  "next/navigation": `export const redirect = to => { throw new Error("redirect " + to); };`,
  "server/request": `export const accounts = async () => ({ who: { person: async () => knows.person } }), app = accounts;`,
  "server/addresses": `export const listAddresses = async () => ({ ok: true, value: { addresses: [] } }), shortAddressRequired = () => knows.shortNeeded;`,
  "server/registration": `export const registrationRules = async () => Response.json({ result: ${JSON.stringify(rules)} });`,
  "server/profile": `export const readProfile = async () => ({ ok: true, value: { profile: ${JSON.stringify(person)} } });`,
  "server/applications": `export { kinds } from ${JSON.stringify(import.meta.resolve("../lib/server/applications.ts"))};
    export const readApplication = async () => { if (knows.application === "unreadable") throw new Error("unavailable"); return { ok: true, value: knows.application }; };`,
};
registerHooks({ resolve(name, context, next) {
  if (!/\/register\/(account|address)\/page\.tsx$/.test(context.parentURL ?? "")) return next(name, context);
  const stand = Object.keys(standIns).find(one => name.endsWith(one));
  if (stand) return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(standIns[stand]!) };
  return next(name.startsWith(".") ? name + (name.includes("/components/") ? ".tsx" : ".ts") : name, context);
} });
const { default: AccountPage } = await import(new URL("../app/(store)/vendor/register/account/page.tsx", import.meta.url).href);
const { default: AddressPage } = await import(new URL("../app/(store)/register/address/page.tsx", import.meta.url).href);

/** Opens the page. `press` presses its button and gives back the application as the server has it then, and the page that comes next. `read` is what the page got to see of it. */
async function accountPage(query: Record<string, string>, application: any, read: unknown = application) {
  knows.application = read;
  const opened = await AccountPage({ searchParams: Promise.resolve(query) });
  let card: any;
  const html = renderToStaticMarkup(createElement(() => { const drawn = opened.type(opened.props); card = drawn.props.children; return drawn; }));
  const press = async () => {
    const { fetch } = globalThis;
    // As the database does it: starting again answers with the open application, unchanged, and a step is saved as it was sent.
    const send = async (_path: string, init: RequestInit) => {
      const { kind, step, value } = JSON.parse(String(init.body));
      application ??= { ...draft, kind, steps: {} };
      if (step === "kind") application.kind = value; else if (step) application.steps[step] = value;
      return Response.json({ result: application });
    };
    let next: unknown;
    try { next = await new Promise(done => { Object.assign(globalThis, { fetch: send, location: { assign: done } }); card.props.onSubmit(); }); }
    finally { globalThis.fetch = fetch; delete (globalThis as { location?: unknown }).location; }
    return { ...application, next };
  };
  return { html, press, props: opened.props };
}

test("opened without a kind in its address, the page goes on with an open application as what it is", async () => {
  for (const [kind, words] of [["supplier", "a supplier"], ["factory", "a factory"], ["investor", "an investor"]]) for (const status of ["draft", "more"]) {
    const { html, press } = await accountPage({}, { ...draft, kind, status, steps: { person: { ...person, fullName: "Sample Name" } } });
    assert.ok(html.includes("Start your journey as " + words) && html.includes('value="Sample Name"'), kind);
    assert.equal((await press()).kind, kind, status);
  }
  // Also when the application could not be read while the page was drawn.
  const kept = await (await accountPage({}, { ...draft, kind: "supplier", steps: {} }, "unreadable")).press();
  assert.deepEqual([kept.kind, kept.steps.person], ["supplier", person]);
});

test("a kind in the address counts more than an older start, and a first application without one is a merchant's", async () => {
  assert.equal((await (await accountPage({ kind: "factory" }, { ...draft, kind: "supplier", steps: { person } })).press()).kind, "factory");
  const first = await accountPage({}, null);
  assert.ok(first.html.includes("Start your journey as a merchant"));
  assert.equal((await first.press()).kind, "vendor");
});

test("once staff asked for more, the page speaks of the application's own kind, whatever the address names", async () => {
  for (const [kind, words] of [["vendor", "a merchant"], ["supplier", "a supplier"], ["factory", "a factory"], ["investor", "an investor"]]) for (const named of kinds) {
    const { html, press, props } = await accountPage({ kind: named }, { ...draft, kind, status: "more", steps: { person } });
    assert.ok(html.includes("Start your journey as " + words) && html.includes(`start your ${words!.split(" ")[1]} application`), `${kind}, named ${named}`);
    const kept = await press();
    assert.deepEqual([kept.kind, kept.next], [kind, "/vendor/register/activity"], named);
    // Signing in again names no kind either: another account keeps what its own application is.
    assert.ok(business("en", { ...props, owner: null }).includes('href="/sign-in?next=%2Fvendor%2Fregister%2Faccount"'), named);
  }
});

test("an application that the staff have leads to the page of its own kind, whatever the address names", async () => {
  for (const kind of kinds) {
    const sent = { ...draft, kind, status: "submitted", steps: { person } };
    await assert.rejects(accountPage({ kind: "vendor" }, sent), { message: `redirect /${kind}/start` });
    // Sent from somewhere else while this page was open.
    assert.equal((await (await accountPage({ kind: "vendor" }, sent, { ...sent, status: "draft" })).press()).next, `/${kind}/start`);
  }
  assert.equal((await (await accountPage({}, { ...draft, kind: "supplier", steps: {} })).press()).next, "/vendor/register/activity");
});

test("the way to sign in and back names a kind only when the address did", async () => {
  knows.person = null;
  for (const [query, back] of [[{}, ""], [{ kind: "supplier" }, "%3Fkind%3Dsupplier"], [{ kind: "boat" }, ""]] as const)
    assert.ok((await accountPage(query, null)).html.includes(`href="/sign-in?next=%2Fvendor%2Fregister%2Faccount${back}"`), JSON.stringify(query));
});

const { Recovery } = await component("store/recovery");
const recovery = (lang: "ar" | "en", name?: string, more = {}) =>
  draw(Recovery, { lang, rules, ...(name && { begin: { step: name, email: "me@example.test", code: "0123456789abcdef".repeat(4) } }), ...more });

test("every step of the recovery has the approved words in both languages", () => {
  for (const [name, ar, en] of [
    [undefined, ["نسيت كلمة المرور؟", "البريد الإلكتروني", "إرسال الرمز"], ["Forgot your password?", "Email", "Send the code"]],
    ["code", ["أدخل رمز <bdi>OTP</bdi>", "الرمز الذي وصلك بالبريد", "إعادة إرسال الرمز"], ["Enter the <bdi>OTP</bdi> code", "The code from the mail", "Send the code again"]],
    ["password", ["إنشاء كلمة مرور جديدة", "أعد الإدخال", "12 حرفًا على الأقل."], ["Create a new password", "Enter it again", "At least 12 characters."]],
    ["done", ["تم التغيير بنجاح", "سجل الدخول مرة أخرى"], ["Password changed", "Sign in again"]],
  ] as const) for (const [lang, words] of [["ar", ar], ["en", en]] as const) {
    const html = recovery(lang, name);
    for (const word of words) assert.ok(html.includes(word), `${lang} ${name}: ${word}`);
    assert.doesNotMatch(html, /<form(?![^>]* method="post")/, "a password never goes into the address");
    assert.doesNotMatch(html, /<bdi>\d<\/bdi>/, "these pages have no number of steps");
    if (lang === "en") assert.doesNotMatch(html.replace("العربية", ""), arabic);
  }
});

test("the long code of a recovery is one field, and without it nobody comes to the new password", () => {
  assert.match(recovery("en", "code"), /<textarea[^>]*id="code"[^>]*autoComplete="one-time-code"/i);
  assert.match(recovery("en", undefined, { begin: { step: "password", email: "me@example.test", code: "123456" } }), /<textarea[^>]*id="code"/);
  assert.match(recovery("en", undefined, { begin: { step: "password", email: "", code: "" } }), /id="email"/);
});

test("closed recovery says so and sends nothing", () => {
  const html = recovery("en", undefined, { rules: { ...rules, open: false } });
  assert.ok(html.includes("Recovering a password is not available here yet."));
  assert.match(html, /<button type="submit" disabled=""/);
});

test("the steps after the account have the approved words, and each can be left out", () => {
  for (const [part, props, ar, en] of [
    [DeliveryAddress, { owner: "a1", first: true, shortAddress: "optional" }, ["حدد وجهة التسليم", "تخطي"], ["Choose the delivery address", "Skip"]],
    [Interests, { owner: "a1", before: [] }, ["ما هو تخصصك", "اختر 3 خيارات", "تخطي", "تأكيد"], ["What are you interested in?", "Choose 3 options", "Skip", "Confirm"]],
    [AccountReady, {}, ["أنت جاهز تمامًا !", "ابدأ التسوق", "اذهب إلى الصفحة الرئيسية"], ["You are all set!", "Start shopping", "Go to the home page"]],
  ] as [unknown, object, string[], string[]][]) for (const [lang, words] of [["ar", ar], ["en", en]] as const) {
    const html = draw(part, { lang, ...props });
    for (const word of words) assert.ok(html.includes(word), `${lang}: ${word}`);
    assert.doesNotMatch(html, /MISSING-|<form(?![^>]* method="post")/);
    if (lang === "en") assert.doesNotMatch(html.replace("العربية", ""), arabic);
  }
});

test("the address form gets the account of the page, the way back to this step, and whether the short National Address is needed", async () => {
  for (const [needed, shortAddress] of [[false, "optional"], [true, "required"]] as const) {
    Object.assign(knows, { person: { accountId: "a1" }, shortNeeded: needed });
    const given = /data-given="([^"]+)"/.exec(renderToStaticMarkup(await AddressPage()))![1].replaceAll("&quot;", '"');
    assert.deepEqual(JSON.parse(given), { lang: "en", owner: "a1", here: "/register/address", first: true, button: "Confirm", shortAddress });
  }
});

test("the interests are those that the server knows, with the chosen ones ticked", () => {
  const html = draw(Interests, { lang: "en", owner: "a1", before: ["home", "toys", "beauty"] });
  assert.deepEqual([...html.matchAll(/<input type="checkbox" name="interests"[^>]*value="(\w+)"/g)].map(match => match[1]), [...interests]);
  assert.deepEqual([...html.matchAll(/<input[^>]*checked=""[^>]*value="(\w+)"/g)].map(match => match[1]).sort(), ["beauty", "home", "toys"]);
});
