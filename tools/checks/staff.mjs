// The staff page in a real browser, signed in, on the SAMPLE team of tests/fixtures/sample-team.mjs.
//   node tools/app-local.mjs 3170 --dev tools/checks/staff.mjs
// SOUQAK_SHOTS=<folder> keeps pictures. SOUQAK_PART=looks or steps runs one half, so that both can run side by side.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { launch, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, home = "/vendor/staff?store=test-one", part = process.env.SOUQAK_PART;

export default async function check({ origin, people }) {
  if (out) mkdirSync(out, { recursive: true });
  // With --dev the first visit of a page compiles it.
  await Promise.all(["/vendor/staff", "/sign-in", "/api/account/sign-in", "/api/vendor/team/test-one"].map(path => fetch(origin + path, { redirect: "manual" }).then(answer => answer.text())));
  const browser = await launch(), failures = [], sessions = {};
  const step = async (name, work) => {
    try { await work(); console.log("ok   " + name); }
    catch (error) { failures.push(name); console.log("FAIL " + name + "\n     " + error.message.split("\n").slice(0, 10).join("\n     ")); }
  };
  async function open(who, lang, width, path = home) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([...(sessions[who] ?? []).filter(one => one.name !== "souqak-lang"), { name: "souqak-lang", value: lang, url: origin }]);
    const page = await context.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
    if (sessions[who]) await visit(page, path);
    // A guest is on the way to the sign-in: the caller waits for that page.
    else await page.goto(origin + path, { waitUntil: "commit" });
    return { page, errors, close: () => context.close() };
  }
  /** Opens an address and waits for its list. The PC is shared: scripts that came in 1 second took 9 a minute later. */
  async function visit(page, path = home) {
    await page.goto(origin + path, { waitUntil: "load", timeout: 60_000 });
    await page.locator('main [role="status"]', { hasText: /^(Loading|جارٍ التحميل)$/ }).waitFor({ state: "detached" });
    await settle(page);
  }
  async function sound(page, errors, width) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    if (width < 500) assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main a, main button, main input:not([type=radio])")].filter(e => e.checkVisibility() && e.getBoundingClientRect().height < 44 && !e.closest("label")).map(e => e.outerHTML.slice(0, 90))), [], "at least 44 px");
    const { violations } = await new AxeBuilder({ page }).include("main").analyze();
    assert.deepEqual(violations.map(v => v.id + ": " + v.nodes[0].html.slice(0, 140)), []);
    assert.deepEqual(errors, []);
  }
  try {
    await Promise.all(["vendor", "twoStores"].map(async who => {
      const { page, close } = await open(who, "ar", 1440);
      // The loading page comes first and then leads a guest to the sign-in.
      await page.waitForURL(url => url.pathname === "/sign-in" && url.searchParams.get("next") === home, { timeout: 60_000 });
      await settle(page);
      await page.fill("#email", people[who].email);
      await page.fill("#password", people[who].password);
      await page.press("#password", "Enter");
      await page.waitForURL(url => url.pathname === "/vendor/staff", { timeout: 60_000 });
      sessions[who] = await page.context().cookies();
      await close();
    }));
    // Looking only, side by side.
    const looks = ["ar", "en"].flatMap(lang => [1440, 1280, 1024, 768, 390, 360].flatMap(width => ["", "&view=permissions"].map(view => ({ lang, width, view }))));
    if (part !== "steps") await Promise.all([1, 2, 3].map(async () => {
      for (let one; (one = looks.shift());) {
        const { lang, width, view } = one, name = `${lang}-${width}${view && "-permissions"}`;
        await step(name, async () => {
          const { page, errors, close } = await open("vendor", lang, width, home + view);
          try {
            if (out) await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
            assert.equal(await page.locator("html").getAttribute("dir"), lang === "en" ? "ltr" : "rtl");
            await sound(page, errors, width);
          } finally { await close(); }
        });
      }
    }));
    if (part !== "looks") await steps();
  } finally { await browser.close(); }
  console.log(failures.length ? "FAILED: " + failures.join(", ") : "all passed");
  assert.deepEqual(failures, []);

  async function steps() {
    await step("no right: a store of somebody else, and only looking at products", async () => {
      for (const store of ["test-one", "test-three"]) {
        const { page, close } = await open("twoStores", "en", 1440, "/vendor/staff?store=" + store);
        assert.match(await page.locator("main").innerText(), /You do not have the right to see this page/);
        assert.equal(await page.locator("main table").count(), 0);
        const status = await page.evaluate(([store, account]) => fetch("/api/vendor/team/" + store, { headers: { "X-Souqak-Account": account } }).then(answer => answer.status), [store, people.twoStores.accountId]);
        assert.equal(status, 403);
        await close();
      }
    });
    const { page, errors, close } = await open("vendor", "en", 1440);
    page.setDefaultTimeout(12_000);
    const main = page.locator("main");
    const rows = main.locator("tbody tr"), status = main.locator('[role="status"]').last();
    const pick = async (label, option) => { await main.getByRole("combobox", { name: label, exact: true }).first().click(); await page.getByRole("option", { name: option, exact: true }).click(); };
    await step("search, role, status and pages", async () => {
      assert.equal(await rows.count(), 6);
      await main.getByRole("link", { name: "Page 4" }).click();
      await page.waitForURL(/page=4/);
      await main.getByText("Showing 19 - 24 of 24").waitFor();
      await main.getByRole("searchbox").fill("0500000003");
      await main.getByText("Showing 1 - 1 of 1").waitFor();
      await main.getByRole("searchbox").fill("");
      await main.getByText("of 24", { exact: false }).waitFor();
      await pick("Job role", "Accountant");
      await page.waitForURL(/role=accountant/, { timeout: 15_000 });
      await main.getByRole("button", { name: "Filter" }).click();
      await main.getByRole("button", { name: "Not active", exact: true }).click();
      await page.waitForURL(/status=inactive/);
      await page.goBack(); await page.waitForURL(url => !url.search.includes("status"));
      await visit(page);
    });
    const form = main.locator("form").last();
    await step("a press before the scripts are here is not lost", async () => {
      let go;
      const held = new Promise(done => { go = done; });
      await page.route("**/_next/static/**/*.js*", async route => { await held; await route.continue(); });
      try {
        await page.goto(origin + home, { waitUntil: "commit" });
        const edit = rows.nth(2).getByRole("button", { name: /^Edit/, includeHidden: true });
        await edit.waitFor({ state: "attached" });
        const usable = () => main.locator("button, input, select").evaluateAll(all => all.filter(e => !e.matches(":disabled") && !e.closest("dialog")).map(e => e.outerHTML.slice(0, 90)));
        assert.deepEqual(await usable(), [], "nothing looks usable yet");
        go();
        await edit.click();
        await form.getByRole("button", { name: "Save changes" }).waitFor();
      } finally { go(); await page.unroute("**/_next/static/**/*.js*"); }
      await visit(page);
    });
    await step("add: errors, kept words, saved once, taken", async () => {
      await form.getByRole("button", { name: "Add a person" }).click();
      assert.equal(await form.locator("[aria-invalid]:visible").count(), 4);
      await form.getByLabel("Full name").fill("Test Person");
      await form.getByLabel("Email").fill("new@example.test");
      await form.getByLabel("Phone (optional)").fill("0512");
      await form.getByRole("combobox", { name: "Job role" }).click(); await page.getByRole("option", { name: "Customer service" }).click();
      await form.getByRole("combobox", { name: "Status" }).click(); await page.getByRole("option", { name: "Active", exact: true }).click();
      await form.getByRole("button", { name: "Add a person" }).click();
      await form.getByText("Enter a mobile number").waitFor();
      assert.equal(await form.getByLabel("Full name").inputValue(), "Test Person");
      await form.getByLabel("Phone (optional)").fill("0512345678");
      await form.getByRole("button", { name: "Add a person" }).dblclick();
      await status.getByText("No message was sent").waitFor();
      await main.getByText("of 25").waitFor();
      assert.match(await rows.first().innerText(), /Test Person[\s\S]*0512345678[\s\S]*Invited/);
      await form.getByLabel("Full name").fill("Again"); await form.getByLabel("Email").fill("NEW@example.test");
      await form.getByRole("combobox", { name: "Job role" }).click(); await page.getByRole("option", { name: "Accountant" }).click();
      await form.getByRole("combobox", { name: "Status" }).click(); await page.getByRole("option", { name: "Active", exact: true }).click();
      await form.getByRole("button", { name: "Add a person" }).click();
      await form.getByText("already in the store").waitFor();
      errors.splice(0, errors.length, ...errors.filter(text => !/409/.test(text)));
      await visit(page);
    });
    await step("an expired invitation can be renewed", async () => {
      await visit(page, home + "&status=invited");
      await rows.last().getByText("Invitation expired").waitFor();
      await rows.last().getByRole("button", { name: /^More/ }).click();
      await main.getByRole("button", { name: "Renew the invitation" }).click();
      await status.getByText("is renewed").waitFor();
      await rows.last().getByText("Invited", { exact: true }).waitFor();
      await visit(page);
    });
    await step("the edge of a label is paler than its words", async () => {
      const [edge, words] = await rows.first().locator("td").nth(4).locator("span").evaluate(e => [getComputedStyle(e).borderTopColor, getComputedStyle(e).color]);
      assert.notEqual(edge, words);
    });
    const more = async (n, name) => { await rows.nth(n).getByRole("button", { name: /^More/ }).click(); if (name) await main.getByRole("button", { name }).click(); };
    await step("edit, stop, permissions, own row", async () => {
      await visit(page);
      await rows.nth(2).getByRole("button", { name: /^Edit/ }).click();
      await form.getByLabel("Full name").fill("Changed Name");
      if (out) await page.screenshot({ path: `${out}/en-1440-edit.png` });
      await form.getByRole("button", { name: "Save changes" }).click();
      await status.getByText("Saved: Changed Name").waitFor();
      await rows.nth(2).getByText("Changed Name").waitFor();
      await more(2, "Stop the account");
      await rows.nth(2).getByText("Not active").waitFor();
      await more(2, "Change permissions");
      const dialog = page.getByRole("dialog");
      await dialog.locator("fieldset", { hasText: "Wallet" }).getByLabel("Can see").check();
      if (out) await page.screenshot({ path: `${out}/en-1440-permissions-dialog.png` });
      await dialog.getByRole("button", { name: "Save permissions" }).click();
      await rows.nth(2).getByText("Own permissions").waitFor();
      await more(1);
      await main.getByText("This is your account").waitFor();
      if (out) await page.screenshot({ path: `${out}/en-1440-menu.png` });
      await page.keyboard.press("Escape");
      assert.match(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), /^More/);
    });
    await step("remove asks first, the safe answer keeps", async () => {
      await visit(page);
      await more(0, "Cancel the invitation");
      const dialog = page.getByRole("dialog");
      assert.equal(await page.evaluate(() => document.activeElement.textContent), "No, keep them");
      await page.waitForTimeout(900);
      await dialog.getByRole("button", { name: "No, keep them" }).click();
      await main.getByText("of 25").waitFor();
      await page.waitForTimeout(900);
      await more(0, "Cancel the invitation");
      await page.waitForTimeout(900);
      await dialog.getByRole("button", { name: "Cancel the invitation" }).click();
      await main.getByText("of 24").waitFor();
    });
    await step("a stopped account is activated again", async () => {
      await visit(page, home + "&status=inactive");
      await rows.first().waitFor();
      const count = await rows.count(), name = await rows.first().locator("bdi").first().innerText();
      await more(0, "Activate the account");
      await status.getByText(name + "'s account is active").waitFor();
      await page.waitForFunction(n => document.querySelectorAll("main tbody tr").length === n, count - 1);
      await visit(page);
    });
    await step("lost connection and a change by somebody else", async () => {
      await visit(page);
      await rows.nth(3).getByRole("button", { name: /^Edit/ }).click();
      await page.route("**/api/vendor/team/**", route => route.abort());
      await form.getByRole("button", { name: "Save changes" }).click();
      await status.getByText("The connection broke").waitFor();
      assert.notEqual(await form.getByLabel("Full name").inputValue(), "", "nothing typed is lost");
      await page.unroute("**/api/vendor/team/**");
      const id = await rows.nth(3).locator("[data-menu]").getAttribute("data-menu");
      // Somebody else reads the person as they are now, and changes them.
      const other = await page.evaluate(async ([id, account]) => {
        const headers = { "Content-Type": "application/json", "X-Souqak-Account": account };
        const { result: { people } } = await fetch("/api/vendor/team/test-one", { headers }).then(answer => answer.json());
        const { revision } = people.find(one => one.id === id);
        return fetch("/api/vendor/team/test-one/" + id, { method: "POST", headers, body: JSON.stringify({ action: "stop", revision }) }).then(answer => answer.status);
      }, [id, people.vendor.accountId]);
      assert.equal(other, 200);
      await form.getByRole("button", { name: "Save changes" }).click();
      await status.getByText("Somebody else changed this first").waitFor();
      assert.deepEqual(errors.filter(text => !/409|ERR_FAILED/.test(text)), []);
    });
    await close();
  }
}
