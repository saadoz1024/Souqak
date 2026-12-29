import { expect } from "@playwright/test";
import { unreadCases, unreadRows } from "./unread-copy-fixture.mjs";

async function installUnreadFixture(page, total) {
  const conversations = unreadRows.map((row, index) => ({
    ...row,
    unread: index === 0 ? Math.ceil(total / 2) : Math.floor(total / 2),
  }));
  await page.route("**/api/account", route => route.fulfill({
    json: { result: { accountId: "synthetic-investor", businesses: [
      { id: "synthetic-fund", active: true, permissions: ["investor.metrics.read", "business.message.read"] },
    ] } },
  }));
  await page.route(/\/api\/messages(?:\/[^?]+)?(?:\?|$)/, route => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    expect(request.headers()["x-souqak-account"]).toBe("synthetic-investor");
    expect(searchParams.get("business")).toBe("synthetic-fund");

    if (pathname === "/api/messages") {
      expect(request.method()).toBe("GET");
      const counts = {
        all: conversations.length,
        unread: conversations.filter(row => row.unread > 0).length,
        favorite: conversations.filter(row => row.favorite).length,
        messages: conversations.reduce((sum, row) => sum + row.unread, 0),
      };
      return route.fulfill({ json: { result: { conversations, next: null, counts } } });
    }

    const [boxes] = conversations;
    expect(pathname).toBe("/api/messages/" + boxes.id);
    if (request.method() === "PATCH") {
      expect(request.postDataJSON()).toEqual({ read: 2 });
      boxes.unread = 0;
      return route.fulfill({ json: { result: {} } });
    }

    expect(request.method()).toBe("GET");
    const messages = ["Synthetic message", "Sample shipment is ready."].map((text, index) => ({
      number: index + 1,
      direction: "incoming",
      text,
      at: "2026-12-29T09:00:00Z",
      files: [],
    }));
    return route.fulfill({ json: { result: {
      conversation: boxes, messages, more: false, online: false, typing: false, canSend: false,
    } } });
  });
}

const arabicDigits = "٠١٢٣٤٥٦٧٨٩";
const normalizeDigits = text => text.replace(/[٠-٩]/gu, digit => String(arabicDigits.indexOf(digit)));

export async function checkUnreadCopy(page, lang, unreadCase) {
  await installUnreadFixture(page, unreadCase.total);
  await page.goto("/investor/conversations?lang=" + lang);
  const main = page.getByRole("main");
  await expect(main).toHaveAttribute("lang", lang);
  const summary = main.locator("header").filter({ has: page.getByRole("heading", { level: 1 }) }).locator("p");
  const unreadLabel = lang === "ar" ? "غير مقروءة" : "Unread";
  const rows = unreadRows.map(row => main.getByRole("button", { name: new RegExp(row.subject.title[lang]) }));
  const expectSummary = async words => {
    await expect(summary).toBeVisible();
    await expect.poll(async () => normalizeDigits((await summary.innerText()).trim())).toBe(words);
  };
  const expectRowCount = async (row, count) => {
    await expect(row).toBeVisible();
    if (count === 0) {
      await expect(row.getByText(unreadLabel, { exact: false })).toHaveCount(0);
      return;
    }
    const badge = row.getByTestId("conversation-unread");
    await expect(badge).toBeVisible();
    await expect.poll(async () => normalizeDigits((await badge.textContent()).slice(unreadLabel.length).trim()))
      .toBe(String(count));
  };

  await expectSummary(unreadCase[lang]);
  await expectRowCount(rows[0], Math.ceil(unreadCase.total / 2));
  await expectRowCount(rows[1], Math.floor(unreadCase.total / 2));

  if (unreadCase.total === 3) {
    const marked = page.waitForResponse(response =>
      response.request().method() === "PATCH" &&
      new URL(response.url()).pathname === "/api/messages/" + unreadRows[0].id);
    const [response] = await Promise.all([marked, rows[0].click()]);
    expect(response.ok()).toBe(true);
    await expect(main.getByRole("region").getByText("Sample shipment is ready.", { exact: true })).toBeVisible();
    await expectSummary(unreadCases.find(item => item.total === 1)[lang]);
    await expectRowCount(rows[0], 0);
    await expectRowCount(rows[1], 1);
  }
}
