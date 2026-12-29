import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { expect, test, type Page, type Route } from "@playwright/test";

type Locale = "ar" | "en";
type Filter = "unread" | "favorite";
const words = {
  ar: { find: "تجريبية", link: "الرسائل", unread: "غير مقروءة", favorite: "المفضلة",
    search: "البحث في المحادثات", filters: "تصفية المحادثات", checking: "جارٍ التحقق من الوصول…",
    thread: "المحادثة المفتوحة", back: "العودة إلى المحادثات", denied: "لا يمكنك الوصول إلى المحادثات في هذه الجلسة." },
  en: { find: "Sample", link: "Messages", unread: "Unread", favorite: "Favorite",
    search: "Search conversations", filters: "Filter conversations", checking: "Checking access…",
    thread: "Open conversation", back: "Back to conversations", denied: "Conversations are unavailable in this session." },
};
const candidate = resolve(process.env.SOUQAK_HISTORY_CANDIDATE_DIR ?? process.cwd());
const targetId = "synthetic-boxes";
const targetName = { ar: "صناديق تجريبية", en: "Sample boxes" };
const body = "Synthetic message";
const newBody = "Synthetic Forward message";
const lateFirst = "Synthetic late first detail";
const lateForward = "Synthetic late Forward detail";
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

function newHold(label: string, text = body) {
  return { label, text, seen: latch(), reply: latch(), settled: latch(), refusal: 0, olderList: false };
}

async function replyToHeld(page: Page, route: Route, hold: ReturnType<typeof newHold>,
  send: () => Promise<void>) {
  const request = route.request();
  let finish!: (result: "delivered" | "cancelled" | "failed") => void;
  const outcome = new Promise<"delivered" | "cancelled" | "failed">(resolve => { finish = resolve; });
  const delivered = (finished: typeof request) => { if (finished === request) finish("delivered"); };
  const failed = (finished: typeof request) => {
    if (finished === request) finish(/abort|cancel/iu.test(finished.failure()?.errorText ?? "") ? "cancelled" : "failed");
  };
  page.on("requestfinished", delivered);
  page.on("requestfailed", failed);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    hold.seen.release();
    await hold.reply.promise;
    let replyError: unknown;
    const finishRequest = async () => {
      if (!request.failure()) {
        try { await send(); } catch (error) { replyError = error; }
      }
      if (request.failure()) failed(request);
      return outcome;
    };
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const original = replyError instanceof Error ? replyError.message : String(replyError ?? "none reported");
        reject(new Error(`Held response "${hold.label}" has an unknown end after 2000 ms. Original send error: ${original}`,
          { cause: replyError }));
      }, 2_000);
    });
    const result = await Promise.race([finishRequest(), deadline]);
    console.log(`Held response "${hold.label}": ${result}`);
    if (result === "failed" || (replyError && result !== "cancelled")) {
      const original = replyError instanceof Error ? replyError.message : replyError;
      throw new Error(`Held response "${hold.label}" failed: ${original ?? request.failure()?.errorText ?? "unknown error"}`,
        { cause: replyError });
    }
  } finally {
    clearTimeout(timer);
    page.off("requestfinished", delivered);
    page.off("requestfailed", failed);
    hold.settled.release();
  }
}

