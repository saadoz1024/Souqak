import { registerInvestorRefreshSuccessChecks } from "./fixtures/investor-refresh-success";
import { registerInvestorRefreshFailureChecks } from "./fixtures/investor-refresh-failure";
import { registerInvestorRefreshRaceChecks } from "./fixtures/investor-refresh-races";
import { checkUnreadCopy } from "./fixtures/unread-copy.mjs";
import { unreadCases } from "./fixtures/unread-copy-fixture.mjs";
import { registerInvestorRefreshChecks } from "./fixtures/investor-refresh";
import { expect, test, type Page } from "@playwright/test";
import {
  FACTORY_CONTACT_UNAVAILABLE_REASON,
  type ConversationArea,
  type ConversationDetailItem,
  type ConversationListItem,
  type ConversationsRequest,
} from "../lib/conversations-contract";

const sessionPath = "/api/dashboard/session";
const apiPath = "/api/local-conversations";
const instance = "a".repeat(32);
const scopeHeaders = { "X-Conversation-Generation": "b".repeat(32) };
const boxes: ConversationListItem = {
  id: "synthetic-boxes",
  subject: { en: "Sample boxes", ar: "صناديق تجريبية" },
  counterparty: { en: "Sample partner A", ar: "شريك تجريبي أ" },
  unread: true,
  favorite: false,
};
const fabrics: ConversationListItem = {
  id: "synthetic-fabrics",
  subject: { en: "Sample fabrics", ar: "أقمشة تجريبية" },
  counterparty: { en: "Sample partner B", ar: "شريك تجريبي ب" },
  unread: false,
  favorite: true,
};
const thread: ConversationDetailItem = {
  ...boxes,
  messages: [
    {
      id: "synthetic-message",
      direction: "incoming",
      text: { en: "Synthetic message", ar: "رسالة تجريبية" },
    },
  ],
};

