import { expect, test, type Page, type Route } from "@playwright/test";

type Locale = "ar" | "en";
type Filter = "unread" | "favorite";
const targetId = "synthetic-boxes";
const subject = { ar: "صناديق تجريبية", en: "Sample boxes" };
const partner = { ar: "شريك تجريبي", en: "Sample partner" };
const labels = {
  ar: { find: "تجريبية", unread: "غير مقروءة", favorite: "المفضلة", group: "تصفية المحادثات",
    search: "البحث في المحادثات", thread: "المحادثة المفتوحة" },
  en: { find: "Sample", unread: "Unread", favorite: "Favorite", group: "Filter conversations",
    search: "Search conversations", thread: "Open conversation" },
};

test.use({ channel: "chrome", headless: true, viewport: { width: 390, height: 844 },
  isMobile: true, hasTouch: true, reducedMotion: "reduce" });

function gate() {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { promise, release: resolve };
}

function holdReply() {
  return { seen: gate(), reply: gate(), settled: gate(), refuse: false };
}

async function prepare(page: Page, lang: Locale, filter: Filter) {
  const words = labels[lang];
  const target = { id: targetId, subject: { title: subject },
    counterparty: { kind: "business", name: partner }, favorite: true, unread: 1 };
  const rows = Array.from({ length: 24 }, (_, index) => ({
    ...target, id: `synthetic-extra-${index}`,
    subject: { title: { ar: `محادثة تجريبية ${index}`, en: `Sample conversation ${index}` } },
  }));
  rows.splice(14, 0, target);
  let accountHold: ReturnType<typeof holdReply> | undefined;
  let detailHold: ReturnType<typeof holdReply> | undefined;
  await page.route((url) => url.pathname === "/api/account", async (route) => {
    const hold = accountHold;
    if (hold) {
      hold.seen.release();
      await hold.reply.promise;
      if (hold.refuse) return route.fulfill({ status: 403 });
    }
    return route.fulfill({ json: { result: { accountId: "synthetic-investor", businesses: [
      { id: "synthetic-fund", active: true, permissions: ["investor.metrics.read", "business.message.read"] },
    ] } } });
  });
  await page.route((url) => /^\/api\/messages(?:\/[^/]+)?$/.test(url.pathname), async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    expect(request.headers()["x-souqak-account"]).toBe("synthetic-investor");
    expect(url.searchParams.get("business")).toBe("synthetic-fund");
    if (url.pathname === "/api/messages") {
      const find = (url.searchParams.get("find") ?? "").toLowerCase();
      const show = url.searchParams.get("show");
      const conversations = rows.filter((row) =>
        (show !== "unread" || row.unread > 0) && (show !== "favorite" || row.favorite) &&
        Object.values(row.subject.title).some((title) => title.toLowerCase().includes(find)));
      const unread = rows.filter((row) => row.unread > 0).length;
      return route.fulfill({ json: { result: { conversations, next: null,
        counts: { all: rows.length, unread, favorite: rows.length, messages: unread } } } });
    }
    expect(url.pathname).toBe(detail);
    if (request.method() === "PATCH") {
      expect(request.postDataJSON()).toEqual({ read: 1 });
      target.unread = 0;
      return route.fulfill({ json: { result: {} } });
    }
    const hold = detailHold;
    try {
      if (hold) {
        hold.seen.release();
        await hold.reply.promise;
      }
      await route.fulfill({ json: { result: { conversation: target, more: false, online: false,
        typing: false, canSend: false, messages: [{ number: 1, direction: "incoming", text: threadBody,
          at: "2026-12-29T09:00:00Z", files: [] }] } } });
    } catch (error) {
      if (!hold || !request.failure()?.errorText.includes("ABORTED")) throw error;
    } finally {
      hold?.settled.release();
    }
  });
  await page.goto(`/investor/conversations?lang=${lang}`);
  const address = page.url();
  const main = page.getByRole("main");
  const search = main.getByRole("searchbox", { name: words.search, exact: true });
  const pressed = main.getByRole("group", { name: words.group, exact: true }).getByRole("button", {
    name: new RegExp(`^${words[filter]}(?:\\s*\\([0-9٠-٩]+\\))?$`),
  });
  const thread = main.getByRole("region", { name: words.thread, exact: true });
  const list = main.getByRole("list").filter({ has: page.getByRole("listitem").filter({ hasText: partner[lang] }) });
  const row = list.getByRole("button").filter({ has: page.getByText(subject[lang], { exact: true }) });
  const filtered = () => page.waitForResponse((entry) => {
    const url = new URL(entry.url());
    return entry.request().method() === "GET" && url.pathname === "/api/messages" &&
      url.searchParams.get("find") === words.find && url.searchParams.get("show") === filter;
  }, { timeout: 6000 });
  await search.fill(words.find);
  const [filterReply] = await Promise.all([filtered(), pressed.click()]);
  expect(filterReply.ok()).toBe(true);
  await expect(list.getByRole("listitem")).toHaveCount(25);
  await row.scrollIntoViewIfNeeded();
  const scroll = () => list.evaluate((element) => element.scrollTop);
  const offset = await scroll();
  expect(offset).toBeGreaterThan(0);
  const historySize = () => page.evaluate(() => history.length);
  const size = await historySize();

  return {
    main, search, list, row, thread, size, historySize,
    checkAddress: async () => { await expect(page).toHaveURL(address); },
    open: async () => {
      await row.click();
      await expect(thread.getByText(threadBody, { exact: true })).toBeVisible();
      await expect(page).toHaveURL(address);
    },
    restore: async (back: () => Promise<unknown>) => {
      const [reply] = await Promise.all([filtered(), back()]);
      expect(reply.ok()).toBe(true);
      await expect(page).toHaveURL(address);
      await expect(thread).toHaveCount(0);
      await expect(search).toHaveValue(words.find);
      await expect(pressed).toHaveAttribute("aria-pressed", "true");
      const remains = filter === "favorite" || target.unread > 0;
      await expect(list.getByRole("listitem")).toHaveCount(remains ? 25 : 24);
      await expect.poll(scroll).toBe(offset);
      if (remains) await expect(row).toBeFocused();
      else {
        await expect(row).toHaveCount(0);
        await expect(search).toBeFocused();
      }
    },
    holdAccount: () => (accountHold = holdReply()),
    holdDetail: () => (detailHold = holdReply()),
  };
}
const threadBody = "Synthetic message";
const detail = "/api/messages/synthetic-boxes";
const account = "/api/account";
const focus = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));
const marker = (page: Page) => page.evaluate(() => window.history.state?.souqakInvestorThread === true);

