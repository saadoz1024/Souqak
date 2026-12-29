import { expect, test, type Page } from "@playwright/test";

type InvestorFixture = (page: Page) => Promise<{ loseSession: () => void }>;

const detailPath = "/api/messages/synthetic-boxes";
const subject = "Sample boxes";
const otherSubject = "Sample fabrics";
const message = "Sample shipment is ready.";
const otherPreview = "Sample fabric details.";

export function registerInvestorRefreshChecks(mockInvestorReads: InvestorFixture) {
  for (const trigger of ["60-second interval", "window focus"] as const) {
    test(`INV-015 preserves keyboard position and both panes on ${trigger} refresh and clears revoked data`, async ({ page }) => {
      await page.setViewportSize({ width: 1366, height: 900 });
      if (trigger === "60-second interval") {
        await page.clock.install({ time: new Date("2026-12-29T10:00:00Z") });
        await page.clock.pauseAt(new Date("2026-12-29T10:00:01Z"));
      }
      const mock = await mockInvestorReads(page);
      await page.goto("/investor/conversations?lang=en");

      const row = page.getByRole("button", { name: /Sample boxes/ });
      const otherRow = page.getByRole("button", { name: /Sample fabrics/ });
      await row.press("Enter");
      const thread = page.getByRole("region", { name: "Open conversation" });
      const heading = thread.getByRole("heading", { name: subject });
      await expect(heading).toBeFocused();
      await thread.getByRole("button", { name: "Search displayed messages" }).press("Enter");
      const search = thread.getByRole("searchbox", { name: "Search displayed messages" });
      await search.fill("shipment");
      await search.press("Home");
      await search.press("Shift+ArrowRight");

      async function expectOpenThread() {
        await expect(row).toBeVisible();
        await expect(row).toHaveAttribute("aria-current", "true");
        await expect(otherRow).toBeVisible();
        await expect(heading).toBeVisible();
        await expect(thread.getByText(message, { exact: true })).toBeVisible();
        await expect(search).toHaveValue("shipment");
        await expect(search).toBeFocused();
        await expect(search).toHaveJSProperty("selectionStart", 0);
        await expect(search).toHaveJSProperty("selectionEnd", 1);
      }

      async function refresh(expectedStatus: number) {
        const detail = page.waitForResponse(response =>
          response.request().method() === "GET" && new URL(response.url()).pathname === detailPath,
          { timeout: 7000 },
        );
        const [response] = await Promise.all([
          detail,
          trigger === "60-second interval"
            ? page.clock.fastForward(60_000)
            : page.evaluate(() => window.dispatchEvent(new Event("focus"))),
        ]);
        expect(response.status()).toBe(expectedStatus);
      }

      await expectOpenThread();
      await refresh(200);
      await expectOpenThread();

      mock.loseSession();
      await refresh(401);
      const main = page.getByRole("main");
      await expect(main.getByText("Conversations are unavailable in this session.")).toBeVisible();
      await expect(main).not.toContainText(subject);
      await expect(main).not.toContainText(otherSubject);
      await expect(main).not.toContainText(message);
      await expect(main).not.toContainText(otherPreview);
      await expect(thread).toHaveCount(0);
      await expect(search).toHaveCount(0);
    });
  }
}
