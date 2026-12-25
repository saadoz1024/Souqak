// The sign-in page without a browser: how it is drawn, what it says, and where it goes afterwards.
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { nextPage, signIn, signInWords, signOut, type SignInAnswer } from "../lib/sign-in.ts";
import { component } from "./fixtures/draw.ts";

const { SignIn } = await component("store/sign-in");
const { AccountButton } = await component("store/account");
const { AccountMenu } = await component("store/account-menu");
const draw = (part: unknown, props: object) => renderToStaticMarkup(createElement(part as never, props));
const page = (lang: "ar" | "en", more = {}) => draw(SignIn, { lang, next: "/", open: true, ...more });
const arabic = /[\u0600-\u06ff]/;

test("both languages show the approved words, without the choices that wait for the owner", () => {
  for (const [lang, words] of [
    ["ar", ["مرحبًا بعودتك !", "البريد الإلكتروني", "أدخل بريدك الإلكتروني", "كلمة المرور", "نسيت كلمة المرور ؟", "تسجيل الدخول", "لم يكن لديك حساب؟", "اكتب البريد وكلمة المرور أولًا."]],
    ["en", ["Welcome back!", "Email", "Enter your email", "Password", "Forgot password?", "Sign in", "No account yet?", "Enter your email and password first."]],
  ] as const) {
    const html = page(lang);
    for (const word of words) assert.ok(html.includes(word), `${lang}: ${word}`);
    assert.doesNotMatch(html, /Google|Apple|Remember|جوجل|آبل|تذكرني|MISSING-/);
    assert.match(html, /<form[^>]* method="post"/, "a password never goes into the address");
    assert.match(html, /<input[^>]*type="password"[^>]*autoComplete="current-password"/i);
    assert.match(html, /<button type="submit"[^>]* disabled=""/);
    assert.ok(!html.includes("aria-invalid"));
    if (lang === "en") assert.doesNotMatch(html, arabic);
  }
});

test("a refusal marks the field and never says which part was wrong", () => {
  const refused = { answer: { kind: "refused" } };
  assert.match(page("en", refused), /aria-invalid="true" aria-describedby="sign-in-answer"/);
  assert.ok(page("en", refused).includes("Wrong email or password. Try again."));
  assert.ok(page("ar", refused).includes("البريد الإلكتروني أو كلمة المرور غير صحيحة. حاول مرة أخرى."));
  assert.ok(!page("en", { answer: { kind: "failed" } }).includes("aria-invalid"), "a broken connection is not a wrong password");
});

test("without accounts the button stays off and says why", () => {
  assert.ok(page("en", { open: false }).includes("Signing in is not available here yet."));
});

test("after too many tries the button waits as well", () => {
  assert.match(page("en", { answer: { kind: "wait", ms: 5000 } }), /<button type="submit"[^>]* disabled=""/);
});

test("every answer has its own words in both languages", () => {
  const answers: SignInAnswer[] = [{ kind: "refused" }, { kind: "wait", ms: 41_200 }, { kind: "code" }, { kind: "closed" }, { kind: "failed" }];
  for (const lang of ["ar", "en"] as const) {
    const texts = answers.map(answer => signInWords(answer, lang));
    assert.equal(new Set(texts).size, answers.length);
    for (const text of texts) assert.equal(arabic.test(text), lang === "ar", text);
  }
  assert.equal(signInWords({ kind: "wait", ms: 41_200 }, "en"), "Too many tries. Wait 42 seconds, then try again.");
  assert.match(signInWords({ kind: "wait", ms: 41_200 }, "ar"), /انتظر 42 ثانية/);
});

test("answers of the server become the right message", async () => {
  const said = (status: number, body: unknown) => signIn("a@example.test", "x", async () => Response.json(body, { status }));
  assert.deepEqual(await said(200, { result: { next: "done" } }), { kind: "done" });
  assert.deepEqual(await said(200, { result: { next: "code" } }), { kind: "code" });
  assert.deepEqual(await said(200, {}), { kind: "failed" }, "an answer that we do not know is not a success");
  assert.deepEqual(await said(401, { error: "refused" }), { kind: "refused" });
  assert.deepEqual(await said(429, { error: "too_many", retryAfterMs: 5000 }), { kind: "wait", ms: 5000 });
  assert.deepEqual(await said(404, { error: "missing" }), { kind: "closed" });
  assert.deepEqual(await said(503, { error: "unavailable" }), { kind: "failed" });
  assert.deepEqual(await signIn("a", "b", async () => new Response("<html>")), { kind: "failed" });
  assert.deepEqual(await signIn("a", "b", async () => { throw TypeError("offline"); }), { kind: "failed" });
  assert.equal(await signOut(async () => { throw TypeError("offline"); }), false);
  assert.equal(await signOut(async () => Response.json({}, { status: 503 })), false);
});

test("after signing in only pages of this app open", () => {
  for (const good of ["/", "/search?q=a+b&page=2", "/#basket", "/product/x"]) assert.equal(nextPage(good), good);
  for (const bad of [undefined, ["/a", "/b"], "", "search", "//evil.example", "/\\evil.example", "/\t/evil.example", "/.//evil.example",
    "https://evil.example", "javascript:alert(1)", "/%2F/example.com", "/%5Cexample.com", "/%73ign-in", "/%", "/sign-in", "/sign-in?next=/sign-in", "/api/account/sign-out"])
    assert.equal(nextPage(bad), "/", String(bad));
});

test("the header offers to sign in, or to sign out, or says that accounts are closed", () => {
  const button = (visitor: string, lang = "en") => draw(AccountButton, { lang, visitor, here: "/search?q=a&page=2" });
  assert.match(button("out"), /^<a [^>]*href="\/sign-in\?next=%2Fsearch%3Fq%3Da%26page%3D2" aria-label="Sign in"/);
  const menu = (lang: string) => draw(AccountMenu, { lang, owner: null, close: () => {} });
  assert.ok(menu("en").includes("Sign out") && button("in").includes('aria-expanded="false"') && !button("in").includes("/sign-in"));
  assert.ok(menu("ar").includes("تسجيل الخروج"));
  assert.match(button("closed"), /disabled=""/);
  assert.doesNotMatch(button("in") + button("out") + button("closed"), /MISSING-|[\u0600-\u06ff]/);
});
