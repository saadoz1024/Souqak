import { expect, test, type Page } from "@playwright/test";
import { copy } from "../../components/conversations/copy";
import type { ConversationListItem } from "../../lib/conversations-contract";
import { focusWindow } from "./investor-refresh-races";

type InvestorFixture = (page: Page) => Promise<unknown>;
type RefreshFailure = 500 | 403 | "connection reset";

const shipment = "Sample shipment is ready.";
const fabric = "Sample fabric details.";
const messageQuery = "shipment";

async function failNextDetailRead(page: Page, path: string, failure: RefreshFailure) {
  await page.route(url => url.pathname === path, async route => {
    const request = route.request();
    expect(request.method()).toBe("GET");
    expect(request.headers()["x-souqak-account"]).toBe("synthetic-investor");
    expect(new URL(request.url()).searchParams.get("business")).toBe("synthetic-fund");
    if (failure === "connection reset") {
      await route.abort("connectionreset");
      return;
    }
    await route.fulfill({ status: failure, json: {} });
  }, { times: 1 });
}

function nextGetResponse(page: Page, path: string) {
  return page.waitForResponse(response =>
    response.request().method() === "GET" && new URL(response.url()).pathname === path,
    { timeout: 7000 },
  );
}

export function registerInvestorRefreshFailureChecks(
  mockInvestorReads: InvestorFixture,
  boxes: ConversationListItem,
  fabrics: ConversationListItem,
) {
  const detailPath = "/api/messages/" + boxes.id;
  for (const lang of ["ar", "en"] as const) {
    test.describe(`INV-015 refresh failure in ${lang}`, () => {
      async function openWithSearches(page: Page) {
        await page.setViewportSize({ width: 1366, height: 900 });
        await mockInvestorReads(page);
        await page.goto("/investor/conversations?lang=" + lang);
        const main = page.getByRole("main");
        await expect(main).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
        const listSearch = main.getByRole("searchbox", { name: copy[lang].search });
        const row = main.getByRole("button", { name: new RegExp(boxes.subject[lang]) });
        const otherRow = main.getByRole("button", { name: new RegExp(fabrics.subject[lang]) });
        await expect(otherRow).toBeVisible();
        await listSearch.fill(boxes.subject[lang]);
        await expect(otherRow).toHaveCount(0);
        await row.click();

        const thread = main.getByRole("region", {
          name: lang === "ar" ? "المحادثة المفتوحة" : "Open conversation",
        });
        const heading = thread.getByRole("heading", { name: boxes.subject[lang], exact: true });
        const searchToggle = thread.getByRole("button", {
          name: lang === "ar" ? "بحث في الرسائل المعروضة" : "Search displayed messages",
        });
        const messageSearch = thread.getByRole("searchbox");
        await expect(heading).toBeVisible();
        await searchToggle.click();
        await messageSearch.fill(messageQuery);
        await expect(messageSearch).toBeFocused();
        await expect(thread.getByText(shipment, { exact: true })).toBeVisible();
        await expect(listSearch).toHaveValue(boxes.subject[lang]);
        return { main, listSearch, row, thread, heading, searchToggle, messageSearch };
      }

      for (const failure of [500, "connection reset"] as const) {
        test(`recovers both searches and usable focus after ${failure}`, async ({ page }) => {
          const { main, listSearch, row, thread, heading, searchToggle, messageSearch } =
            await openWithSearches(page);
          await failNextDetailRead(page, detailPath, failure);
          if (failure === "connection reset") {
            const [dropped] = await Promise.all([
              page.waitForEvent("requestfailed", {
                predicate: request => request.method() === "GET" && new URL(request.url()).pathname === detailPath,
                timeout: 7000,
              }),
              focusWindow(page),
            ]);
            expect(dropped.failure()?.errorText).toBeTruthy();
          } else {
            const [failed] = await Promise.all([nextGetResponse(page, detailPath), focusWindow(page)]);
            expect(failed.status()).toBe(500);
          }

          const loadError = main.getByText(copy[lang].failed, { exact: true });
          await expect(loadError).toBeVisible();
          await expect(main.getByText(copy[lang].denied, { exact: true })).toHaveCount(0);
          const retry = main.getByRole("button", { name: copy[lang].retry, exact: true });
          const [retriedList, retriedDetail] = await Promise.all([
            nextGetResponse(page, "/api/messages"),
            nextGetResponse(page, detailPath),
            retry.click(),
          ]);
          expect(retriedList.status()).toBe(200);
          expect(new URL(retriedList.url()).searchParams.get("find")).toBe(boxes.subject[lang]);
          expect(retriedDetail.status()).toBe(200);

          await expect(loadError).toHaveCount(0);
          await expect(heading).toBeVisible();
          await expect(row).toHaveAttribute("aria-current", "true");
          await expect(thread.getByText(shipment, { exact: true })).toBeVisible();
          await expect(listSearch).toHaveValue(boxes.subject[lang]);
          await expect.poll(() => main.evaluate(main => {
            const active = document.activeElement;
            return active instanceof HTMLElement && main.contains(active) &&
              active.matches("a[href], button, input, select, textarea, [role=button], [role=link]") &&
              !active.matches(":disabled") && !active.closest('[aria-disabled="true"], [inert]') &&
              active.getClientRects().length > 0 && getComputedStyle(active).visibility === "visible";
          })).toBe(true);
          if (await searchToggle.getAttribute("aria-expanded") === "false") {
            await searchToggle.click();
          }
          await expect(messageSearch).toHaveValue(messageQuery);
        });
      }

      test("clears content and both search values on a refused refresh", async ({ page }) => {
        const { main, listSearch, row, thread, heading, searchToggle, messageSearch } =
          await openWithSearches(page);
        await failNextDetailRead(page, detailPath, 403);
        const [refused] = await Promise.all([nextGetResponse(page, detailPath), focusWindow(page)]);
        expect(refused.status()).toBe(403);
        await expect(main.getByText(copy[lang].denied, { exact: true })).toBeVisible();
        await expect(thread).toHaveCount(0);
        for (const text of [boxes.subject[lang], fabrics.subject[lang], shipment, fabric]) {
          await expect(main).not.toContainText(text);
        }
        await expect.poll(() => main.locator('input[type="search"]').evaluateAll(inputs =>
          inputs.every(input => (input as HTMLInputElement).value === ""),
        )).toBe(true);

        // The one-shot refusal is over. A fresh list and a reopened thread must both start with empty searches.
        const [restored] = await Promise.all([nextGetResponse(page, "/api/messages"), focusWindow(page)]);
        expect(restored.status()).toBe(200);
        await expect(listSearch).toHaveValue("");
        await row.click();
        await expect(heading).toBeVisible();
        if (await searchToggle.getAttribute("aria-expanded") === "false") {
          await searchToggle.click();
        }
        await expect(messageSearch).toHaveValue("");
      });
    });
  }
}
