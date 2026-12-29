// Run locally with Node 24 and Chrome. All requests use the mounted app and an embedded database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { chromium, expect } from "@playwright/test";
import next from "next";
import { openTestPeople } from "./fixtures/test-people.mjs";

const host = "127.0.0.1";
const label = (ar, en) => ({ ar, en });
const paper = label("مصنع الورق", "Paper Mill");
const clay = label("مصنع الطين", "Clay Mill");
const screens = {
  en: { clear: "Clear search", unread: "Unread", miss: "No conversations match your search or filters.",
    denied: "Conversations are unavailable in this session.", back: "Back to conversations" },
  ar: { clear: "مسح البحث", unread: "غير مقروءة", miss: "لا توجد محادثات تطابق البحث أو التصفية.",
    denied: "لا يمكنك الوصول إلى المحادثات في هذه الجلسة.", back: "العودة إلى المحادثات" },
};

test("mounted investor search and durable unread", { timeout: 180_000 }, async t => {
  await using cleanup = new AsyncDisposableStack();
  let handle;
  const server = createServer((req, res) => {
    if (!handle) return res.writeHead(503).end();
    return handle(req, res);
  });
  server.listen(0, host);
  await once(server, "listening");
  const { port } = server.address();
  const origin = `http://${host}:${port}`;
  const fixture = await openTestPeople({ origin });
  cleanup.defer(() => fixture.close());
  for (const [name, value] of Object.entries({
    SOUQAK_MESSAGES: "1",
    SOUQAK_LOCAL_CONVERSATIONS: "1",
    SOUQAK_DASHBOARD_ORIGIN: origin,
  })) {
    const previous = process.env[name];
    process.env[name] = value;
    cleanup.defer(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
  const app = next({ dev: true, webpack: true, hostname: host, port, httpServer: server, quiet: true });
  cleanup.defer(() => app.close());
  cleanup.defer(async () => {
    const closing = new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    server.closeAllConnections();
    await closing;
  });
  await app.prepare();
  handle = app.getRequestHandler();

  const sql = (query, values) => fixture.as(null, query, values);
  const { shopper: investor, twoStores: colleague, vendor: outsider, closedStore: supplier } = fixture.people;
  for (const [id, kind] of [["fund", "investor"], ["rival", "investor"], ["paper-mill", "supplier"], ["clay-mill", "supplier"]]) {
    await sql("INSERT INTO souqak.stores (id, active, kind) VALUES ($1,true,$2)", [id, kind]);
  }
  for (const [person, business, kind] of [[investor, "fund", "investor"], [colleague, "fund", "investor"],
    [outsider, "rival", "investor"], [supplier, "paper-mill", "supplier"]]) {
    await sql(`INSERT INTO souqak.memberships
      SELECT $1, $2, true, array_agg(name) FROM souqak.permissions
      WHERE kind='business' AND split_part(name,'.',1) IN ($3,'business')`, [person.accountId, business, kind]);
  }
  for (const [id, name] of [["paper-mill", paper], ["clay-mill", clay]]) {
    await sql(`INSERT INTO directory.profiles (merchant_id, kind, profile, active) VALUES ($1,'supplier',$2,true)`,
      [id, { id: `listed-${id}`, name, city: label("الرياض", "Riyadh"), products: [], category: label("مواد", "Goods"),
        rating: 4, minimumHalalas: 100 }]);
  }
  await sql("UPDATE directory.profiles SET listed=true, approved_revision=revision");

  const browser = await chromium.launch({ channel: "chrome" });
  cleanup.defer(() => browser.close());
  async function session(person) {
    const context = await browser.newContext();
    const signIn = async () => {
      const response = await context.request.post(origin + "/api/account/sign-in", {
        headers: { origin }, data: { email: person.email, password: person.password },
      });
      assert.equal(response.status(), 200);
    };
    await signIn();
    return { context, signIn };
  }
  async function write(context, person, path, data) {
    const response = await context.request.post(origin + path, {
      headers: { origin, "x-souqak-account": person.accountId },
      data: { key: randomUUID(), ...data },
    });
    assert.equal(response.status(), 201);
    return (await response.json()).result.conversation;
  }
  const start = (context, person, business, id, text) =>
    write(context, person, `/api/messages?business=${business}`, { subject: { kind: "directory", id }, text });
  const { context: investorContext, signIn: signInInvestor } = await session(investor);
  const mill = (await session(supplier)).context;
  const rival = (await session(outsider)).context;
  const paperId = await start(investorContext, investor, "fund", "listed-paper-mill", "First message");
  await start(investorContext, investor, "fund", "listed-clay-mill", "Second message");
  const rivalId = await start(rival, outsider, "rival", "listed-paper-mill", "Outside this investor");
  const rivalCookies = await rival.cookies();
  await rival.close();

  await t.test("an authorized investor opens stored messages from the dashboard link", async () => {
    const page = await investorContext.newPage();
    const dashboard = origin + "/investor/home";
    const menu = page.getByRole("link", { name: "الرسائل", exact: true });
    const setRead = granted => sql(`UPDATE souqak.memberships
      SET permissions = CASE WHEN $2 THEN array_append(permissions, 'business.message.read')
                            ELSE array_remove(permissions, 'business.message.read') END
      WHERE user_id = $1 AND merchant_id = 'fund'`, [investor.accountId, granted]);
    try {
      await page.goto(dashboard);
      await expect(menu).toHaveAttribute("href", "/investor/conversations?lang=ar");
      const initialList = page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname === "/api/messages" && url.searchParams.get("business") === "fund";
      });
      const [listResponse] = await Promise.all([initialList, menu.click()]);
      assert.equal(listResponse.status(), 200);
      await expect(page).toHaveURL(origin + "/investor/conversations?lang=ar");
      await expect(page.getByRole("heading", { name: "الدردشات" })).toBeVisible();
      await expect(page.getByRole("button", { name: /مصنع الورق/ })).toBeVisible();

      await setRead(false);
      try {
        await page.goto(dashboard);
        await expect(menu).toHaveCount(0);
      } finally {
        await setRead(true);
      }
    } finally {
      await page.close();
    }
  });

  for (const [lang, width] of [["en", 1366], ["ar", 390], ["ar", 1366], ["en", 390]]) {
    await t.test(`${lang} ${width}px`, async () => {
      const words = screens[lang];
      const page = await investorContext.newPage();
      try {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        const reply = `التقرير جاهز — Fixture reply ${lang} ${width}`;
        await write(mill, supplier, `/api/messages/${paperId}?business=paper-mill`, { text: reply });
        const errors = [];
        const localApi = [];
        page.on("pageerror", error => errors.push(error.name));
        page.on("request", request => {
          if (new URL(request.url()).pathname === "/api/local-conversations") localApi.push(request.method());
        });
        const address = `${origin}/investor/conversations?lang=${lang}`;
        const rows = page.locator("main ul li");
        const search = page.getByRole("searchbox");
        const paperRow = rows.filter({ hasText: paper[lang] });
        const list = async (find, show, act) => {
          const replied = page.waitForResponse(response => {
            const url = new URL(response.url());
            return url.pathname === "/api/messages" && (url.searchParams.get("find") ?? "") === find &&
              (url.searchParams.get("show") ?? "all") === show;
          });
          const [response] = await Promise.all([replied, act()]);
          assert.equal(response.status(), 200);
        };
        const scoped = page.waitForResponse(response => response.url() === origin + "/api/account");
        await list("", "all", () => page.goto(address));
        assert.equal((await scoped).status(), 200);
        await expect(page.getByRole("main")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
        await expect(rows).toHaveCount(2);
        await expect(paperRow).toContainText(words.unread);
        await list("", "all", () => page.reload());
        await expect(paperRow).toContainText(words.unread);

        // Search a stored message that isn't rendered in the list, then clear under the unread filter.
        const term = lang === "ar" ? "التقرير" : `Fixture reply ${lang} ${width}`;
        await list(term, "all", () => search.fill(term));
        await expect(rows).toHaveCount(1);
        await expect(paperRow).toBeVisible();
        const unread = page.getByRole("button", { name: words.unread, exact: true });
        await list(term, "unread", () => unread.click());
        await list("Outside this investor", "unread", () => search.fill("Outside this investor"));
        await expect(page.getByText(words.miss)).toBeVisible();
        const clear = page.getByRole("button", { name: words.clear });
        await list("", "unread", () => clear.click());
        await expect(search).toHaveValue("");
        await expect(search).toBeFocused();
        await expect(unread).toHaveAttribute("aria-pressed", "true");
        await expect(rows).toHaveCount(1);
        await expect(paperRow).toContainText(words.unread);
        if (process.env.SOUQAK_INV015_CAPTURES) {
          await page.screenshot({ path: `${process.env.SOUQAK_INV015_CAPTURES}/inv015-stored-${lang}-${width}.png` });
        }

        const marked = page.waitForResponse(response => response.request().method() === "PATCH" &&
          new URL(response.url()).pathname === `/api/messages/${paperId}`);
        const [saved] = await Promise.all([marked, paperRow.getByRole("button").click()]);
        assert.equal(saved.status(), 200);
        await expect(page.getByRole("region", {
          name: lang === "ar" ? "المحادثة المفتوحة" : "Open conversation",
        }).getByText(reply)).toBeVisible();
        await list("", "unread", () => page.getByRole("button", { name: words.back }).click());
        await expect(rows).toHaveCount(0);
        await list("", "all", () => page.reload());
        await expect(rows).toHaveCount(2);
        await expect(paperRow).not.toContainText(words.unread);
        // Reuse the signed-in context across viewports and check a fresh sign-in once.
        if (lang === "en" && width === 1366) {
          await signInInvestor();
          await list("", "all", () => page.reload());
          await expect(paperRow).not.toContainText(words.unread);
        }
        const forbidden = await investorContext.request.get(`${origin}/api/messages/${rivalId}?business=fund`, {
          headers: { "x-souqak-account": investor.accountId },
        });
        assert.equal(forbidden.status(), 404);
        assert.deepEqual(localApi, []);
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
  }

  await t.test("stored search and unread paging across 33 matching conversations", async () => {
    // The six oldest rows share a timestamp, crossing both the full and filtered page boundaries.
    await sql(`WITH seeded AS (
      INSERT INTO messaging.conversations
        (id, subject_kind, subject_id, title_en, asker_business, answerer, last_number, asked, search, last_at)
      SELECT ('00000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'directory', 'fixture-' || i, 'Pagination batch ' || lpad(i::text, 2, '0'),
        'fund', 'paper-mill', 2, 1, 'pagination batch ' || lpad(i::text, 2, '0'),
        now() - interval '1 day' + greatest(i, 6) * interval '1 second'
      FROM generate_series(1, 33) i
      RETURNING id, last_at
    )
    INSERT INTO messaging.messages (conversation_id, number, by_asker, asked, sender, request_key, body, sent_at)
    SELECT id, 1, true, 1, $1, gen_random_uuid(), 'Fixture question', last_at - interval '1 second' FROM seeded
    UNION ALL
    SELECT id, 2, false, 1, $2, gen_random_uuid(), 'Fixture answer', last_at FROM seeded`,
    [investor.accountId, supplier.accountId]);

    const page = await investorContext.newPage();
    try {
      const address = origin + "/investor/conversations?lang=en";
      const rows = page.locator("main ul li");
      const search = page.getByRole("searchbox");
      const unread = page.getByRole("button", { name: "Unread", exact: true });
      const nextPage = page.getByRole("button", { name: "Next page" });
      const firstPage = page.getByRole("button", { name: "First page" });
      const late = rows.filter({ hasText: "Pagination batch 01" });
      const titles = () => rows.locator("strong").allTextContents();

      await page.goto(address);
      await expect(rows).toHaveCount(30);
      await expect(late).toHaveCount(0);
      await nextPage.click();
      await expect(rows).toHaveCount(5);
      await expect(late).toBeVisible();

      await search.fill("Pagination batch 01");
      await expect(rows).toHaveCount(1);
      await expect(late).toBeVisible();
      await expect(firstPage).toHaveCount(0);

      await search.fill("Pagination batch");
      await expect(rows).toHaveCount(30);
      const first = await titles();
      await nextPage.click();
      await expect(rows).toHaveCount(3);
      const second = await titles();
      assert.deepEqual([...first, ...second], Array.from({ length: 33 }, (_, i) =>
        `Pagination batch ${String(33 - i).padStart(2, "0")}`));
      await expect(nextPage).toHaveCount(0);

      await unread.click();
      await expect(rows).toHaveCount(30);
      await expect(firstPage).toHaveCount(0);
      await nextPage.click();
      await expect(rows).toHaveCount(3);
      await expect(late).toContainText("Unread");
      await firstPage.click();
      await expect(rows).toHaveCount(30);
      await expect(search).toHaveValue("Pagination batch");
      await expect(unread).toHaveAttribute("aria-pressed", "true");
      await nextPage.click();
      await expect(late).toHaveCount(1);
      await late.getByRole("button").click();
      await expect(page.getByRole("region", { name: "Open conversation" }).getByText("Fixture answer")).toBeVisible();
      await page.getByRole("button", { name: screens.en.back }).click();
      await expect(rows).toHaveCount(30);
      await nextPage.click();
      await expect(rows).toHaveCount(2);
      await expect(late).toHaveCount(0);

      await search.fill("Pagination\u0001");
      await expect(search).toHaveAttribute("aria-invalid", "true");
      await expect(search).toHaveValue("Pagination\u0001");
      await page.getByRole("button", { name: "Try again" }).click();
      await expect(search).toHaveValue("");
      await expect(search).toBeFocused();
      await expect(unread).toHaveAttribute("aria-pressed", "true");
      await expect(rows).toHaveCount(30);
      await nextPage.click();
      await expect(rows).toHaveCount(2);

      // Refresh an already-open page when this account gains a second eligible fund.
      await sql(`INSERT INTO souqak.memberships (user_id, merchant_id, active, permissions)
        SELECT user_id, 'rival', true, permissions FROM souqak.memberships WHERE user_id=$1 AND merchant_id='fund'`,
      [investor.accountId]);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(page.getByText(screens.en.denied)).toBeVisible();
      await expect(rows).toHaveCount(0);
      await sql("DELETE FROM souqak.memberships WHERE user_id=$1 AND merchant_id='rival'", [investor.accountId]);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(search).toHaveValue("");
      await expect(unread).toHaveAttribute("aria-pressed", "false");
      await expect(rows).toHaveCount(30);
      await nextPage.click();
      await expect(rows).toHaveCount(5);

      // The open page still holds a fund cursor when a different account takes over its session.
      await investorContext.addCookies(rivalCookies);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(page.getByText(screens.en.denied)).toBeVisible();
      await expect(rows).toHaveCount(0);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(search).toHaveValue("");
      await expect(unread).toHaveAttribute("aria-pressed", "false");
      await expect(rows).toHaveCount(1);
      await expect(rows.first()).toContainText(paper.en);
      await expect(firstPage).toHaveCount(0);
      await search.fill("Pagination batch");
      await expect(page.getByText(screens.en.miss)).toBeVisible();
    } finally {
      await page.close();
    }
  });

  await investorContext.close();
  const stillUnread = await session(colleague);
  const page = await stillUnread.context.newPage();
  await page.goto(origin + "/investor/conversations?lang=en");
  const originalPaper = page.locator("main ul li")
    .filter({ has: page.getByText("Conversation", { exact: true }) })
    .filter({ hasText: paper.en });
  await expect(originalPaper).toContainText(screens.en.unread);
  await page.getByRole("searchbox").fill("Pagination batch 01");
  await expect(page.locator("main ul li")).toHaveCount(1);
  await expect(page.locator("main ul li").first()).toContainText("Unread");
  await stillUnread.context.close();

  const guest = await browser.newPage();
  await guest.goto(origin + "/investor/conversations?lang=en");
  await expect(guest.getByText(screens.en.denied)).toBeVisible();
  await expect(guest.getByRole("searchbox")).toHaveCount(0);
});
