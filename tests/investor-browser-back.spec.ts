import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

type Locale = "ar" | "en";
type Filter = "unread" | "favorite";
const words = {
  ar: { find: "تجريبية", link: "الرسائل", unread: "غير مقروءة", favorite: "المفضلة",
    search: "البحث في المحادثات", filters: "تصفية المحادثات",
    thread: "المحادثة المفتوحة", back: "العودة إلى المحادثات", denied: "لا يمكنك الوصول إلى المحادثات في هذه الجلسة." },
  en: { find: "Sample", link: "Messages", unread: "Unread", favorite: "Favorite",
    search: "Search conversations", filters: "Filter conversations",
    thread: "Open conversation", back: "Back to conversations", denied: "Conversations are unavailable in this session." },
};
const candidate = resolve(process.env.SOUQAK_HISTORY_CANDIDATE_DIR ?? process.cwd());
const targetId = "synthetic-boxes";
const targetName = { ar: "صناديق تجريبية", en: "Sample boxes" };
const body = "Synthetic message";
let server: ChildProcess | undefined;
let origin: string;
let port: number;
let person: { email: string; password: string; accountId: string };

test.beforeAll(async ({ browser }) => {
  console.log("Chrome", browser.version());
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const address = probe.address();
  if (!address || typeof address === "string") throw new Error("Expected a loopback port");
  port = address.port;
  await new Promise<void>((done, reject) => probe.close(error => error ? reject(error) : done()));
  origin = `http://127.0.0.1:${port}`;
  // Seed the production CLI's in-process synthetic database. Credentials cross IPC only.
  const seed = `
    import { pathToFileURL } from "node:url";
    const { openTestPeople } = await import(pathToFileURL(process.cwd() + "/tests/fixtures/test-people.mjs").href);
    const fixture = await openTestPeople({ origin: process.env.SOUQAK_DASHBOARD_ORIGIN });
    const person = fixture.people.shopper;
    await fixture.as(null, "INSERT INTO souqak.stores (id, active, kind) VALUES ('fund', true, 'investor')");
    await fixture.as(null, "INSERT INTO souqak.memberships SELECT $1, 'fund', true, array_agg(name) FROM souqak.permissions WHERE kind='business' AND split_part(name,'.',1) IN ('investor','business')", [person.accountId]);
    process.send(person);
  `;
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(SOUQAK_|DATABASE_|PG|NODE_OPTIONS$)/u.test(name)));
  server = fork(resolve(candidate, "node_modules/next/dist/bin/next"), ["start", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: candidate, stdio: ["ignore", "inherit", "inherit", "ipc"],
    execArgv: ["--import", "data:text/javascript," + encodeURIComponent(seed)],
    env: { ...env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", SOUQAK_MESSAGES: "1", SOUQAK_LOCAL_CONVERSATIONS: "1",
      SOUQAK_DASHBOARD_ORIGIN: origin },
  });
  person = await Promise.race([
    once(server, "message").then(([value]) => value),
    once(server, "exit").then(([code]) => { throw new Error(`next start exited before readiness (${code})`); }),
  ]);
  await expect.poll(async () => {
    try { return (await fetch(origin + "/investor/home", { signal: AbortSignal.timeout(500) })).ok; }
    catch { return false; }
  }, { timeout: 12_000 }).toBe(true);
});

test.afterAll(async () => {
  if (!server) return;
  if (server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, "exit");
    server.kill("SIGTERM");
    await stopped;
  }
  await expect.poll(async () => {
    try { await fetch(origin, { signal: AbortSignal.timeout(500) }); return false; }
    catch { return true; }
  }).toBe(true);
  console.log("Closed loopback port", port);
});

function latch() {
  let release!: () => void;
  const promise = new Promise<void>(done => { release = done; });
  return { promise, release };
}

