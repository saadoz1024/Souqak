// The staff page in a real browser, signed in, on real rows: the invented staff of tests/fixtures/staff.mjs.
//   node tools/app-local.mjs 3170 --dev tools/checks/staff.mjs
// SOUQAK_SHOTS=<folder> keeps pictures. SOUQAK_PART=looks, steps or conflicts runs one part, so that they can run side by side.
// SOUQAK_ONLY=<pattern> runs only the steps whose name it finds. Some steps go on from the one before.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { launch, settle } from "../frames/gallery.mjs";

const out = process.env.SOUQAK_SHOTS, home = "/vendor/staff?store=test-one", part = process.env.SOUQAK_PART, only = new RegExp(process.env.SOUQAK_ONLY ?? "");

export default async function check({ origin, people, as }) {
  if (out) mkdirSync(out, { recursive: true });
  // With --dev the first visit of a page compiles it.
  await Promise.all(["/vendor/staff", "/sign-in", "/api/account/sign-in", "/api/vendor/team/test-one"].map(path => fetch(origin + path, { redirect: "manual" }).then(answer => answer.text())));
  const browser = await launch(), failures = [], sessions = {};
  const step = async (name, work) => {
    if (!only.test(name)) return;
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
    if (!part || part === "looks") await Promise.all([1, 2, 3].map(async () => {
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
    if (!part || part === "steps") await steps();
    if (!part || part === "conflicts") await conflicts();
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
      assert.match(await rows.nth(1).innerText(), /Test Person[\s\S]*0512345678[\s\S]*Invited/);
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
      const wallet = dialog.locator("fieldset", { hasText: "Wallet" });
      assert.equal(await wallet.getByRole("radio").count(), 2, "nobody is offered to take money out");
      await wallet.getByLabel("Can see").check();
      if (out) await page.screenshot({ path: `${out}/en-1440-permissions-dialog.png` });
      await dialog.getByRole("button", { name: "Save permissions" }).click();
      await rows.nth(2).getByText("Own permissions").waitFor();
      await more(0);
      await main.getByText("This is your account").waitFor();
      if (out) await page.screenshot({ path: `${out}/en-1440-menu.png` });
      await page.keyboard.press("Escape");
      assert.match(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), /^More/);
    });
    await step("what only the owner holds is said by the database, and the page follows it", async () => {
      const only = names => as(null, `CREATE OR REPLACE FUNCTION team_private.owner_only() RETURNS text[] LANGUAGE sql IMMUTABLE
        SET search_path = pg_catalog, pg_temp AS $$ SELECT '{${names}}'::text[] $$`);
      const wallet = async () => {
        await visit(page);
        await more(2, "Change permissions");
        const choices = await page.getByRole("dialog").locator("fieldset", { hasText: "Wallet" }).getByRole("radio").count();
        await visit(page, home + "&view=permissions");
        return [choices, await main.getByText("Only the store's owner can withdraw money.").count()];
      };
      assert.deepEqual(await wallet(), [2, 1]);
      await only("");
      try { assert.deepEqual(await wallet(), [3, 0]); }
      finally { await only("supplier.money.withdraw,vendor.money.withdraw"); }
    });
    await step("several owners on record: the page says that nobody can withdraw, whatever the list is searched for", async () => {
      const [{ payload: { members } }] = await as(null, "SELECT payload FROM team_private.state WHERE merchant_id='test-one'");
      const record = all => as(null, "UPDATE team_private.state SET payload=jsonb_set(payload,'{members}',$1::jsonb) WHERE merchant_id='test-one'", [JSON.stringify(all)]);
      const [, owner] = members.find(([, grant]) => grant.owner);
      await record([...members, [people.twoStores.accountId, { ...owner, membershipVersion: "second-owner" }]]);
      try {
        for (const more of ["", "&search=nobody&role=support"]) {
          await visit(page, home + "&view=permissions" + more);
          await main.getByText("several owners on record, so nobody can withdraw money").waitFor();
          assert.equal(await main.getByText("Only the store's owner").count(), 0);
        }
        await sound(page, errors, 1440);
        if (out) await page.screenshot({ path: `${out}/en-1440-several-owners.png` });
        const phone = await open("vendor", "ar", 360, home + "&view=permissions");
        await phone.page.getByText("سُجّل لهذا المتجر أكثر من مالك").waitFor();
        await sound(phone.page, phone.errors, 360);
        if (out) await phone.page.screenshot({ path: `${out}/ar-360-several-owners.png` });
        await phone.close();
      } finally { await record(members); }
      await visit(page, home + "&view=permissions");
      await main.getByText("Only the store's owner can withdraw money.").waitFor();
    });
    await step("a right of the owner from before: says why the account stays stopped and what to do, and that works", async () => {
      const stopped = home + "&status=inactive";
      await visit(page, stopped);
      const id = await rows.first().locator("[data-menu]").getAttribute("data-menu"), name = await rows.first().locator("bdi").first().innerText();
      await as(null, "UPDATE team_private.people SET permissions=permissions || 'vendor.money.withdraw'::text WHERE id=$1", [id]);
      await visit(page, stopped);
      await more(0, "Activate the account");
      await status.getByText("a right that only the store's owner may hold").waitFor();
      await more(0, "Change permissions");
      await page.getByRole("dialog").getByRole("button", { name: "Save permissions" }).click();
      await status.getByText("Permissions saved: " + name).waitFor();
      // At once: the list of before may still be on the screen.
      await more(0, "Activate the account");
      await status.getByText(name + "'s account is active").waitFor();
      const [now] = await as(null, "SELECT state, permissions FROM team_private.people WHERE id=$1", [id]);
      assert.deepEqual([now.state, now.permissions.includes("vendor.money.withdraw")], ["active", false]);
      errors.splice(0, errors.length, ...errors.filter(text => !/400/.test(text)));
      await visit(page);
    });
    await step("the keyboard keeps its place after a change from the menu", async () => {
      await visit(page, home + "&role=assistant");
      const button = rows.first().getByRole("button", { name: /^More/ });
      await more(0, "Stop the account");
      await rows.first().getByText("Not active").waitFor();
      const kept = () => button.evaluate(e => e === document.activeElement);
      assert.ok(await kept(), "still at the same person's menu");
      await more(0, "Activate the account");
      await status.getByText("account is active").waitFor();
      await more(0, "Change permissions");
      await page.getByRole("dialog").getByRole("button", { name: "Save permissions" }).click();
      await status.getByText("Permissions saved").waitFor();
      assert.ok(await kept(), "still there after the permissions window");
    });
    await step("a second change at once, before the new list is here: the row shows the first one, and nobody else is blamed", async () => {
      const assistants = home + "&role=assistant", row = rows.first(), lists = /\/vendor\/staff\?/;
      await visit(page, assistants);
      let go;
      const held = new Promise(done => { go = done; });
      await page.route(lists, async route => { await held; await route.continue(); });
      try {
        await row.getByRole("button", { name: /^Edit/ }).click();
        await form.getByLabel("Full name").fill("Saved At Once");
        await form.getByRole("button", { name: "Save changes" }).click();
        await status.getByText("Saved: Saved At Once").waitFor();
        await row.getByText("Saved At Once").waitFor();
        await more(0, "Stop the account");
        await status.getByText("Saved At Once's account is stopped").waitFor();
        await row.getByText("Not active").waitFor();
        await more(0, "Activate the account");
        await status.getByText("Saved At Once's account is active").waitFor();
        // Each held request goes on first. `unroute` alone sends it on too, and then `continue` comes too late.
      } finally { go(); await page.unrouteAll({ behavior: "wait" }); }
      await visit(page, assistants);
      assert.match(await row.innerText(), /Saved At Once[\s\S]*Active/);
    });
    await step("remove asks first, the safe answer keeps", async () => {
      await visit(page);
      await more(1, "Cancel the invitation");
      const dialog = page.getByRole("dialog");
      assert.equal(await page.evaluate(() => document.activeElement.textContent), "No, keep them");
      await page.waitForTimeout(900);
      await dialog.getByRole("button", { name: "No, keep them" }).click();
      await main.getByText("of 25").waitFor();
      await page.waitForTimeout(900);
      await more(1, "Cancel the invitation");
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
      assert.equal(await page.evaluate(() => document.activeElement.tagName), "H1", "the row is gone, and the keyboard is at the head of the page");
      await visit(page);
    });
    await step("a member from before this page: no name, no email", async () => {
      const id = await rows.nth(4).locator("[data-menu]").getAttribute("data-menu");
      await as(null, "UPDATE team_private.people SET name='', email=NULL, email_key=NULL WHERE id=$1", [id]);
      await visit(page);
      assert.match(await rows.nth(4).innerText(), /No name[\s\S]*Not recorded/);
      await rows.nth(4).getByRole("button", { name: "Edit: No name" }).click();
      await form.getByRole("button", { name: "Save changes" }).click();
      await form.getByText("Enter the full name.").waitFor();
      await form.getByLabel("Full name").fill("Known Now");
      await form.getByRole("button", { name: "Save changes" }).click();
      await status.getByText("Saved: Known Now").waitFor();
      await rows.nth(4).getByText("Known Now").waitFor();
    });
    await step("who may only invite renews an invitation and changes nothing else", async () => {
      const [{ permissions }] = await as(null, "SELECT permissions FROM souqak.memberships WHERE user_id=$1 AND merchant_id='test-one'", [people.vendor.accountId]);
      const hold = names => as(null, "UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1 AND merchant_id='test-one'", [people.vendor.accountId, names]);
      await as(null, "UPDATE team_private.people SET expires_at=now() - interval '1 day' WHERE merchant_id='test-one' AND state='invited'");
      await hold(permissions.filter(name => name !== "vendor.team.manage"));
      try {
        await visit(page, home + "&status=invited");
        assert.ok(await rows.first().getByRole("button", { name: /^Edit/ }).isDisabled());
        await rows.first().getByRole("button", { name: /^More/ }).click();
        assert.deepEqual(await rows.first().locator('[id^="menu-"] button').allInnerTexts(), ["Renew the invitation"]);
        await main.getByRole("button", { name: "Renew the invitation" }).click();
        await status.getByText("is renewed").waitFor();
      } finally { await hold(permissions); }
    });
    assert.deepEqual(errors, []);
    await close();
  }

  /** A broken connection, and somebody else at the same time. Every step presses a second time. */
  async function conflicts() {
    const { page, errors, close } = await open("vendor", "en", 1440);
    page.setDefaultTimeout(12_000);
    const main = page.locator("main"), form = main.locator("form").last(), rows = main.locator("tbody tr"), status = main.locator('[role="status"]').last();
    const calls = "**/api/vendor/team/**", team = "/api/vendor/team/test-one";
    const choose = async (label, option) => { await form.getByRole("combobox", { name: label }).click(); await page.getByRole("option", { name: option, exact: true }).click(); };
    /** The change is saved, and its answer never arrives. */
    const lose = () => page.route(calls, async route => { if (route.request().method() === "POST") await route.fetch(); await route.abort(); });
    /** Somebody else reads the person as they are now, and changes them. */
    const other = (id, change) => page.evaluate(async ([team, id, change, account]) => {
      const headers = { "Content-Type": "application/json", "X-Souqak-Account": account };
      const { result: { people } } = await fetch(team + "?size=50", { headers }).then(answer => answer.json());
      const { revision } = people.find(one => one.id === id);
      return fetch(team + "/" + id, { method: "POST", headers, body: JSON.stringify({ revision, ...change }) }).then(answer => answer.status);
    }, [team, id, change, people.vendor.accountId]);
    const idOf = n => rows.nth(n).locator("[data-menu]").getAttribute("data-menu");
    const stored = id => as(null, "SELECT name, phone, role, state, permissions FROM team_private.people WHERE id=$1", [id]).then(([one]) => one);
    const named = name => as(null, "SELECT id FROM team_private.people WHERE merchant_id='test-one' AND name=$1", [name]).then(found => found.length);

    await step("the connection breaks after Sara is saved, then Omar is typed", async () => {
      await form.getByLabel("Full name").fill("Sara Lost"); await form.getByLabel("Email").fill("sara.lost@example.test");
      await choose("Job role", "Customer service"); await choose("Status", "Active");
      await lose();
      await form.getByRole("button", { name: "Add a person" }).click();
      await status.getByText("The connection broke").waitFor();
      await page.unroute(calls);
      await form.getByLabel("Full name").fill("Omar Next"); await form.getByLabel("Email").fill("omar.next@example.test");
      await form.getByRole("button", { name: "Add a person" }).click();
      await status.getByText("Omar Next is added as invited").waitFor();
      await main.getByText("of 26").waitFor();
      assert.deepEqual([await named("Sara Lost"), await named("Omar Next")], [1, 1]);
    });
    await step("only the name changed after a broken connection: never shown as added when it is not", async () => {
      await visit(page);
      await form.getByLabel("Full name").fill("First Name"); await form.getByLabel("Email").fill("same@example.test");
      await choose("Job role", "Accountant"); await choose("Status", "Active");
      await lose();
      await form.getByRole("button", { name: "Add a person" }).click();
      await status.getByText("The connection broke").waitFor();
      await page.unroute(calls);
      await form.getByLabel("Full name").fill("Second Name");
      await form.getByRole("button", { name: "Add a person" }).click();
      await form.getByText("already in the store").waitFor();
      assert.deepEqual([await named("First Name"), await named("Second Name")], [1, 0]);
    });
    await step("the same words again after a broken connection add nobody twice", async () => {
      await visit(page);
      await form.getByLabel("Full name").fill("Only Once"); await form.getByLabel("Email").fill("once@example.test");
      await choose("Job role", "Accountant"); await choose("Status", "Active");
      await lose();
      await form.getByRole("button", { name: "Add a person" }).click();
      await status.getByText("The connection broke").waitFor();
      await page.unroute(calls);
      await form.getByRole("button", { name: "Add a person" }).click();
      await status.getByText("Only Once is added as invited").waitFor();
      assert.equal(await named("Only Once"), 1);
    });
    await step("the form: somebody else was first, the second press saves", async () => {
      await visit(page);
      const id = await idOf(5);
      await rows.nth(5).getByRole("button", { name: /^Edit/ }).click();
      await form.getByLabel("Full name").fill("Typed Here");
      assert.equal(await other(id, { action: "stop" }), 200);
      const { name, role } = await stored(id);
      assert.equal(await other(id, { action: "edit", name, role, phone: "0599999999" }), 200);
      await form.getByRole("button", { name: "Save changes" }).click();
      await status.getByText("Somebody else changed this first").waitFor();
      assert.match(await status.innerText(), /Phone: 0599999999[\s\S]*Status: Not active/);
      if (out) await page.screenshot({ path: `${out}/en-1440-stale.png` });
      assert.deepEqual([await form.getByLabel("Full name").inputValue(), await form.getByLabel("Phone (optional)").inputValue()], ["Typed Here", "0599999999"]);
      await form.getByRole("button", { name: "Save changes" }).click();
      await status.getByText("Saved: Typed Here").waitFor();
      const { permissions: _, ...now } = await stored(id);
      assert.deepEqual(now, { name: "Typed Here", phone: "+966599999999", role, state: "inactive" });
    });
    await step("the form is open while the same person is activated from the menu: nobody else is blamed, the first press saves", async () => {
      await visit(page);
      const id = await idOf(5);
      await rows.nth(5).getByRole("button", { name: /^Edit/ }).click();
      await form.getByLabel("Full name").fill("Both Here");
      await rows.nth(5).getByRole("button", { name: /^More/ }).click();
      await main.getByRole("button", { name: "Activate the account" }).click();
      await status.getByText("account is active").waitFor();
      assert.equal(await form.getByLabel("Full name").inputValue(), "Both Here");
      await form.getByRole("button", { name: "Save changes" }).click();
      await status.getByText(/Saved: Both Here|Somebody else/).waitFor();
      assert.match(await status.innerText(), /Saved: Both Here/);
      const { name, state } = await stored(id);
      assert.deepEqual([name, state], ["Both Here", "active"]);
    });
    await step("the form: the connection breaks after saving, the second press is not refused", async () => {
      await visit(page);
      const id = await idOf(5);
      await rows.nth(5).getByRole("button", { name: /^Edit/ }).click();
      await form.getByLabel("Full name").fill("Saved Unseen");
      await lose();
      await form.getByRole("button", { name: "Save changes" }).click();
      await status.getByText("The connection broke").waitFor();
      assert.equal(await form.getByLabel("Full name").inputValue(), "Saved Unseen", "nothing typed is lost");
      await page.unroute(calls);
      await form.getByRole("button", { name: "Save changes" }).click();
      await status.getByText("Saved: Saved Unseen").waitFor();
      assert.equal((await stored(id)).name, "Saved Unseen");
    });
    await step("the permissions window: somebody else was first, the second press saves", async () => {
      await visit(page);
      const row = main.locator("tbody tr", { hasText: "Orders manager" }).first(), id = await row.locator("[data-menu]").getAttribute("data-menu");
      await row.getByRole("button", { name: /^More/ }).click();
      await main.getByRole("button", { name: "Change permissions" }).click();
      const dialog = page.getByRole("dialog"), group = name => dialog.locator("fieldset", { hasText: name });
      await group("Reports").getByLabel("Can see").check();
      const { permissions } = await stored(id);
      assert.equal(await other(id, { action: "rights", permissions: permissions.filter(name => name !== "vendor.customer.read") }), 200);
      await dialog.getByRole("button", { name: "Save permissions" }).click();
      await dialog.getByText("Somebody else changed this first").waitFor();
      assert.match(await dialog.getByRole("alert").innerText(), /Customers: Hidden/);
      assert.ok(await group("Customers").getByLabel("Hidden").isChecked() && await group("Reports").getByLabel("Can see").isChecked());
      if (out) await page.screenshot({ path: `${out}/en-1440-permissions-stale.png` });
      await dialog.getByRole("button", { name: "Save permissions" }).click();
      await status.getByText("Permissions saved").waitFor();
      const now = (await stored(id)).permissions;
      assert.deepEqual([now.includes("vendor.report.read"), now.includes("vendor.customer.read")], [true, false]);
    });
    await step("a person who is gone closes the form", async () => {
      await visit(page);
      const id = await idOf(5);
      await rows.nth(5).getByRole("button", { name: /^Edit/ }).click();
      assert.equal(await other(id, { action: "remove" }), 200);
      await form.getByRole("button", { name: "Save changes" }).click();
      await status.getByText("no longer in the store").waitFor();
      await form.getByRole("button", { name: "Add a person" }).waitFor();
    });
    assert.deepEqual(errors.filter(text => !/404|409|ERR_FAILED/.test(text)), []);
    await close();
  }
}
