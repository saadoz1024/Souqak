// Run locally with Node 24 and Chrome. All requests use the mounted app and an embedded database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { createServer } from "node:http";
import { test } from "node:test";
import { chromium, expect } from "@playwright/test";
import next from "next";
import { conversationLabels, expectOpenChatDuringListChanges } from "./fixtures/investor-open-chat.mjs";
import { checkControlFont, checkReadexI006, observeFontRequests } from "./fixtures/investor-readex-browser.mjs";
import { checkInvestorDenialAndOverview } from "./fixtures/investor-denial-overview.mjs";
import { checkInvestorDetail } from "./fixtures/investor-detail-browser.mjs";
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

const matrixOutput = process.env.SOUQAK_INV015_I006_CAPTURES;
const captureWords = {
  ar: { entry: "الرسائل", all: "الكل", favorite: "المفضلة", empty: "لا توجد محادثات.", loading: "جارٍ التحقق من الوصول…" },
  en: { entry: "Messages", all: "All", favorite: "Favorite", empty: "There are no conversations.", loading: "Checking access…" },
};

// The three synthetic rows from capture-i006.mjs. Stress rows repeat the same labels.
const captureRows = [
  { id: "paper", name: label("ورق الرياض", "Riyadh Paper"), subject: label("عرض توريد الورق في الصباح", "Morning paper supply offer"), unread: 2, favorite: true },
  { id: "clay", name: label("خزف الوادي", "Valley Ceramics"), subject: label("كتالوج الخزف", "Ceramics catalogue"), unread: 1, favorite: false },
  { id: "fabric", name: label("نسيج جدة", "Jeddah Textiles"), subject: label("عينات النسيج", "Textile samples"), unread: 0, favorite: true },
];
const captureSizes = [[1440, 1221], [1366, 900], [390, 844]];

function stressRows() {
  const long = words => label((words.ar + " ").repeat(8).trim(), (words.en + " ").repeat(8).trim());
  return Array.from({ length: 30 }, (_, index) => {
    const row = captureRows[index % captureRows.length];
    return { ...row, id: `${row.id}-${index}`, name: long(row.name), subject: long(row.subject) };
  });
}

function captureList(rows, show, lang) {
  return {
    conversations: rows.filter(row => show === "all" ||
      (show === "unread" ? row.unread > 0 : row.favorite)).map(row => ({
      id: row.id, subject: { title: row.subject }, counterparty: { kind: "business", name: row.name },
      unread: row.unread, favorite: row.favorite,
      last: { text: row.subject[lang], at: "2026-12-29T08:25:00Z", direction: "incoming", files: 0 },
    })),
    next: null,
    counts: {
      all: rows.length,
      unread: rows.filter(row => row.unread > 0).length,
      favorite: rows.filter(row => row.favorite).length,
      messages: rows.reduce((total, row) => total + row.unread, 0),
    },
  };
}

async function captureTeardown(close) {
  const deadline = AbortSignal.timeout(10_000);
  let rejectOnTimeout;
  const timeout = new Promise((_, reject) => {
    rejectOnTimeout = () => reject(new Error("I006 fixture teardown exceeded 10 seconds"));
    deadline.addEventListener("abort", rejectOnTimeout, { once: true });
  });
  try {
    await Promise.race([close(), timeout]);
  } finally {
    deadline.removeEventListener("abort", rejectOnTimeout);
  }
}

