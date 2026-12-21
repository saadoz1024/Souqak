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
    const mock = await mockReads(page, "investor");
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto("/investor/conversations?lang=ar");
    await expect(page.getByRole("main")).toHaveAttribute("dir", "rtl");
    const search = page.getByRole("searchbox");
    await search.fill("غير موجود");
    await expect(page.getByRole("status")).toHaveText(
      "لا توجد محادثات تطابق البحث أو التصفية.",
    );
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
    expect(mock.requests).toEqual([{ action: "list" }]);
  });

  test("INV-016 refuses unavailable details and conceals a prior thread on renewed access checks", async ({
    page,
  }) => {
    const mock = await mockReads(page, "investor");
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