async function prepare(page: Page, lang: Locale, filter: Filter, phone = true) {
  const copy = words[lang];
  const signedIn = await page.request.post(origin + "/api/account/sign-in", {
    headers: { origin }, data: { email: person.email, password: person.password },
  });
  expect(signedIn.ok()).toBe(true);
  const makeRow = (id: string, title: Record<Locale, string>) => ({
    id, subject: { title }, counterparty: { kind: "business", name: { ar: "شريك تجريبي", en: "Sample partner" } },
    favorite: filter === "favorite", unread: 1,
  });
  const target = makeRow(targetId, targetName);
  const records = Array.from({ length: 24 }, (_, i) =>
    makeRow(`synthetic-extra-${i}`, { ar: `محادثة تجريبية ${i}`, en: `Sample conversation ${i}` }));
  records.splice(14, 0, target);
  const items = [...records, makeRow("outside", { ar: "خارج البحث", en: "Outside search" })];
  let accountHold: ReturnType<typeof newHold> | undefined;
  let detailHold: ReturnType<typeof newHold> | undefined;
  let listHold: ReturnType<typeof newHold> | undefined;
  function newHold() { return { seen: latch(), reply: latch(), settled: latch(), refuse: false }; }
  await page.route("**/api/account", async route => {
    const hold = accountHold;
    if (hold) {
      hold.seen.release();
      await hold.reply.promise;
      if (hold.refuse) return route.fulfill({ status: 403 });
    }
    await route.continue();
  });
  await page.route(/\/api\/messages(?:\/[^?]+)?(?:\?|$)/u, async route => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    expect(request.headers()["x-souqak-account"]).toBe(person.accountId);
    expect(searchParams.get("business")).toBe("fund");
    if (pathname === "/api/messages") {
      const hold = listHold;
      if (hold) { hold.seen.release(); await hold.reply.promise; }
      const find = (searchParams.get("find") ?? "").toLowerCase();
      const chosen = searchParams.get("show");
      const conversations = items.filter(row =>
        (chosen !== "unread" || row.unread > 0) && (chosen !== "favorite" || row.favorite) &&
        Object.values(row.subject.title).some(title => title.toLowerCase().includes(find)),
      );
      try {
        await route.fulfill({ json: { result: { conversations, next: null, counts: {
          all: items.length, unread: items.filter(row => row.unread).length,
          favorite: items.filter(row => row.favorite).length, messages: items.reduce((sum, row) => sum + row.unread, 0),
        } } } });
      } catch (error) {
        if (!hold || !request.failure()?.errorText.includes("ABORTED")) throw error;
      } finally {
        hold?.settled.release();
      }
      return;
    }
    expect(pathname).toBe("/api/messages/" + targetId);
    if (request.method() === "PATCH") {
      expect(request.postDataJSON()).toEqual({ read: 1 });
      target.unread = 0;
      return route.fulfill({ json: { result: {} } });
    }
    const hold = detailHold;
    if (hold) { hold.seen.release(); await hold.reply.promise; }
    try {
      await route.fulfill({ json: { result: { conversation: target, more: false, online: false,
        typing: false, canSend: false, messages: [{ number: 1, direction: "incoming", text: body,
          at: "2026-12-29T09:00:00Z", files: [] }] } } });
    } catch (error) {
      if (!hold || !request.failure()?.errorText.includes("ABORTED")) throw error;
    } finally {
      hold?.settled.release();
    }
  });
  await page.goto(origin + "/investor/home?lang=" + lang);
  const entry = page.getByRole("link", { name: copy.link, exact: true });
  if (phone) await entry.tap();
  else await entry.click();
  const main = page.getByRole("main");
  const list = main.locator("section").filter({ has: page.locator("#conversation-search") }).locator("ul");
  const search = main.getByRole("searchbox", { name: copy.search, exact: true });
  const pressed = main.getByRole("group", { name: copy.filters, exact: true })
    .getByRole("button", { name: copy[filter], exact: true });
  const thread = main.getByRole("region", { name: copy.thread });
  const row = list.getByRole("button").filter({ has: page.getByText(targetName[lang], { exact: true }) });
  await search.fill(copy.find);
  const filteredResponse = () => page.waitForResponse(response => {
    const { pathname, searchParams } = new URL(response.url());
    return response.request().method() === "GET" && pathname === "/api/messages" &&
      searchParams.get("find") === copy.find && searchParams.get("show") === filter;
  }, { timeout: 3_000 });
  const [filtered] = await Promise.all([filteredResponse(), phone ? pressed.tap() : pressed.click()]);
  expect(filtered.ok()).toBe(true);
  await expect(list.locator("li strong")).toHaveText(records.map(item => item.subject.title[lang]));
  await row.scrollIntoViewIfNeeded();
  const scroll = () => list.evaluate(element => element.scrollTop);
  const offset = await scroll();
  const historySize = () => page.evaluate(() => history.length);
  const size = await historySize();
  const messages = origin + "/investor/conversations?lang=" + lang;
  const overview = origin + "/investor/home?lang=" + lang;
  const checkAddress = async () => {
    await expect(page).toHaveURL(messages);
    const address = decodeURIComponent(page.url());
    for (const privateText of [targetId, targetName[lang], copy.find]) expect(address).not.toContain(privateText);
  };
  const openRow = () => phone ? row.tap() : row.click();
  const assertActivation = async () => {
    expect(await page.evaluate(() => navigator.userActivation.hasBeenActive)).toBe(true);
  };
  const browserBack = async () => {
    await assertActivation();
    await page.goBack();
  };
  const pageBack = thread.getByRole("button", { name: copy.back, exact: true });
  const tapPageBack = async () => {
    await assertActivation();
    await pageBack.tap();
  };
  const open = async () => {
    await openRow();
    await expect(thread.getByText(body, { exact: true })).toBeVisible();
    await checkAddress();
  };
  const restore = async (goBack: () => Promise<unknown>) => {
    expect(offset).toBeGreaterThan(0);
    const requested = filteredResponse();
    // The control leaves Messages, so fail on the navigation before diagnosing the missing list request.
    void requested.catch(() => {});
    await goBack();
    await checkAddress();
    const response = await requested;
    expect(response.ok()).toBe(true);
    expect([...new URL(response.url()).searchParams].sort()).toEqual([
      ["business", "fund"], ["find", copy.find], ["show", filter],
    ]);
    await expect(thread).toHaveCount(0);
    await expect(search).toHaveValue(copy.find);
    await expect(pressed).toHaveAttribute("aria-pressed", "true");
    await expect(list.locator("li strong")).toHaveText(records.filter(item => filter === "favorite" || item !== target)
      .map(item => item.subject.title[lang]));
    await expect.poll(scroll).toBe(offset);
    if (filter === "favorite") await expect(row).toBeFocused();
    else { await expect(row).toHaveCount(0); await expect(search).toBeFocused(); }
  };
  return { main, thread, size, historySize, open, openRow, restore, checkAddress, overview,
    assertActivation, browserBack, pageBack, tapPageBack,
    holdDetail: () => (detailHold = newHold()), holdAccount: () => (accountHold = newHold()),
    holdList: () => (listHold = newHold()) };
}