async function captureI006({ browser, session, investor, origin, output }) {
  await mkdir(output, { recursive: true });
  const authenticated = await session(investor);
  const storageState = await authenticated.context.storageState();
  await authenticated.context.close();
  for (const lang of ["ar", "en"]) {
    const words = captureWords[lang];
    for (const [width, height] of captureSizes) {
      const mobile = width === 390;
      const context = await browser.newContext({
        storageState, viewport: { width, height }, isMobile: mobile, hasTouch: mobile, reducedMotion: "reduce",
      });
      const loading = Promise.withResolvers();
      try {
        await context.addCookies([{ name: "souqak-lang", value: lang, url: origin }]);
        const page = await context.newPage();
        page.setDefaultTimeout(10_000);
        const errors = [];
        page.on("pageerror", error => errors.push(error.name));
        const shot = name => page.screenshot({
          path: join(output, `${lang}-${width}-${name}.png`), animations: "disabled", timeout: 5_000,
        });
        const listRequest = request => {
          const url = new URL(request.url());
          return url.origin === origin && url.pathname === "/api/messages" && request.method() === "GET";
        };

        let rows = [];
        let holdFirstList = true;
        const rejectedTerm = "بحث تجريبي مرفوض";
        await page.route(listRequestUrl, async route => {
          const request = route.request();
          const { searchParams } = new URL(request.url());
          const show = searchParams.get("show") ?? "all";
          if (!listRequest(request) || searchParams.get("business") !== "fund" || request.headers()["x-souqak-account"] !== investor.accountId ||
              !["all", "unread", "favorite"].includes(show) || searchParams.has("before")) {
            await route.abort();
            return;
          }
          const term = searchParams.get("find") ?? "";
          if (term === rejectedTerm) return route.fulfill({
            status: 400, json: { error: "invalid", fields: { find: "invalid" } },
          });
          const result = captureList(rows.filter(row =>
            !term || row.name[lang].includes(term) || row.subject[lang].includes(term)), show, lang);
          if (holdFirstList) {
            holdFirstList = false;
            await loading.promise;
          }
          await route.fulfill({ json: { result } });
        });

        function listRequestUrl(url) {
          return url.origin === origin && url.pathname === "/api/messages";
        }

        await page.goto(origin + "/investor/home");
        const address = `/investor/conversations?lang=${lang}`;
        const entry = page.getByRole("main").getByRole("link", { name: words.entry, exact: true });
        await expect(entry).toHaveAttribute("href", address, { timeout: 10_000 });
        await entry.scrollIntoViewIfNeeded();
        if (lang === "ar" && width === 1440) await shot("dashboard-entry");
        await Promise.all([page.waitForRequest(listRequest), entry.click()]);
        await expect(page).toHaveURL(origin + address);
        const listRows = page.locator("main ul li");
        await expect(page.getByRole("status").filter({ hasText: words.loading })).toBeVisible();
        await expect(listRows).toHaveCount(0);
        await shot("loading");
        loading.resolve();
        await expect(page.getByText(words.empty, { exact: true })).toBeVisible();
        await expect(listRows).toHaveCount(0);
        await shot("empty-inbox");

        rows = captureRows;
        await page.reload();
        await expect(listRows).toHaveCount(3);
        const filter = name => page.getByRole("button", { name, exact: true });
        const assertRows = async names => {
          await expect(listRows).toHaveCount(names.length);
          for (const name of names) await expect(listRows.getByText(name, { exact: true })).toBeVisible();
        };
        const unread = filter(screens[lang].unread);
        await unread.click();
        await expect(unread).toHaveAttribute("aria-pressed", "true");
        await assertRows([captureRows[0].name[lang], captureRows[1].name[lang]]);
        await shot("unread");
        const favorite = filter(words.favorite);
        await favorite.click();
        await expect(favorite).toHaveAttribute("aria-pressed", "true");
        await assertRows([captureRows[0].name[lang], captureRows[2].name[lang]]);
        await shot("favourites");

        if (lang === "ar" && width === 1440) {
          const search = page.getByRole("searchbox", { name: "البحث في المحادثات" });
          const typedArabic = "في الصباح";
          await search.fill(typedArabic);
          await expect(search).toHaveValue(typedArabic);
          await assertRows([captureRows[0].name.ar]);
          const clear = page.getByRole("button", { name: "مسح البحث" });
          await expect(clear).toBeVisible();
          await shot("arabic-search-clear");
          await clear.click();
          await expect(search).toHaveValue("");
          await expect(search).toBeFocused();
          await search.fill(rejectedTerm);
          const retry = page.getByRole("button", { name: "إعادة المحاولة" });
          await expect(retry).toBeVisible();
          await shot("rejected-search");
          const retried = page.waitForResponse(response =>
            listRequest(response.request()) && new URL(response.url()).searchParams.get("find") === rejectedTerm);
          const [rejectedAgain] = await Promise.all([retried, retry.click()]);
          assert.equal(rejectedAgain.status(), 400);
          await expect(search).toHaveValue(rejectedTerm);
          await expect(search).toHaveAttribute("aria-invalid", "true");
          await clear.click();
          await expect(search).toHaveValue("");
          await assertRows([captureRows[0].name.ar, captureRows[2].name.ar]);

          const releaseOlder = Promise.withResolvers();
          const paper = captureList(captureRows.slice(0, 1), "all", lang).conversations[0];
          paper.unread = 0;
          await page.route("**/api/messages/paper?*", async route => {
            const older = new URL(route.request().url()).searchParams.has("before");
            if (older) await releaseOlder.promise;
            return route.fulfill({ json: { result: {
              conversation: paper,
              messages: [{
                number: older ? 1 : 2, direction: "incoming", text: older ? "رسالة تجريبية أقدم" : "رسالة تجريبية حديثة",
                at: "2026-12-29T13:25:00Z", files: [],
              }],
              more: !older,
            } } });
          });
          try {
            await listRows.first().getByRole("button").click();
            await expect(page.getByRole("button", { name: "رسائل أقدم" })).toBeVisible();
            await page.getByRole("button", { name: "رسائل أقدم" }).click();
            await expect(page.getByRole("status").filter({ hasText: "جارٍ تحميل الرسائل الأقدم…" })).toBeVisible();
            await expect(page.getByText("رسالة تجريبية حديثة", { exact: true })).toBeVisible();
            await shot("loading-older-messages");
          } finally {
            releaseOlder.resolve();
          }
          await expect(page.getByText("رسالة تجريبية أقدم", { exact: true })).toBeVisible();
          await page.getByRole("button", { name: screens.ar.back }).click();
          await assertRows([captureRows[0].name.ar, captureRows[2].name.ar]);
        }

        rows = stressRows();
        const all = filter(words.all);
        await all.click();
        await expect(all).toHaveAttribute("aria-pressed", "true");
        await expect(listRows).toHaveCount(30);
        await expect(listRows.first().getByText(rows[0].name[lang], { exact: true })).toBeVisible();
        await shot("long-names-long-list");
        assert.deepEqual(errors, []);
        if (lang === "ar" && width === 1440) {
          await page.route("**/api/messages/paper-0?*", route => route.fulfill({ status: 404 }));
          await listRows.first().getByRole("button").click();
          await expect(page.getByText("هذه المحادثة غير متاحة.", { exact: true })).toBeVisible();
          await shot("refused-conversation");
        }
        console.log(`${lang} ${width}×${height}: I006 capture states verified`);
      } finally {
        loading.resolve();
        await captureTeardown(() => context.close());
      }
    }
  }
}