function getResponse(page: Page, path: string, status: number) {
  const response = page.waitForResponse((entry) =>
    entry.request().method() === "GET" && new URL(entry.url()).pathname === path,
  { timeout: 6000 }).then(async (entry) => {
    expect(entry.status()).toBe(status);
    expect(await entry.finished()).toBeNull();
  });
  void response.catch(() => {});
  return response;
}

async function focusDetail(page: Page) {
  const reply = getResponse(page, detail, 200);
  await Promise.all([reply, focus(page)]);
}

test.describe("INV-015 phone focus refresh and history", () => {
  for (const lang of ["ar", "en"] as const) {
    test(`${lang} phone focus refresh before Back and after Back and Forward uses one chat entry`, async ({ page }) => {
      const flow = await prepare(page, lang, "favorite");
      await flow.open();
      await focusDetail(page);
      await flow.restore(() => page.goBack());
      expect(await marker(page)).toBe(false);

      const list = getResponse(page, "/api/messages", 200);
      await Promise.all([list, focus(page)]);
      await expect(flow.row).toBeFocused();
      await expect(flow.thread).toHaveCount(0);
      expect(await flow.historySize()).toBe(flow.size + 1);

      const held = flow.holdAccount();
      try {
        await Promise.all([held.seen.promise, page.goForward()]);
        // Queue focus while Forward is still checking access, then allow the valid reply.
        await focus(page);
        await expect(flow.main.getByText(threadBody, { exact: true })).toHaveCount(0);
        await expect(flow.thread).toHaveCount(0);
        held.reply.release();
        await expect(flow.thread.getByText(threadBody, { exact: true })).toBeVisible();
      } finally {
        held.reply.release();
      }
      await focusDetail(page);
      expect(await marker(page)).toBe(true);
      expect(await flow.historySize()).toBe(flow.size + 1);
      await flow.restore(() => page.goBack());
    });

    test(`${lang} phone Back discards a pending focus refresh of an already open chat`, async ({ page }) => {
      const flow = await prepare(page, lang, "favorite");
      await flow.open();
      const held = flow.holdDetail();
      try {
        await Promise.all([held.seen.promise, focus(page)]);
        await flow.restore(() => page.goBack());
        const list = flow.list;
        const offset = await list.evaluate((element) => element.scrollTop);
        const query = await flow.search.inputValue();
        held.reply.release();
        await held.settled.promise;
        await page.evaluate(() => new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done()))));
        await expect(flow.thread).toHaveCount(0);
        await expect(flow.main.getByText(threadBody, { exact: true })).toHaveCount(0);
        await expect(flow.row).toBeFocused();
        await expect(flow.search).toHaveValue(query);
        await expect(list).toHaveJSProperty("scrollTop", offset);
      } finally {
        held.reply.release();
      }
    });

    test(`${lang} phone Back after refreshing a read chat restores Unread and focuses search`, async ({ page }) => {
      const flow = await prepare(page, lang, "unread");
      const endpoint = (url: URL) => url.pathname === detail;
      const withholdReadMark = async (route: Route) => {
        if (route.request().method() === "PATCH") await route.fulfill({ status: 503 });
        else await route.fallback();
      };
      // Leave the target unread on initial open. The existing fixture persists the mark on refresh.
      await page.route(endpoint, withholdReadMark);
      try {
        await flow.open();
      } finally {
        await page.unroute(endpoint, withholdReadMark);
      }
      const marked = page.waitForResponse((entry) =>
        entry.request().method() === "PATCH" && new URL(entry.url()).pathname === detail,
      { timeout: 6000 });
      const [, markResponse] = await Promise.all([focusDetail(page), marked]);
      expect(markResponse.status()).toBe(200);
      expect(await markResponse.finished()).toBeNull();
      await flow.restore(() => page.goBack());
      await expect(flow.search).toBeFocused();
      await expect(flow.row).toHaveCount(0);
      expect(await marker(page)).toBe(false);
    });

    test(`${lang} phone Back after focus refresh refuses access does not restore old rows or focus`, async ({ page }) => {
      const flow = await prepare(page, lang, "favorite");
      await flow.open();
      await expect(flow.thread.getByRole("heading", { level: 2 })).toBeFocused();
      const held = flow.holdAccount();
      const denied = flow.main.getByRole("heading", {
        name: lang === "ar" ? "لا يمكنك الوصول إلى المحادثات في هذه الجلسة." :
          "Conversations are unavailable in this session.",
        exact: true,
      });
      try {
        const refusal = getResponse(page, account, 403);
        await Promise.all([held.seen.promise, focus(page)]);
        held.refuse = true;
        held.reply.release();
        await refusal;
        await expect(denied).toBeFocused();
        expect(await marker(page)).toBe(true);
        await page.goBack();
        await flow.checkAddress();
        expect(await marker(page)).toBe(false);
        await expect(denied).toBeFocused();
        await expect(flow.row).toHaveCount(0);
        await expect(flow.search).toHaveCount(0);
        await expect(flow.thread).toHaveCount(0);
      } finally {
        held.reply.release();
      }
    });
  }
});