test.describe("INV-015 phone browser history", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  for (const lang of ["ar", "en"] as const) {
    for (const filter of ["unread", "favorite"] as const) {
      test(`${lang} ${filter} browser Back restores the list, then goes to Overview`, async ({ page }, testInfo) => {
        const flow = await prepare(page, lang, filter);
        await flow.open();
        await flow.restore(flow.browserBack);
        await page.screenshot({ path: testInfo.outputPath(`restored-${lang}-${filter}.png`) });
        expect(await flow.historySize()).toBe(flow.size + 1);
        await flow.browserBack();
        await expect(page).toHaveURL(flow.overview);
        await expect(page.getByTestId("investor-home")).toBeVisible();
      });
    }
    test(`${lang} one page Back tap consumes the chat step`, async ({ page }) => {
      const flow = await prepare(page, lang, "favorite");
      await flow.open();
      expect(await flow.historySize()).toBe(flow.size + 1);
      await flow.restore(flow.tapPageBack);
      expect(await flow.historySize()).toBe(flow.size + 1);
      await flow.browserBack();
      await expect(page).toHaveURL(flow.overview);
      await expect(page.getByTestId("investor-home")).toBeVisible();
    });
    test(`${lang} two page Back taps consume one chat step`, async ({ page }) => {
      const flow = await prepare(page, lang, "favorite");
      await flow.open();
      expect(await flow.historySize()).toBe(flow.size + 1);
      await flow.pageBack.scrollIntoViewIfNeeded();
      const bounds = await flow.pageBack.boundingBox();
      if (!bounds) throw new Error("Expected the phone Back button to be visible");
      const [x, y] = [bounds.x + bounds.width / 2, bounds.y + bounds.height / 2];
      const list = flow.holdList();
      try {
        await flow.restore(async () => {
          await flow.assertActivation();
          await page.touchscreen.tap(x, y);
          await flow.assertActivation();
          await page.touchscreen.tap(x, y);
          list.reply.release();
        });
      } finally { list.reply.release(); }
      expect(await flow.historySize()).toBe(flow.size + 1);
      await flow.browserBack();
      await expect(page).toHaveURL(flow.overview);
      await expect(page.getByTestId("investor-home")).toBeVisible();
    });
    test(`${lang} browser Back cancels a loading chat`, async ({ page }) => {
      const flow = await prepare(page, lang, "favorite");
      const hold = flow.holdDetail();
      try {
        await flow.openRow();
        await hold.seen.promise;
        await flow.restore(flow.browserBack);
        hold.reply.release();
        await hold.settled.promise;
        await expect(flow.main.getByText(body, { exact: true })).toHaveCount(0);
      } finally { hold.reply.release(); }
    });
    for (const navigation of ["Forward", "Reload"] as const) {
      test(`${lang} ${navigation} hides content pending access and after refusal`, async ({ page }) => {
        const flow = await prepare(page, lang, "favorite");
        await flow.open();
        if (navigation === "Forward") await flow.restore(flow.browserBack);
        const hold = flow.holdAccount();
        try {
          const returned = navigation === "Forward" ? page.goForward({ waitUntil: "domcontentloaded" })
            : page.reload({ waitUntil: "domcontentloaded" });
          await returned;
          await flow.checkAddress();
          await expect(flow.main.getByRole("heading", { level: 1 })).toBeVisible();
          await hold.seen.promise;
          await expect(flow.main.getByText(body, { exact: true })).toHaveCount(0);
          await expect(flow.thread).toHaveCount(0);
          hold.refuse = true;
          hold.reply.release();
          await expect(flow.main.getByText(words[lang].denied, { exact: true })).toBeVisible();
          await expect(flow.main.getByText(body, { exact: true })).toHaveCount(0);
          await expect(flow.thread).toHaveCount(0);
          await flow.checkAddress();
        } finally { hold.reply.release(); }
      });
    }
    test(`${lang} Forward during Back restoration hides the old chat before access and after refusal`, async ({ page }) => {
      const flow = await prepare(page, lang, "favorite");
      await flow.open();
      const list = flow.holdList();
      try {
        await flow.browserBack();
        await flow.checkAddress();
        await list.seen.promise;
        const access = flow.holdAccount();
        try {
          await page.goForward({ waitUntil: "domcontentloaded" });
          await flow.checkAddress();
          await expect(flow.main.getByRole("heading", { level: 1 })).toBeVisible();
          await access.seen.promise;
          await expect(flow.main.getByText(body, { exact: true })).toHaveCount(0);
          await expect(flow.thread).toHaveCount(0);
          access.refuse = true;
          access.reply.release();
          const denied = flow.main.getByText(words[lang].denied, { exact: true });
          await expect(denied).toBeVisible();
          list.reply.release();
          await list.settled.promise;
          await expect(denied).toBeVisible();
          await expect(flow.main.getByText(body, { exact: true })).toHaveCount(0);
          await expect(flow.thread).toHaveCount(0);
          await flow.checkAddress();
        } finally { access.reply.release(); }
      } finally { list.reply.release(); }
    });
  }
});

test.describe("INV-015 desktop browser history", () => {
  test.use({ viewport: { width: 1366, height: 900 } });
  for (const lang of ["ar", "en"] as const) {
    test(`${lang} opening a desktop chat adds no history step`, async ({ page }) => {
      const flow = await prepare(page, lang, "favorite", false);
      await flow.open();
      expect(await flow.historySize()).toBe(flow.size);
    });
  }
});