test("mounted investor search and durable unread", { timeout: 180_000 }, async t => {
  const cleanup = new AsyncDisposableStack();
  await using teardown = { [Symbol.asyncDispose]: () => matrixOutput
    ? captureTeardown(() => cleanup.disposeAsync())
    : cleanup.disposeAsync() };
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
  const app = next({ dev: process.env.SOUQAK_INV015_PRODUCTION !== "1", webpack: true,
    hostname: host, port, httpServer: server, quiet: true });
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

  const browser = await chromium.launch(process.env.SOUQAK_INV015_BUNDLED_CHROMIUM === "1" ? {} : { channel: "chrome" });
  cleanup.defer(() => browser.close());
  async function session(person, options) {
    const context = await browser.newContext(options);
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
  if (matrixOutput) {
    await captureI006({ browser, session, investor, origin, output: matrixOutput });
    return;
  }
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

  if (process.env.SOUQAK_INV015_FONT_CHECK === "1") {
    const storageState = await investorContext.storageState();
    for (const [lang, width] of [["ar", 1440], ["en", 1440], ["ar", 390], ["en", 390]]) {
      await t.test(`I006 Readex bytes and field hints (${lang}, ${width})`, async () => {
        const ar = lang === "ar";
        const context = await browser.newContext({ storageState, viewport: { width, height: width === 390 ? 844 : 900 } });
        try {
          const page = await context.newPage();
          const fonts = observeFontRequests(page, origin);
          await page.goto(origin + "/investor/conversations?lang=" + lang);
          const row = page.locator("main ul li").filter({ hasText: paper[lang] });
          const thread = page.getByRole("region", { name: ar ? "المحادثة المفتوحة" : "Open conversation" });
          const search = page.getByRole("textbox", { name: ar ? "البحث في المتجر" : "Search the store" });
          await expect(search).toHaveAttribute("placeholder", ar
            ? "ابحث عن منتج أو علامة تجارية هنا" : "Search for a product or brand here");
          const composer = page.getByRole("textbox", {
            name: ar ? "إرسال الرسائل غير متاح هنا" : "Sending messages is unavailable here",
          });
          const hints = await checkReadexI006(page, {
            lang, title: page.getByRole("heading", { level: 1 }), row: row.getByText(paper[lang], { exact: true }),
            bubble: thread.getByText("First message", { exact: true }), search, composer,
            openThread: () => row.getByRole("button").click(),
          });
          const contrast = await Promise.all([search, composer].map(locator => locator.evaluate(element => {
            const luminance = color => {
              const channels = color.match(/\d+(?:\.\d+)?/g).slice(0, 3).map(value => {
                const level = Number(value) / 255;
                return level <= 0.04045 ? level / 12.92 : ((level + 0.055) / 1.055) ** 2.4;
              });
              return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
            };
            const foreground = luminance(getComputedStyle(element, "::placeholder").color);
            const background = luminance(getComputedStyle(element).backgroundColor);
            return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
          })));
          assert.ok(contrast.every(ratio => ratio >= 4.5), JSON.stringify(contrast));
          t.diagnostic(JSON.stringify({ lang, width, hints, contrast, fonts: await fonts.verify(lang) }));
          fonts.close();
        } finally {
          await context.close();
        }
      });
    }
    for (const lang of ["ar", "en"]) {
      await t.test(`Vendor control does not load I006 Readex (${lang})`, async () => {
        const context = await browser.newContext();
        try {
          const page = await context.newPage();
          const fonts = observeFontRequests(page, origin);
          await page.goto(origin + "/vendor/conversations?lang=" + lang);
          await checkControlFont(page.getByRole("heading", { level: 1 }), lang);
          await fonts.verify(lang, true);
          fonts.close();
        } finally {
          await context.close();
        }
      });
    }
  }

  await checkInvestorDenialAndOverview(t, { browser, origin });

  for (const lang of ["ar", "en"]) {
    await t.test(`INV-015 keeps the open chat when the desktop list changes (${lang})`, async () => {
      const page = await investorContext.newPage();
      try {
        await page.setViewportSize({ width: 1366, height: 900 });
        await page.goto(origin + "/investor/conversations?lang=" + lang);
        await expectOpenChatDuringListChanges(page, {
          paperName: paper[lang], clayName: clay[lang],
          paperMessage: "First message", clayMessage: "Second message", labels: conversationLabels[lang],
        });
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
      const heldFilter = Promise.withResolvers();
      const reachedFilter = Promise.withResolvers();
      const filterPath = url => url.pathname === "/api/messages" && url.searchParams.get("show") === "unread";
      await page.route(filterPath, async route => {
        reachedFilter.resolve();
        await heldFilter.promise;
        await route.fallback();
      });
      try {
        await Promise.all([reachedFilter.promise, unread.click()]);
        await expect(nextPage).toBeDisabled();
        await expect(rows).toHaveCount(30);
      } finally {
        heldFilter.resolve();
        await page.unroute(filterPath);
      }
      await expect(nextPage).toBeEnabled();
      const resetFilter = page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname === "/api/messages" && url.searchParams.get("show") === "all";
      });
      await Promise.all([resetFilter, page.getByRole("button", { name: "All", exact: true }).click()]);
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
      await expect(rows).toHaveCount(2);
      await expect(late).toHaveCount(0);
      await expect(search).toBeFocused();
      await firstPage.click();
      await expect(rows).toHaveCount(30);
      await nextPage.click();
      await expect(rows).toHaveCount(2);
      await expect(late).toHaveCount(0);

      await search.fill("Pagination\u0001");
      await expect(search).toHaveAttribute("aria-invalid", "true");
      await expect(search).toHaveValue("Pagination\u0001");
      await page.getByRole("button", { name: "Clear search" }).click();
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

  await checkInvestorDetail(t, {
    origin, sql, addPerson: fixture.addPerson, session, investor, paperId,
    sendPaperReply: text => write(mill, supplier, `/api/messages/${paperId}?business=paper-mill`, { text }),
    output: process.env.SOUQAK_INV015_CAPTURES,
  });
});