async function watchHiddenAfterBack(page: Page, markers: string[]) {
  const watch = await page.evaluateHandle(values => {
    const counts = { frames: 0, visible: [] as string[] };
    let token = 0;
    const sample = () => {
      counts.frames++;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent?.trim();
        if (text && values.includes(text) && !counts.visible.includes(text) &&
          node.parentElement?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) {
          counts.visible.push(text);
        }
      }
      token = requestAnimationFrame(sample);
    };
    window.addEventListener("popstate", () => { token = requestAnimationFrame(sample); }, { once: true });
    return { counts, stop: () => cancelAnimationFrame(token) };
  }, markers);
  return async () => {
    const result = await watch.evaluate(async state => {
      await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
      state.stop();
      return state.counts;
    });
    await watch.dispose();
    expect(result.frames).toBeGreaterThan(0);
    expect(result.visible, "Old message markers visible during a rendered frame").toEqual([]);
  };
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
  const oldListRow = makeRow("synthetic-old-list-only", {
    ar: "محادثة تجريبية من الرد الأقدم", en: "Sample row from the oldest response",
  });
  const items = [...records, makeRow("outside", { ar: "خارج البحث", en: "Outside search" })];
  let accountHold: ReturnType<typeof newHold> | undefined;
  let detailHold: ReturnType<typeof newHold> | undefined;
  let listHold: ReturnType<typeof newHold> | undefined;
  await page.route("**/api/account", async route => {
    const hold = accountHold;
    accountHold = undefined;
    if (!hold) return route.continue();
    await replyToHeld(page, route, hold, () => hold.refusal
      ? route.fulfill({ status: hold.refusal }) : route.continue());
  });
  await page.route(/\/api\/messages(?:\/[^?]+)?(?:\?|$)/u, async route => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    expect(request.headers()["x-souqak-account"]).toBe(person.accountId);
    expect(searchParams.get("business")).toBe("fund");
    if (pathname === "/api/messages") {
      const hold = listHold;
      listHold = undefined;
      const find = (searchParams.get("find") ?? "").toLowerCase();
      const chosen = searchParams.get("show");
      const source = hold?.olderList ? [oldListRow, ...items.slice(1)] : items;
      const conversations = source.filter(row =>
        (chosen !== "unread" || row.unread > 0) && (chosen !== "favorite" || row.favorite) &&
        Object.values(row.subject.title).some(title => title.toLowerCase().includes(find)),
      );
      const send = () => route.fulfill({ json: { result: { conversations, next: null, counts: {
          all: source.length, unread: source.filter(row => row.unread).length,
          favorite: source.filter(row => row.favorite).length, messages: source.reduce((sum, row) => sum + row.unread, 0),
      } } } });
      return hold ? replyToHeld(page, route, hold, send) : send();
    }
    expect(pathname).toBe("/api/messages/" + targetId);
    if (request.method() === "PATCH") {
      expect(request.postDataJSON()).toEqual({ read: 1 });
      target.unread = 0;
      return route.fulfill({ json: { result: {} } });
    }
    const hold = detailHold;
    detailHold = undefined;
    const send = () => route.fulfill({ json: { result: { conversation: target, more: false, online: false,
      typing: false, canSend: false, messages: [{ number: 1, direction: "incoming", text: hold?.text ?? body,
        at: "2026-12-29T09:00:00Z", files: [] }] } } });
    return hold ? replyToHeld(page, route, hold, send) : send();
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
  const restoredList = async (response: Awaited<ReturnType<typeof filteredResponse>>) => {
    await checkAddress();
    expect(offset).toBeGreaterThan(0);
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
  const restore = async (goBack: () => Promise<unknown>) => {
    const requested = filteredResponse();
    // The control leaves Messages, so fail on the navigation before diagnosing the missing list request.
    void requested.catch(() => {});
    await goBack();
    await checkAddress();
    await restoredList(await requested);
  };
  return { main, thread, size, historySize, open, openRow, restore, checkAddress, overview,
    assertActivation, browserBack, pageBack, tapPageBack,
    filteredResponse, restoredList, oldListRow,
    holdDetail: (label = "chat detail", text = body) => (detailHold = newHold(label, text)),
    holdAccount: (label = "access", refusal = 0) => (accountHold = { ...newHold(label), refusal }),
    holdList: (label = "Back list", olderList = false) => (listHold = { ...newHold(label), olderList }) };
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
      const hold = flow.holdDetail("loading chat after Back");
      try {
        await flow.openRow();
        await hold.seen.promise;
        const hidden = await watchHiddenAfterBack(page, [body]);
        await flow.restore(flow.browserBack);
        hold.reply.release();
        await hold.settled.promise;
        await expect(flow.main.getByText(body, { exact: true })).toHaveCount(0);
        await hidden();
      } finally { hold.reply.release(); }
    });
    for (const navigation of ["Forward", "Reload"] as const) {
      test(`${lang} ${navigation} hides content pending access and after refusal`, async ({ page }) => {
        const flow = await prepare(page, lang, "favorite");
        await flow.open();
        const hidden = navigation === "Forward" ? await watchHiddenAfterBack(page, [body]) : undefined;
        if (navigation === "Forward") await flow.restore(flow.browserBack);
        const hold = flow.holdAccount(`${navigation} access refusal`, 403);
        try {
          const returned = navigation === "Forward" ? page.goForward({ waitUntil: "domcontentloaded" })
            : page.reload({ waitUntil: "domcontentloaded" });
          await returned;
          await flow.checkAddress();
          await expect(flow.main.getByRole("heading", { level: 1 })).toBeVisible();
          await hold.seen.promise;
          await expect(flow.main.getByText(body, { exact: true })).toHaveCount(0);
          await expect(flow.thread).toHaveCount(0);
          hold.reply.release();
          await hold.settled.promise;
          await expect(flow.main.getByText(words[lang].denied, { exact: true })).toBeVisible();
          await expect(flow.main.getByText(body, { exact: true })).toHaveCount(0);
          await expect(flow.thread).toHaveCount(0);
          await flow.checkAddress();
          await hidden?.();
        } finally { hold.reply.release(); }
      });
    }
    for (const status of [401, 403]) {
      test(`${lang} fast Forward hides the old chat before access and after ${status}`, async ({ page }) => {
        const flow = await prepare(page, lang, "favorite");
        await flow.open();
        const hidden = await watchHiddenAfterBack(page, [body]);
        const list = flow.holdList("superseded Back list");
        try {
          await flow.browserBack();
          await flow.checkAddress();
          await list.seen.promise;
          const access = flow.holdAccount(`fast Forward refusal ${status}`, status);
          try {
            await page.goForward({ waitUntil: "domcontentloaded" });
            await flow.checkAddress();
            await expect(flow.main.getByRole("heading", { level: 1 })).toBeVisible();
            await access.seen.promise;
            await expect(flow.main.getByText(body, { exact: true })).toHaveCount(0);
            await expect(flow.thread).toHaveCount(0);
            access.reply.release();
            const denied = flow.main.getByText(words[lang].denied, { exact: true });
            await expect(denied).toBeVisible();
            list.reply.release();
            await list.settled.promise;
            await expect(denied).toBeVisible();
            await expect(flow.main.getByText(body, { exact: true })).toHaveCount(0);
            await expect(flow.thread).toHaveCount(0);
            await flow.checkAddress();
            await hidden();
          } finally { access.reply.release(); }
        } finally { list.reply.release(); }
      });
    }
    for (const timing of ["while checking", "after allow"] as const) {
      test(`${lang} late Back list cannot replace Forward ${timing}`, async ({ page }) => {
        const flow = await prepare(page, lang, "favorite");
        await flow.open();
        const hidden = await watchHiddenAfterBack(page, [body]);
        const list = flow.holdList(`superseded Back list ${timing}`);
        try {
          await flow.browserBack();
          await list.seen.promise;
          const access = flow.holdAccount("Forward access allow");
          const detail = flow.holdDetail("fresh Forward detail", newBody);
          try {
            await page.goForward();
            await access.seen.promise;
            const checking = flow.main.getByRole("status").filter({ hasText: words[lang].checking });
            const fresh = flow.thread.getByText(newBody, { exact: true });
            await expect(checking).toBeVisible();
            await expect(flow.thread).toHaveCount(0);
            const allow = async () => {
              access.reply.release();
              await detail.seen.promise;
              detail.reply.release();
              await expect(fresh).toBeVisible();
              await expect(flow.thread.getByRole("heading", { name: targetName[lang], exact: true })).toBeFocused();
            };
            if (timing === "after allow") await allow();
            const focused = await page.evaluateHandle(() => document.activeElement);
            list.reply.release();
            await list.settled.promise;
            await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
            expect(await focused.evaluate(element => element === document.activeElement)).toBe(true);
            await focused.dispose();
            if (timing === "while checking") {
              await expect(checking).toBeVisible();
              await expect(flow.thread).toHaveCount(0);
              await allow();
            } else {
              await expect(fresh).toBeVisible();
            }
            await flow.checkAddress();
            await hidden();
          } finally { access.reply.release(); detail.reply.release(); }
        } finally { list.reply.release(); }
      });
    }
    for (const source of ["first opening", "earlier Forward"] as const) {
      test(`${lang} detail from ${source} stays hidden after refusal and another Back`, async ({ page }) => {
        const flow = await prepare(page, lang, "favorite");
        const marker = source === "first opening" ? lateFirst : lateForward;
        const hidden = await watchHiddenAfterBack(page, [body, marker]);
        const stale = source === "first opening" ? flow.holdDetail(source, marker) : undefined;
        let late = stale;
        try {
          if (stale) {
            await flow.openRow();
            await stale.seen.promise;
          } else {
            await flow.open();
          }
          await flow.restore(flow.browserBack);
          if (!late) {
            late = flow.holdDetail(source, marker);
            await page.goForward();
            await late.seen.promise;
            await flow.restore(flow.browserBack);
          }
          const refusal = flow.holdAccount("later Forward refusal", 403);
          try {
            await page.goForward();
            await refusal.seen.promise;
            refusal.reply.release();
            await expect(flow.main.getByText(words[lang].denied, { exact: true })).toBeVisible();
            await flow.browserBack();
            await flow.checkAddress();
            late.reply.release();
            await late.settled.promise;
            await expect(flow.main.getByText(marker, { exact: true })).toHaveCount(0);
            await expect(flow.thread).toHaveCount(0);
            await hidden();
          } finally { refusal.reply.release(); }
        } finally { late?.reply.release(); }
      });
    }
    test(`${lang} Back Forward Back keeps the newest list after older answers`, async ({ page }) => {
      const flow = await prepare(page, lang, "favorite");
      await flow.open();
      const hidden = await watchHiddenAfterBack(page, [body]);
      const earliest = flow.holdList("first Back list", true);
      try {
        await flow.browserBack();
        await earliest.seen.promise;
        const middle = flow.holdAccount("superseded Forward access");
        try {
          await page.goForward();
          await middle.seen.promise;
          const newest = flow.holdList("newest Back list");
          try {
            const response = flow.filteredResponse();
            void response.catch(() => {});
            await flow.browserBack();
            await newest.seen.promise;
            newest.reply.release();
            const restored = await response;
            await flow.restoredList(restored);
            middle.reply.release();
            await middle.settled.promise;
            earliest.reply.release();
            await earliest.settled.promise;
            await hidden();
            await flow.restoredList(restored);
            await expect(flow.main.getByText(flow.oldListRow.subject.title[lang], { exact: true })).toHaveCount(0);
          } finally { newest.reply.release(); }
        } finally { middle.reply.release(); }
      } finally { earliest.reply.release(); }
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
