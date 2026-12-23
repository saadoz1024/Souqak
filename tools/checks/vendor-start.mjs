// The vendor's first page in a real browser, signed in, for each state of a real application.
//   node tools/app-local.mjs 3150 --dev tools/checks/vendor-start.mjs
// SOUQAK_SHOTS=<folder> keeps pictures. SOUQAK_STEPS=<pattern> runs only the cases with such a name.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { applicants, reasons } from "../../tests/fixtures/vendor-applicants.mjs";
import { launch, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, wanted = new RegExp(process.env.SOUQAK_STEPS ?? "");
const widths = [1440, 1280, 1024, 768, 390, 360];
const titles = {
  applicantNew: ["أكمل التسجيل", "Finish registering"], applicantDraft: ["أرسل مستنداتك", "Send your documents"],
  applicantChecking: ["سوقك تراجع مستنداتك", "Souqak is checking your documents"],
  applicantMore: ["مستند يحتاج إلى تصحيح", "One document needs a correction"],
  applicantRefused: ["لم توافق سوقك على طلبك", "Souqak did not approve your application"],
  applicantApproved: ["ابنِ موقعك", "Build your website"],
};

export default async function check({ origin, people }) {
  if (out) mkdirSync(out, { recursive: true });
  const cases = Object.keys(applicants).flatMap(name => ["ar", "en"].flatMap(lang => widths.map(width => ({ name, lang, width, id: `${name}-${lang}-${width}` }))))
    .filter(({ id }) => wanted.test(id));
  assert.ok(cases.length, "no case has such a name");
  const browser = await launch(), sessions = new Map(), failures = [];
  try {
    for (const name of new Set(cases.map(one => one.name))) {
      const context = await browser.newContext(), page = await context.newPage();
      await page.goto(origin + "/vendor/start", { waitUntil: "load" });
      // A guest is asked to sign in. The loading page comes first, so the address changes a moment later.
      await page.waitForURL(/\/sign-in\?next=%2Fvendor%2Fstart$/, { timeout: 60_000 });
      await settle(page);
      await page.fill("#email", people[name].email);
      await page.fill("#password", people[name].password);
      await page.press("#password", "Enter");
      await page.waitForURL(url => url.pathname === "/vendor/start", { timeout: 60_000 });
      sessions.set(name, await context.cookies());
      await context.close();
    }
    async function run({ name, lang, width, id }) {
      const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
      try {
        await context.addCookies([...sessions.get(name).filter(one => one.name !== "souqak-lang"), { name: "souqak-lang", value: lang, url: origin }]);
        const page = await context.newPage(), errors = [];
        page.on("pageerror", error => errors.push(error.message));
        page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
        await page.goto(origin + "/vendor/start", { waitUntil: "load" });
        const n = lang === "ar" ? 0 : 1, main = page.locator("main");
        await main.getByRole("heading", { level: 2, name: titles[name][n], exact: true }).first().waitFor();
        await settle(page);
        if (out) await page.screenshot({ path: `${out}/${id}.png`, fullPage: true });
        assert.equal(await page.locator("html").getAttribute("dir"), n ? "ltr" : "rtl");
        const words = await main.innerText();
        for (const [who, reason] of [["applicantMore", reasons.more], ["applicantRefused", reasons.refused]])
          assert.equal(words.includes(reason), name === who, "the reason is shown to its own person only");
        assert.equal(await main.locator("ol > li").count(), 6, "six steps");
        const store = await main.locator('a[href*="?store="]').count();
        assert.equal(store > 0, name === "applicantApproved", "links into the store only after approval");
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
        assert.deepEqual(await page.evaluate(() => [...document.images].filter(i => i.complete && !i.naturalWidth).map(i => i.src)), [], "no broken picture");
        const small = await page.evaluate(() => [...document.querySelectorAll("main a, main button")].filter(e => e.checkVisibility() && e.getBoundingClientRect().height < 44).map(e => e.textContent));
        if (width < 500) assert.deepEqual(small, [], "at least 44 px");
        const { violations } = await new AxeBuilder({ page }).include("main").analyze();
        assert.deepEqual(violations.map(v => v.id + ": " + v.nodes[0].html.slice(0, 120)), []);
        assert.deepEqual(errors, []);
        console.log("ok   " + id);
      } catch (error) { failures.push(id); console.log("FAIL " + id + "\n     " + error.message.split("\n").slice(0, 8).join("\n     ")); }
      await context.close();
    }
    const queue = [...cases];
    await Promise.all([1, 2, 3].map(async () => { for (let one; (one = queue.shift());) await run(one); }));
  } finally { await browser.close(); }
  console.log(`${cases.length - failures.length} of ${cases.length} passed`);
  assert.deepEqual(failures, []);
}
