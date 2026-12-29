import { expect, test, type Page } from "@playwright/test";
import { copy } from "../../components/conversations/copy";
import type { ConversationListItem } from "../../lib/conversations-contract";

type InvestorFixture = (page: Page) => Promise<{ loseSession: () => void }>;

type HeldFetch = {
  path?: string;
  status?: number;
  release?: () => void;
};

declare global {
  interface Window {
    inv015HeldFetch: HeldFetch;
  }
}

const shipment = "Sample shipment is ready.";
const fabric = "Sample fabric details.";

async function installHeldFetch(page: Page) {
  await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    const held: HeldFetch = {};
    window.inv015HeldFetch = held;
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      const method = init?.method ?? (input instanceof Request ? input.method : "GET");
      if (url.origin !== location.origin || url.pathname !== held.path || method !== "GET") {
        return original(input, init);
      }

      // Let this one response reach the reader even if it tries to cancel the request.
      // A completed response can race with cancellation, so the reader must also ignore stale results.
      held.path = undefined;
      const response = await original(input, { ...init, signal: null });
      const body: unknown = await response.json();
      const deliver = new Promise<void>(resolve => { held.release = resolve; });
      held.status = response.status;
      await deliver;
      return Response.json(body, { status: response.status });
    };
  });
}

export async function focusWindow(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
}

async function holdRefresh(page: Page, path: string) {
  await page.evaluate(path => { window.inv015HeldFetch.path = path; }, path);
  await focusWindow(page);
  await expect.poll(() => page.evaluate(() => window.inv015HeldFetch.status)).toBe(200);
}

async function releaseRefresh(page: Page) {
  await page.evaluate(async () => {
    const release = window.inv015HeldFetch.release;
    if (!release) throw new Error("No refresh response is held");
    release();
    // Wait for the delivered response and its render to have a turn before inspecting the DOM.
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
}

async function setHidden(page: Page, hidden: boolean) {
  await page.evaluate(hidden => {
    Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

async function serveEmptyDetailOnce(page: Page, item: ConversationListItem) {
  const path = "/api/messages/" + item.id;
  await page.route(url => url.pathname === path, async route => {
    const request = route.request();
    expect(request.method()).toBe("GET");
    expect(request.headers()["x-souqak-account"]).toBe("synthetic-investor");
    expect(new URL(request.url()).searchParams.get("business")).toBe("synthetic-fund");
    await route.fulfill({ json: { result: {
      conversation: {
        id: item.id,
        subject: { title: item.subject },
        counterparty: { kind: "business", name: item.counterparty },
        favorite: item.favorite,
        unread: 0,
      },
      more: false,
      online: false,
      typing: false,
      canSend: false,
      messages: [],
    } } });
  }, { times: 1 });
}

export function registerInvestorRefreshRaceChecks(
  mockInvestorReads: InvestorFixture,
  boxes: ConversationListItem,
  fabrics: ConversationListItem,
) {
  const boxesPath = "/api/messages/" + boxes.id;

  for (const lang of ["ar", "en"] as const) {
    test.describe(`INV-015 refresh races in ${lang}`, () => {
      async function openBoxes(page: Page) {
        await page.setViewportSize({ width: 1366, height: 900 });
        await installHeldFetch(page);
        const mock = await mockInvestorReads(page);
        await page.goto("/investor/conversations?lang=" + lang);
        const main = page.getByRole("main");
        await expect(main).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
        await main.getByRole("button", { name: new RegExp(boxes.subject[lang]) }).click();
        const thread = main.getByRole("region", {
          name: lang === "ar" ? "المحادثة المفتوحة" : "Open conversation",
        });
        await expect(thread.getByText(shipment, { exact: true })).toBeVisible();
        return { main, thread, mock };
      }

      test("keeps the newly selected conversation after the previous refresh arrives", async ({ page }) => {
        const { main, thread } = await openBoxes(page);
        await holdRefresh(page, boxesPath);
        const row = main.getByRole("button", { name: new RegExp(fabrics.subject[lang]) });
        await row.click();
        const nextHeading = thread.getByRole("heading", { name: fabrics.subject[lang], exact: true });
        await expect(nextHeading).toBeVisible();

        await releaseRefresh(page);
        await expect(row).toHaveAttribute("aria-current", "true");
        await expect(nextHeading).toBeVisible();
        await expect(thread.getByText(fabric, { exact: true })).toBeVisible();
        await expect(thread).not.toContainText(boxes.subject[lang]);
        await expect(thread).not.toContainText(shipment);
      });

      test("keeps the newer result when the previous refresh arrives last", async ({ page }) => {
        const { thread } = await openBoxes(page);
        await holdRefresh(page, boxesPath);
        await serveEmptyDetailOnce(page, boxes);
        await focusWindow(page);
        const emptyThread = thread.getByText(copy[lang].noMessages, { exact: true });
        await expect(emptyThread).toBeVisible();

        await releaseRefresh(page);
        await expect(emptyThread).toBeVisible();
        await expect(thread).not.toContainText(shipment);
      });

      test("clears both panes on refusal and ignores a late authorized response", async ({ page }) => {
        const { main, thread, mock } = await openBoxes(page);
        await holdRefresh(page, boxesPath);
        mock.loseSession();
        await focusWindow(page);
        const denied = main.getByText(copy[lang].denied, { exact: true });
        await expect(denied).toBeVisible();

        await releaseRefresh(page);
        await expect(denied).toBeVisible();
        await expect(thread).toHaveCount(0);
        for (const privateText of [boxes.subject[lang], fabrics.subject[lang], shipment, fabric]) {
          await expect(main).not.toContainText(privateText);
        }
      });

      test("keeps content cleared while hidden until a fresh access check", async ({ page }) => {
        const { main, thread } = await openBoxes(page);
        await holdRefresh(page, boxesPath);
        await setHidden(page, true);
        await expect(thread).toHaveCount(0);
        await expect(main).not.toContainText(boxes.subject[lang]);

        await releaseRefresh(page);
        await expect(thread).toHaveCount(0);
        for (const privateText of [boxes.subject[lang], fabrics.subject[lang], shipment, fabric]) {
          await expect(main).not.toContainText(privateText);
        }

        const accountCheck = page.waitForResponse(response =>
          response.request().method() === "GET" && new URL(response.url()).pathname === "/api/account",
          { timeout: 7000 },
        );
        const detailCheck = page.waitForResponse(response =>
          response.request().method() === "GET" && new URL(response.url()).pathname === boxesPath,
          { timeout: 7000 },
        );
        const [account, detail] = await Promise.all([accountCheck, detailCheck, setHidden(page, false)]);
        expect(account.status()).toBe(200);
        expect(detail.status()).toBe(200);
        await expect(thread.getByText(shipment, { exact: true })).toBeVisible();
      });
    });
  }
}
