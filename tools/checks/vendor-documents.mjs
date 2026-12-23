// The page where a vendor sends the documents, in a real browser.
//   node tools/app-local.mjs 3150 tools/checks/vendor-documents.mjs                          uploads closed, as in the real app
//   SOUQAK_TEST_UPLOADS=1 node tools/app-local.mjs 3150 tools/checks/vendor-documents.mjs    with the simulated storage
// SOUQAK_SHOTS=<folder> keeps pictures, and the approved V008 beside them. SOUQAK_STEPS=<pattern> runs only such cases.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { simulatedVirus } from "../../lib/server/simulated-file-store.ts";
import { pdf, png } from "../../tests/file-samples.ts";
import { reasons } from "../../tests/fixtures/vendor-applicants.mjs";
import { launch, openFrame, serve, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, wanted = new RegExp(process.env.SOUQAK_STEPS ?? "");
const widths = [1440, 1280, 1024, 768, 390, 360], address = "/vendor/documents";
const words = {
  title: ["رفع المستندات", "Upload documents"], send: ["إرسال الطلب", "Send request"], sent: ["تم إرسال طلبك", "Your request has been sent"],
  again: ["قدّم طلبًا جديدًا", "Apply again"], start: ["ابدأ طلبًا جديدًا", "Start a new application"], unfinished: ["أكمل التسجيل أولًا", "Finish registering first"],
  closed: ["إرسال المستندات غير متاح بعد", "Sending documents is not available yet"], remove: ["احذف", "Delete"], keep: ["أبقِه", "Keep"],
  retry: ["حاول مرة أخرى", "Try again"], failed: ["تعذّر تحميل مستنداتك", "Your documents did not load"],
};

export default async function check({ origin, people, uploads, applicants }) {
  if (out) mkdirSync(out, { recursive: true });
  await Promise.all([address, "/sign-in", "/api/account/sign-in", "/api/files/mine/application-document"].map(path => fetch(origin + path, { redirect: "manual" }).then(answer => answer.text())));
  const browser = await launch(), sessions = new Map(), failures = [], cases = [];
  let passed = 0;
  async function enter(name) {
    const context = await browser.newContext(), page = await context.newPage();
    await page.goto(origin + address);
    await page.waitForURL(url => url.pathname === "/sign-in" && url.search === "?next=%2Fvendor%2Fdocuments", { timeout: 60_000 });
    await settle(page);
    await page.fill("#email", people[name].email);
    await page.fill("#password", people[name].password);
    await page.press("#password", "Enter");
    await page.waitForURL(url => url.pathname === address || url.pathname === "/vendor/start", { timeout: 60_000 });
    const cookies = await context.cookies();
    await context.close();
    return cookies;
  }
  const session = name => { if (!sessions.has(name)) sessions.set(name, enter(name)); return sessions.get(name); };
  async function open(name, lang, width, before) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([...(await session(name)).filter(one => one.name !== "souqak-lang"), { name: "souqak-lang", value: lang, url: origin }]);
    const page = await context.newPage(), errors = [], sent = [], n = lang === "ar" ? 0 : 1, main = page.locator("main");
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
    page.on("request", request => request.method() !== "GET" && sent.push(request.method() + " " + new URL(request.url()).pathname.replace(/\/[af]-[0-9a-f-]{36}$/, "/…")));
    await before?.(page);
    await page.goto(origin + address, { waitUntil: "load" });
    return { context, page, errors, sent, main, n, button: key => main.getByRole("button", { name: words[key][n], exact: true }), title: key => main.getByRole("heading", { name: words[key][n], exact: true }).waitFor() };
  }
  const shot = (page, name) => out && page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
  async function healthy(page, errors, width) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    if (width < 500) assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main a, main button, main input")].filter(e => e.checkVisibility() && (e.getBoundingClientRect().height < 43.5 || e.getBoundingClientRect().width < 43.5)).map(e => e.textContent || e.ariaLabel)), [], "at least 44 px");
    assert.deepEqual((await new AxeBuilder({ page }).include("main").analyze()).violations.map(v => v.id + ": " + v.nodes[0].html.slice(0, 140)), []);
    assert.deepEqual(errors, []);
  }
  const file = (name, content = pdf(name), mimeType = "application/pdf") => ({ name, mimeType, buffer: Buffer.from(content) });
  const add = (id, work) => wanted.test(id) && cases.push([id, work]);

  if (!uploads) for (const lang of ["ar", "en"]) {
    for (const width of widths) add(`closed-${lang}-${width}`, async () => {
      const { context, page, errors, main, button, title, n } = await open("applicantDraft", lang, width);
      await title("title");
      await button("send").waitFor();
      await settle(page);
      await shot(page, `documents-closed-${lang}-${width}`);
      assert.ok((await main.innerText()).includes(words.closed[n]), "the page says that documents cannot be sent yet");
      assert.ok(await button("send").isDisabled() && await main.locator("input[type=file]").isDisabled());
      await healthy(page, errors, width);
      await context.close();
    });
    for (const width of [1440, 390]) for (const [name, key] of [["applicantMore", "title"], ["applicantRefused", "again"], ["applicantChecking", "sent"], ["applicantNew", "unfinished"]])
      add(`${name}-${lang}-${width}`, async () => {
        const { context, page, errors, main, title } = await open(name, lang, width);
        await title(key);
        if (key === "title") await main.locator("input[type=file]").waitFor({ state: "attached" });
        await settle(page);
        await shot(page, `documents-${name}-${lang}-${width}`);
        const said = await main.innerText();
        assert.equal(said.includes(reasons.more), name === "applicantMore");
        assert.equal(said.includes(reasons.refused), name === "applicantRefused");
        await healthy(page, errors, width);
        await context.close();
      });
    add(`home-${lang}`, async () => {
      const { context, page } = await open("applicantApproved", lang, 1440);
      await page.waitForURL(url => url.pathname === "/vendor/start");
      await context.close();
    });
    add(`failed-${lang}`, async () => {
      let broken = true;
      const { context, page, title, button } = await open("applicantDraft", lang, 390, page => page.route("**/api/files/mine/**", route => broken ? route.abort() : route.continue()));
      await title("failed");
      await shot(page, `documents-failed-${lang}-390`);
      broken = false;
      await button("retry").click();
      await title("title");
      await button("send").waitFor();
      await context.close();
    });
  }

  // One whole journey each. The two people are different, so both run side by side.
  if (uploads) for (const [name, lang, width] of [["applicantDraft", "ar", 1440], ["applicantMore", "en", 390]]) add(`journey-${lang}-${width}`, async () => {
    const { context, page, errors, sent, main, button, title, n } = await open(name, lang, width);
    await title("title");
    const picker = main.locator("input[type=file]"), rows = main.locator("ul > li"), of = text => rows.filter({ hasText: text });
    await picker.waitFor({ state: "attached" });
    await settle(page);
    const kept = await rows.count();
    assert.equal(kept, name === "applicantMore" ? 1 : 0, "what was sent before is still there");
    if (!kept) assert.ok(await button("send").isDisabled(), "nothing to send yet");

    // While one uploads: how far it is, and no sending.
    let release;
    const held = new Promise(done => { release = done; });
    await page.route("**/api/files/mine/application-document", async route => { if (route.request().method() === "POST") await held; await route.continue(); });
    await picker.setInputFiles([file("licence-one.pdf"), file("ID card.png", png(700, 700), "image/png")]);
    await main.getByRole("progressbar").first().waitFor();
    assert.ok(await button("send").isDisabled(), "not while a file is on its way");
    await shot(page, `documents-uploading-${lang}-${width}`);
    release();
    await page.waitForFunction(count => document.querySelectorAll("main ul > li").length === count && !document.querySelector("main [role=progressbar]"), kept + 2);
    await page.unroute("**/api/files/mine/application-document");

    // The wrong type is told at once, and a wrong content by the server.
    await picker.setInputFiles([file("notes.txt", "text", "text/plain"), file("not-a-pdf.pdf", "MZ")]);
    await main.getByRole("alert").nth(1).waitFor();
    assert.equal(sent.filter(one => one === "POST /api/files/mine/application-document").length, 3, "the text file was never sent");
    await shot(page, `documents-wrong-${lang}-${width}`);
    for (const text of ["notes.txt", "not-a-pdf.pdf"]) await of(text).getByRole("button", { name: ["إزالة", "Remove"][n] }).click();
    // A broken connection: the same file once more, saved once.
    await page.route("**/api/files/mine/application-document", async route => { await route.fetch(); await route.abort(); }, { times: 1 });
    await picker.setInputFiles([file("broken-line.pdf")]);
    await of("broken-line.pdf").getByRole("button", { name: words.retry[n] }).click();
    await page.waitForFunction(count => document.querySelectorAll("main ul > li").length === count && !document.querySelector("main [role=progressbar]"), kept + 3);
    assert.equal(errors.splice(0).filter(error => !/Failed to load resource/.test(error)).length, 0);

    // The scanner works: a clean file can be saved, a refused one stops the sending.
    await picker.setInputFiles([file("virus.pdf", pdf(simulatedVirus))]);
    await of("virus.pdf").getByRole("button").waitFor();
    await page.waitForFunction(() => !document.querySelector("main [role=progressbar]"));
    await uploads.scan();
    await page.reload();
    await of("virus.pdf").waitFor();
    assert.ok(await button("send").isDisabled(), "a refused file is taken out first");
    await settle(page);
    await shot(page, `documents-files-${lang}-${width}`);
    await healthy(page, errors, width);
    const [download] = await Promise.all([page.waitForEvent("download"), of("licence-one.pdf").getByRole("link").click()]);
    assert.equal(download.suggestedFilename(), "licence-one.pdf");

    // Deleting asks first. Keep keeps, two quick presses delete once.
    const bin = of("virus.pdf").getByRole("button").first();
    await bin.focus();
    await page.keyboard.press("Enter");
    await of("virus.pdf").getByRole("button", { name: words.keep[n] }).click();
    assert.equal(sent.filter(one => one.startsWith("DELETE")).length, 0);
    await bin.click();
    await shot(page, `documents-asking-${lang}-${width}`);
    await of("virus.pdf").getByRole("button", { name: words.remove[n], exact: true }).dblclick();
    await of("virus.pdf").waitFor({ state: "detached" });
    assert.equal(sent.filter(one => one.startsWith("DELETE")).length, 1, "deleted once");
    if (kept) {
      // What belongs to the application is taken out of it.
      await of("licence.pdf").getByRole("button").first().click();
      await of("licence.pdf").getByRole("button", { name: words.remove[n], exact: true }).click();
      await of("licence.pdf").waitFor({ state: "detached" });
    }

    // Every stop by keyboard has a ring.
    await page.evaluate(() => scrollTo(0, 0));
    await picker.focus();
    const stops = [];
    for (let press = 0; press < 12; press++) {
      stops.push(await page.evaluate(() => { const e = document.activeElement, s = getComputedStyle(e.type === "file" ? e.parentElement : e); return e.closest("main") && { name: e.ariaLabel || e.textContent || e.type, ring: s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0 || s.boxShadow !== "none" }; }));
      await page.keyboard.press("Tab");
    }
    const inside = stops.filter(Boolean);
    assert.ok(inside.length >= 6 && inside.every(({ ring, name }) => ring && name), JSON.stringify(inside));

    // Two quick presses send once.
    sent.length = 0;
    const press = button("send");
    if (n) { await press.focus(); await page.keyboard.press("Enter"); await page.keyboard.press("Enter"); } else await press.dblclick();
    await title("sent");
    assert.deepEqual(sent, ["POST /api/applications/…", "POST /api/applications/…"], "saved once and sent once");
    await settle(page);
    await shot(page, `documents-sent-${lang}-${width}`);
    const mine = await applicants.read(people[name].accountId);
    assert.deepEqual([mine.status, mine.steps.documents.map(one => one.name).sort()], ["submitted", ["ID card.png", "broken-line.pdf", "licence-one.pdf"]]);
    await healthy(page, errors, width);
    await context.close();
  });
  if (uploads) add("again-en-1440", async () => {
    const { context, page, sent, button, title } = await open("applicantRefused", "en", 1440);
    await title("again");
    await settle(page);
    await button("start").dblclick();
    await title("title");
    assert.deepEqual(sent, ["POST /api/applications/again"], "started once");
    await context.close();
  });
  if (out && uploads) add("approved", async () => {
    const gallery = await serve();
    for (const [lang, width] of [["ar", 1440], ["en", 390]]) {
      const { page } = await openFrame(browser, gallery.origin, "V008", lang, width);
      await shot(page, `V008-approved-${lang}-${width}`);
      await page.close();
    }
    gallery.close();
  });
  assert.ok(cases.length, "no case has such a name");

  async function run([id, work]) {
    try { await work(); passed++; console.log("ok   " + id); } catch (error) { failures.push(id); console.log("FAIL " + id + "\n     " + error.message.split("\n").slice(0, 9).join("\n     ") + "\n     " + error.stack.match(/vendor-documents\.mjs:\d+/g)?.[0]); }
  }
  try { await Promise.all([1, 2, 3].map(async () => { for (let one; (one = cases.shift());) await run(one); })); } finally { await browser.close(); }
  console.log(`${passed} of ${passed + failures.length} passed`);
  assert.deepEqual(failures, []);
}