test.describe("local conversations UI with synthetic network fixtures", () => {
  test.skip(
    process.env.SOUQAK_LOCAL_CONVERSATIONS !== "1",
    "Requires an explicitly enabled loopback build.",
  );

  async function mockReads(page: Page, area: ConversationArea) {
    const requests: ConversationsRequest[] = [];
    let sessionAvailable = true;
    let allowed = true;
    let detailAvailable = true;
    let activeInstance = instance;
    let activeGeneration = scopeHeaders["X-Conversation-Generation"];
    await page.route("**" + sessionPath, async (route) => {
      expect(route.request().method()).toBe("GET");
      if (!sessionAvailable) return route.fulfill({ status: 403 });
      return route.fulfill({
        status: 204,
        headers: {
          "X-Session-Instance": activeInstance,
          "X-Session-Remaining-Ms": "120000",
        },
      });
    });
    await page.route("**" + apiPath, async (route) => {
      expect(route.request().method()).toBe("POST");
      expect(route.request().headers()["x-session-instance"]).toBe(
        activeInstance,
      );
      const body: ConversationsRequest = route.request().postDataJSON();
      requests.push(body);
      const generation = route.request().headers()["x-conversation-generation"];
      if (generation && generation !== activeGeneration) return route.fulfill({ status: 403 });
      if (body.action === "list") {
        expect(body).toEqual({ action: "list" });
        return allowed
          ? route.fulfill({ headers: scopeHeaders, json: { area, items: [boxes, fabrics] } })
          : route.fulfill({ status: 403 });
      }
      expect(body).toEqual({ action: "detail", id: boxes.id });
      if (!allowed) return route.fulfill({ status: 403 });
      if (!detailAvailable) return route.fulfill({ status: 404 });
      const after = route.request().headers()["x-conversation-after"];
      if (after) {
        expect(after).toBe(thread.messages[0].id);
        return route.fulfill({
          headers: { ...scopeHeaders, "X-Conversation-Resumed": "true" },
          json: { area, item: { ...thread, messages: [] } },
        });
      }
      return route.fulfill({ headers: scopeHeaders, json: { area, item: thread } });
    });
    return {
      requests,
      loseSession: () => {
        sessionAvailable = false;
      },
      denyConversationAccess: () => {
        allowed = false;
      },
      removeDetail: () => {
        detailAvailable = false;
      },
      rotate: () => {
        activeInstance = "b".repeat(32);
      },
      replaceScope: () => {
        activeGeneration = "c".repeat(32);
      },
    };
  }

  async function mockInvestorReads(page: Page, extraRows = 0) {
    const lists: [string, string][] = [];
    let signedIn = true;
    let detailAvailable = true;
    let failed = false;
    let searchRejections = 0;
    const stored = (item: ConversationListItem) => ({
      id: item.id,
      subject: { title: item.subject },
      counterparty: { kind: "business", name: item.counterparty },
      favorite: item.favorite,
      unread: Number(item.unread),
      last: { text: item === boxes ? "Sample shipment is ready." : "Sample fabric details.",
        at: "2026-12-29T09:00:00Z", files: 0, direction: "incoming" },
    });
    await page.route("**/api/account", route => route.fulfill({
      json: { result: { accountId: "synthetic-investor", businesses: [
        { id: "synthetic-fund", active: true, permissions: ["investor.metrics.read", "business.message.read"] },
      ] } },
    }));
    await page.route(/\/api\/messages(?:\/[^?]+)?(?:\?|$)/, route => {
      const { pathname, searchParams } = new URL(route.request().url());
      expect(route.request().headers()["x-souqak-account"]).toBe("synthetic-investor");
      expect(searchParams.get("business")).toBe("synthetic-fund");
      if (!signedIn) return route.fulfill({ status: 401 });
      if (failed) return route.fulfill({ status: 503 });
      if (pathname !== "/api/messages") {
        const item = [boxes, fabrics].find(entry => pathname === `/api/messages/${entry.id}`);
        expect(item).toBeDefined();
        if (!item) return route.fulfill({ status: 404 });
        if (!detailAvailable) return route.fulfill({ status: 404 });
        if (route.request().method() === "PATCH") return route.fulfill({ json: { result: {} } });
        return route.fulfill({ json: { result: {
          conversation: stored(item), more: false, online: false, typing: false, canSend: false,
          messages: [{ number: 1, direction: "incoming", text: item === boxes ? "Sample shipment is ready." : "Sample fabric details.",
            at: "2026-12-29T09:00:00Z", files: [] }],
        } } });
      }
      const find = searchParams.get("find") ?? "";
      const show = searchParams.get("show") ?? "all";
      lists.push([find, show]);
      if (find && searchRejections > 0) {
        searchRejections--;
        return route.fulfill({ status: 400, json: { error: "invalid", fields: { find: "invalid" } } });
      }
      const padding = Array.from({ length: extraRows }, (_, index) => ({
        ...fabrics, id: "synthetic-extra-" + index,
        subject: { ar: "محادثة تجريبية " + index, en: "Sample conversation " + index },
      }));
      const items = [...padding, boxes, fabrics].filter(item =>
        (show !== "unread" || item.unread) &&
        (show !== "favorite" || item.favorite) &&
        Object.values(item.subject).some(name => name.toLowerCase().includes(find.toLowerCase())),
      );
      return route.fulfill({ json: { result: { conversations: items.map(stored), next: null,
        counts: { all: 2 + extraRows, unread: 1, favorite: 1 + extraRows, messages: 1 } } } });
    });
    return {
      lists,
      rejectSearches: (count: number) => { searchRejections = count; },
      loseSession: () => { signedIn = false; },
      fail: () => { failed = true; },
      removeDetail: () => { detailAvailable = false; },
    };
  }

  test.describe("INV-015 desktop behavior", () => {
    for (const [lang, rejectedAttempts] of [["ar", 1], ["en", 1], ["ar", 2]] as const) {
      test(`INV-015 keyboard retries the same rejected search (${lang}, ${rejectedAttempts} rejections)`, async ({ page }) => {
        const ar = lang === "ar";
        const query = boxes.subject[lang];
        const mock = await mockInvestorReads(page);
        mock.rejectSearches(rejectedAttempts);
        await page.goto(`/investor/conversations?lang=${lang}`);
        const search = page.getByRole("searchbox", { name: ar ? "البحث في المحادثات" : "Search conversations" });
        const retry = page.getByRole("button", { name: ar ? "إعادة المحاولة" : "Try again" });
        const other = page.getByRole("button", { name: new RegExp(fabrics.subject[lang]) });
        await expect(other).toBeVisible();
        await search.fill(query);
        await expect(search).toHaveAttribute("aria-invalid", "true");
        const initialRequests = mock.lists.length;

        for (let attempt = 1; attempt <= rejectedAttempts; attempt++) {
          const response = page.waitForResponse(reply => {
            const url = new URL(reply.url());
            return url.pathname === "/api/messages" && url.searchParams.get("find") === query;
          });
          const [retried] = await Promise.all([response, retry.press("Enter")]);
          const accepted = attempt === rejectedAttempts;
          expect(retried.status()).toBe(accepted ? 200 : 400);
          await expect(search).toHaveValue(query);
          await expect(search).toBeEditable();
          await expect(search).toBeFocused();
          if (accepted) await expect(search).not.toHaveAttribute("aria-invalid", "true");
          else {
            await expect(search).toHaveAttribute("aria-invalid", "true");
            await expect(page.getByRole("status")).toHaveText(ar
              ? "تعذر استخدام عبارة البحث. عدّلها أو امسحها."
              : "This search term could not be used. Edit it or clear it.");
          }
          expect(mock.lists.slice(initialRequests)).toEqual(
            Array.from({ length: attempt }, () => [query, "all"]),
          );
        }

        await expect(page.getByRole("button", { name: new RegExp(query) })).toBeVisible();
        await expect(other).toHaveCount(0);
        await page.getByRole("button", { name: ar ? "مسح البحث" : "Clear search" }).click();
        await expect(search).toHaveValue("");
        await expect(other).toBeVisible();
      });
    }

    registerInvestorRefreshChecks(mockInvestorReads);
    registerInvestorRefreshRaceChecks(mockInvestorReads, boxes, fabrics);
    registerInvestorRefreshFailureChecks(mockInvestorReads, boxes, fabrics);
    registerInvestorRefreshSuccessChecks(mockInvestorReads);
    for (const lang of ["ar", "en"] as const) {
      for (const unreadCase of unreadCases) {
        test(`INV-015 unread summary (${lang}, ${unreadCase.total})`, async ({ page }) => {
          await page.setViewportSize({ width: 1366, height: 900 });
          await checkUnreadCopy(page, lang, unreadCase);
        });
      }
    }
  });

  test("VEN-032 and VEN-033 filter, open, review, edit and cancel using the keyboard", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const mock = await mockReads(page, "vendor");
    const start = "/vendor/conversations?lang=en";
    await page.goto(start);
    const box = () => page.getByRole("button", { name: /Sample boxes/ });
    await expect(box()).toBeVisible();
    await page.getByRole("button", { name: "Favorite", exact: true }).click();
    await expect(box()).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /Sample fabrics/ }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Unread", exact: true }).click();
    await expect(
      page.getByRole("button", { name: /Sample fabrics/ }),
    ).toHaveCount(0);
    await box().focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", { name: "Sample boxes" }),
    ).toBeFocused();
    await expect(page.getByText("Synthetic message")).toBeVisible();
    await page.getByRole("button", { name: "Write a draft" }).focus();
    await page.keyboard.press("Enter");
    const field = page.getByRole("textbox", { name: "Draft text" });
    await expect(field).toBeFocused();
    await field.fill("Synthetic draft");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", { name: "Review draft" }),
    ).toBeFocused();
    await page.getByRole("button", { name: "Edit draft" }).click();
    await expect(field).toHaveValue("Synthetic draft");
    await page.getByRole("button", { name: "Cancel draft" }).click();
    await expect(
      page.getByRole("button", { name: "Write a draft" }),
    ).toBeFocused();
    await expect(page.getByRole("status")).toHaveText("Draft canceled.");
    await page.getByRole("button", { name: "Write a draft" }).click();
    await expect(field).toHaveValue("");
    const reads = [...mock.requests];
    expect(reads).toEqual([
      { action: "list" },
      { action: "detail", id: boxes.id },
    ]);
    await expect(page).toHaveURL(new RegExp(start.replace("?", "\\?") + "$"));
    await page.getByRole("button", { name: "Back to conversations" }).click();
    await expect(box()).toBeFocused();
    await expect(
      page.getByRole("button", { name: "Unread", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
  });

  test("ACC-015 keeps an unsent draft through resume and clears it after scope replacement", async ({ page }) => {
    const mock = await mockReads(page, "vendor");
    await page.goto("/vendor/conversations?lang=en");
    await page.getByRole("button", { name: /Sample boxes/ }).click();
    await page.getByRole("button", { name: "Write a draft" }).click();
    const field = page.getByRole("textbox", { name: "Draft text" });
    await field.fill("Unsent synthetic draft");

    const resumed = page.waitForResponse((response) =>
      response.url().endsWith(apiPath) && response.headers()["x-conversation-resumed"] === "true",
    );
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await resumed;
    await expect(page.getByText("Synthetic message")).toHaveCount(1);
    await expect(field).toHaveValue("Unsent synthetic draft");

    mock.replaceScope();
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByText("Conversations are unavailable in this session.")).toBeVisible();
    await expect(page.getByText("Synthetic message")).toHaveCount(0);
    await expect(field).toHaveCount(0);
  });

  test("SUP-023 a confirmed session without conversation permission sees no threads", async ({
    page,
  }) => {
    const mock = await mockReads(page, "supplier");
    mock.denyConversationAccess();
    await page.goto("/supplier/conversations?lang=ar&id=synthetic-boxes");
    const screen = page.getByRole("main");
    await expect(screen).toHaveAttribute("dir", "rtl");
    await expect(screen).toHaveText(/لا يمكنك الوصول إلى المحادثات/);
    await expect(screen.getByText(boxes.subject.ar)).toHaveCount(0);
    await expect(screen.getByText(thread.messages[0].text.ar)).toHaveCount(0);
    expect(mock.requests).toEqual([{ action: "list" }]);
  });

  test("SUP-023 authorized unread states clear upon session rotation", async ({
    page,
  }) => {
    const mock = await mockReads(page, "supplier");
    await page.goto("/supplier/conversations?lang=en");
    await expect(
      page.getByRole("button", { name: /Sample boxes.*Unread/ }),
    ).toBeVisible();
    await page.getByRole("button", { name: /Sample boxes/ }).click();
    await expect(page.getByText("Synthetic message")).toBeVisible();
    mock.rotate();
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(
      page.getByText("Conversations are unavailable in this session."),
    ).toBeVisible();
    await expect(page.getByText("Synthetic message")).toHaveCount(0);
    expect(mock.requests).toEqual([
      { action: "list" },
      { action: "detail", id: boxes.id },
    ]);
  });

  test("INV-015 searches the authorized list in both languages and clears empty search", async ({
    page,
  }) => {
    const mock = await mockInvestorReads(page);
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto("/investor/conversations?lang=ar");
    await expect(page.getByRole("main")).toHaveAttribute("dir", "rtl");
    const search = page.getByRole("searchbox");
    const unreadRows = page.getByRole("button", { name: /.+غير مقروءة/ });
    const unreadFilter = page.getByRole("button", { name: "غير مقروءة", exact: true });
    await expect(unreadRows).toHaveCount(1);
    await expect(unreadFilter).toHaveText(`غير مقروءة(${new Intl.NumberFormat("ar").format(1)})`);
    await search.fill("غير موجود");
    await expect(page.getByRole("status")).toHaveText(
      "لا توجد محادثات تطابق البحث أو التصفية.",
    );
    await expect(unreadRows).toHaveCount(0);
    await search.fill("BOXES");
    await expect(
      page.getByRole("button", { name: /صناديق تجريبية.*غير مقروءة/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /أقمشة تجريبية/ }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "مسح البحث" }).click();
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("");
    await expect(
      page.getByRole("button", { name: /أقمشة تجريبية/ }),
    ).toBeVisible();
    await expect(unreadRows).toHaveCount(1);

    const filtered = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === "/api/messages" && url.searchParams.get("show") === "unread" && !url.searchParams.has("find");
    });
    const [filteredResponse] = await Promise.all([filtered, unreadFilter.click()]);
    expect(filteredResponse.status()).toBe(200);
    await expect(page.getByRole("button", { name: /صناديق تجريبية.*غير مقروءة/ })).toBeVisible();
    await search.fill("أقمشة");
    await expect(page.getByRole("status")).toHaveText("لا توجد محادثات تطابق البحث أو التصفية.");
    await expect(unreadRows).toHaveCount(0);
    await page.getByRole("button", { name: "مسح البحث" }).click();
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("");
    await expect(unreadFilter).toHaveAttribute("aria-pressed", "true");
    await expect(unreadRows).toHaveCount(1);
    await expect(page.getByRole("button", { name: /أقمشة تجريبية/ })).toHaveCount(0);
    expect(mock.lists).toEqual([
      ["", "all"], ["غير موجود", "all"], ["BOXES", "all"], ["", "all"], ["", "unread"],
      ["أقمشة", "unread"], ["", "unread"],
    ]);
  });

  test("INV-015 renders stored summaries, active thread and timestamps without exposing them after failure", async ({ page }) => {
    const mock = await mockInvestorReads(page);
    const initialList = page.waitForResponse(response => new URL(response.url()).pathname === "/api/messages");
    const [listResponse] = await Promise.all([initialList, page.goto("/investor/conversations?lang=en")]);
    expect(listResponse.status()).toBe(200);
    await expect(page.getByText("You have 1 unread message")).toBeVisible();
    await expect(page.getByText("Sample shipment is ready.")).toBeVisible();
    await page.getByRole("button", { name: /Sample boxes/ }).click();
    await expect(page.getByRole("heading", { name: "Sample boxes" })).toBeFocused();
    await expect(page.locator("time")).toHaveAttribute("datetime", "2026-12-29T09:00:00Z");
    await expect(page.getByRole("textbox", { name: "Sending messages is unavailable here" })).toBeDisabled();
    await expect(page.locator('button[aria-current="true"]').filter({ hasText: "Sample boxes" })).toHaveAttribute("aria-current", "true");
    mock.fail();
    await page.getByRole("button", { name: "Back to conversations" }).click();
    await expect(page.getByText("Conversations could not load.")).toBeVisible();
    await expect(page.getByText("Sample shipment is ready.")).toHaveCount(0);
  });

  test("INV-015 keeps the list mounted while opening another row", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await mockInvestorReads(page);
    await page.goto("/investor/conversations?lang=en");
    const first = page.getByRole("button", { name: /Sample boxes/ });
    const other = page.getByRole("button", { name: /Sample fabrics/ });
    await first.click();
    await expect(first).toHaveAttribute("aria-current", "true");

    const pending = Promise.withResolvers<void>();
    const arrived = Promise.withResolvers<void>();
    await page.route("**/api/messages/synthetic-fabrics?*", async route => {
      arrived.resolve();
      await pending.promise;
      await route.fallback();
    });
    try {
      await Promise.all([arrived.promise, other.click()]);
      await expect(first).toBeVisible();
      await expect(other).toBeVisible();
      await expect(first).toHaveAttribute("aria-current", "true");
    } finally {
      pending.resolve();
    }
    await expect(other).toHaveAttribute("aria-current", "true");
    await expect(page.getByRole("region", { name: "Open conversation" }).getByText("Sample fabric details.")).toBeVisible();
  });

  test("INV-015 phone Back restores the list position and selected-row focus", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockInvestorReads(page, 26);
    await page.goto("/investor/conversations?lang=en");
    const row = page.getByRole("button", { name: /Sample fabrics/ });
    const list = page.getByRole("main").locator("ul").first();
    await row.scrollIntoViewIfNeeded();
    const offset = await list.evaluate(element => element.scrollTop);
    expect(offset).toBeGreaterThan(0);
    await row.click();
    await expect(page.getByRole("region", { name: "Open conversation" })).toBeVisible();
    await expect(row).toBeHidden();
    await page.getByRole("button", { name: "Back to conversations" }).click();
    await expect(row).toBeFocused();
    await expect.poll(() => list.evaluate(element => element.scrollTop)).toBe(offset);
  });

  test("INV-015 language switch keeps the Messages destination and localizes Overview", async ({ page }) => {
    await mockInvestorReads(page);
    await page.goto("/investor/conversations?lang=ar");
    const main = page.getByRole("main");
    await main.getByRole("button", { name: "English" }).click();
    await expect(main).toHaveAttribute("dir", "ltr");
    await expect(page).toHaveURL(/\/investor\/conversations/);
    const rail = main.getByRole("complementary");
    await expect(rail.getByRole("link", { name: /Messages/ })).toHaveAttribute("href", "/investor/conversations?lang=en");
    await expect(rail.getByRole("link", { name: "Overview" })).toHaveAttribute("href", "/investor/home?lang=en");
  });

  test("INV-016 refuses unavailable details and conceals a prior thread on renewed access checks", async ({
    page,
  }) => {
    const mock = await mockInvestorReads(page);
    mock.removeDetail();
    await page.goto("/investor/conversations?lang=en");
    await page.getByRole("button", { name: /Sample boxes/ }).click();
    await expect(
      page.getByText("This conversation is unavailable."),
    ).toBeVisible();
    await expect(page.getByText("Synthetic message")).toHaveCount(0);
    await page.getByRole("button", { name: "Back to conversations" }).click();
    await expect(
      page.getByRole("button", { name: /Sample boxes/ }),
    ).toBeFocused();

    mock.loseSession();
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(
      page.getByText("Conversations are unavailable in this session."),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Sample boxes/ }),
    ).toHaveCount(0);
  });

  for (const lang of ["ar", "en"] as const) {
    test(`FAC-014 only shows localized unavailability in ${lang}`, async ({
      page,
    }) => {
      const requests: string[] = [];
      page.on("request", (request) => {
        const path = new URL(request.url()).pathname;
        if (path === apiPath || path === sessionPath) requests.push(path);
      });
      await page.goto(`/factory/conversations?lang=${lang}&id=synthetic-boxes`);
      await expect(page.getByRole("main")).toHaveText(
        FACTORY_CONTACT_UNAVAILABLE_REASON[lang],
      );
      await expect(page.getByRole("main")).toHaveAttribute(
        "dir",
        lang === "ar" ? "rtl" : "ltr",
      );
      await expect(page.getByRole("button")).toHaveCount(0);
      expect(requests).toEqual([]);
    });
  }
});
