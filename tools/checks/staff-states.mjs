// The staff page when there is no list to show, in a real browser: loading, failed, not available, several stores.
//   node tools/app-local.mjs 3171 --dev tools/checks/staff-states.mjs
// The app runs in this process, so its database can be taken away, slowed down or broken. SOUQAK_SHOTS keeps pictures.
import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";
import { launch, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, path = "/vendor/staff", home = path + "?store=test-one";
const words = {
  closed: ["هذه الصفحة غير متاحة بعد.", "This page is not available yet."],
  failed: ["تعذّر تحميل هذه الصفحة الآن.", "This page could not be loaded just now."],
};

export default async function check({ origin, people }) {
  await Promise.all([path, "/sign-in", "/api/account/sign-in", "/api/vendor/team/test-one"].map(one => fetch(origin + one, { redirect: "manual" }).then(answer => answer.text())));
  const browser = await launch(), real = await globalThis.souqakDatabase, address = process.env.SOUQAK_DATABASE_URL, failures = [], sessions = {};
  const list = work => { globalThis.souqakDatabase = Promise.resolve({ ...real, query: (who, sql, ...rest) => sql.includes("list_team") ? work(() => real.query(who, sql, ...rest)) : real.query(who, sql, ...rest) }); };
  const back = () => { globalThis.souqakDatabase = Promise.resolve(real); process.env.SOUQAK_DATABASE_URL = address; };
  const step = async (name, work) => {
    try { await work(); console.log("ok   " + name); }
    catch (error) { failures.push(name); console.log("FAIL " + name + "\n     " + error.message.split("\n").slice(0, 8).join("\n     ")); }
    finally { back(); }
  };
  /** One page in both languages, on a computer and a phone. */
  const each = (who, address, name, look) => Promise.all(["ar", "en"].flatMap((lang, n) => [1440, 390].map(async width => {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce" });
    try {
      await context.addCookies([...sessions[who].filter(one => one.name !== "souqak-lang"), { name: "souqak-lang", value: lang, url: origin }]);
      const page = await context.newPage(), errors = [];
      page.setDefaultTimeout(20_000);
      page.on("pageerror", error => errors.push(error.message));
      await page.goto(origin + address, { waitUntil: "commit" });
      await look(page, n);
      await settle(page);
      if (out) await page.screenshot({ path: `${out}/state-${name}-${lang}-${width}.png` });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
      const { violations } = await new AxeBuilder({ page }).include("main").analyze();
      assert.deepEqual(violations.map(v => v.id + ": " + v.nodes[0].html.slice(0, 120)), []);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  })));
  try {
    await Promise.all(["vendor", "twoStores"].map(async who => {
      const context = await browser.newContext(), page = await context.newPage();
      await page.goto(origin + "/sign-in?next=" + encodeURIComponent(path));
      await settle(page);
      await page.fill("#email", people[who].email);
      await page.fill("#password", people[who].password);
      await page.press("#password", "Enter");
      await page.waitForURL(url => url.pathname === path, { timeout: 60_000 });
      sessions[who] = await context.cookies();
      await context.close();
    }));
    const says = kind => async (page, n) => { await page.locator("main").getByText(words[kind][n]).waitFor(); assert.equal(await page.locator("main table").count(), 0); };
    await step("not available: an app without a database", async () => {
      delete globalThis.souqakDatabase; delete process.env.SOUQAK_DATABASE_URL;
      await each("vendor", home, "closed", says("closed"));
      const answer = await fetch(origin + "/api/vendor/team/test-one", { headers: { cookie: sessions.vendor.map(one => `${one.name}=${one.value}`).join("; ") } });
      assert.equal(answer.status, 404);
      assert.doesNotMatch(await answer.text(), /person\d|example\.test/);
    });
    await step("could not be loaded, then again", async () => {
      list(async () => { throw Error("Test"); });
      await each("vendor", home, "failed", says("failed"));
      const context = await browser.newContext();
      await context.addCookies([...sessions.vendor.filter(one => one.name !== "souqak-lang"), { name: "souqak-lang", value: "en", url: origin }]);
      const page = await context.newPage();
      await page.goto(origin + home);
      await page.locator("main").getByText(words.failed[1]).waitFor();
      back();
      await page.getByRole("link", { name: "Try again" }).click();
      await page.locator("main tbody tr").first().waitFor();
      await context.close();
    });
    await step("loading, and then the list", async () => {
      let go;
      const held = new Promise(done => { go = done; });
      list(async ask => { await held; return ask(); });
      let seen = 0;
      const looks = each("vendor", home, "loading", async (page, n) => {
        await page.locator('main [role="status"]', { hasText: ["جارٍ التحميل", "Loading"][n] }).waitFor({ state: "attached" });
        assert.equal(await page.locator("main table").count(), 0);
        if (out) await page.screenshot({ path: `${out}/state-waiting-${["ar", "en"][n]}-${page.viewportSize().width}.png` });
        // The list comes once all four have seen the loading page.
        if (++seen === 4) go();
        await page.locator("main tbody tr").first().waitFor();
        assert.equal(await page.locator('main [role="status"]', { hasText: /^Loading$/ }).count(), 0);
      });
      const late = setTimeout(go, 30_000);
      try { await looks; } finally { clearTimeout(late); go(); }
    });
    await step("a person with two stores chooses one", async () => {
      await each("twoStores", path, "stores", async page => {
        const links = page.locator('main a[href^="/vendor/staff?store="]');
        await links.first().waitFor();
        assert.deepEqual(await links.evaluateAll(all => all.map(one => one.getAttribute("href").split("=")[1]).sort()), ["test-three", "test-two"]);
      });
    });
  } finally { back(); await browser.close(); }
  console.log(failures.length ? "FAILED: " + failures.join(", ") : "all passed");
  assert.deepEqual(failures, []);
}
