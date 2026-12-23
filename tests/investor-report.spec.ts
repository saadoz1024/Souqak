import { expect, test, type Page, type Response, type BrowserContext } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import type { StoreComparison } from "../lib/demo-discovery-contract";

type Mode = "initial" | "missing" | "close" | "escape" | "denied";
const period = "90d";
const reportPath = "/investor/home?tab=compare&period=90d";

async function openLocalized(page: Page, context: BrowserContext, lang: "ar" | "en") {
  const origin = new URL("/", test.info().project.use.baseURL).href;
  await context.addCookies([{ name: "souqak-lang", value: lang, url: origin }]);
  await page.goto(reportPath);
  await expect(page.locator("html")).toHaveAttribute("lang", lang);
  await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
}
const action = "investor.compare.read";
const isCompare = (res: Response) => res.request().method() === "POST" &&
  res.url().endsWith("/api/dashboard") && res.request().postDataJSON().action === action;
const isRecheck = (res: Response) => res.url().endsWith("/api/dashboard/session") &&
  res.request().method() === "GET";
const gates = () => ({ started: Promise.withResolvers<void>(), release: Promise.withResolvers<void>(),
  delivered: Promise.withResolvers<void>() });

async function returnTo(page: Page, context: BrowserContext, expected: number) {
  const other = await context.newPage();
  try {
    // Playwright enables focus emulation on each Chromium page.
    for (const tab of [page, other]) {
      const cdp = await context.newCDPSession(tab);
      await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: false });
      await cdp.detach();
    }
    await other.bringToFront();
    await expect.poll(() => page.evaluate(() => !document.hasFocus())).toBe(true);
    const recheck = page.waitForResponse(isRecheck);
    await page.bringToFront();
    expect((await recheck).status()).toBe(expected);
    await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
  } finally {
    await other.close();
  }
}

for (const lang of ["ar","en"] as const) {
  const id = lang.toUpperCase();
  test.describe(id, () => {

    test(`${id}-01 ordered 90d pair, Retry, real return, Close, Escape and keyboard`, async ({page,context}, info) => {
      let mode: Mode = "initial";
      let chosen: string[] = [];
      const errors: string[] = [];
      page.on("pageerror", () => errors.push("pageerror"));
      page.on("console", msg => { if (msg.type() === "error") errors.push("console error"); });
      await page.route("**/api/dashboard", async route => {
        if (route.request().postDataJSON()?.action !== action) return route.continue();
        const current = mode;
        if (current === "denied") return route.fulfill({status: 404});
        const response = await route.fetch({ maxRedirects: 0 });
        expect(response.status()).toBe(200);
        const data: StoreComparison = await response.json();
        if (current === "missing") {
          data.items = data.items.filter(store => store.name[lang] !== chosen[0]);
          expect(data.items.length).toBeGreaterThanOrEqual(2);
        }
        if (current === "close" || current === "escape") {
          const unavailable = chosen[current === "close" ? 0 : 1];
          const zero = chosen[current === "close" ? 1 : 0];
          for (const store of data.items) {
            if (store.name[lang] === unavailable)
              Object.assign(store, { available: false, orderCount: null, totalHalalas: null,
                averageOrderHalalas: null, activeDays: null });
            if (store.name[lang] === zero)
              Object.assign(store, { available: true, orderCount: 0, totalHalalas: 0,
                averageOrderHalalas: null, activeDays: 0 });
          }
        }
        if (current !== "initial") data.items.reverse();
        await route.fulfill({ response, json: data });
      });
      await openLocalized(page, context, lang);

      const summary = page.getByTestId("investor-comparison");
      const table = summary.getByRole("table");
      const report = page.getByTestId("investor-report");
      const opener = summary.getByTestId("investor-report-open");
      const close = report.getByTestId("investor-report-close");
      const heading = summary.getByRole("heading", {level:1});
      const retry = summary.getByRole("status").getByRole("button");
      const names = async () => (await table.getByRole("columnheader").allTextContents()).slice(1);
      const ordered = async () => {
        await expect(table.getByRole("columnheader").nth(1)).toHaveText(chosen[0]);
        await expect(table.getByRole("columnheader").nth(2)).toHaveText(chosen[1]);
        await expect(page.getByTestId("home-view")).toHaveAttribute("data-period", period);
        await expect(summary.getByTestId("replacement-notice")).toHaveCount(0);
      };
      const next = async (trigger: () => Promise<unknown>) => {
        const pending = page.waitForResponse(isCompare);
        await trigger();
        const res = await pending;
        expect(res.request().postDataJSON()).toEqual({action, period});
        expect(res.status()).toBe(200);
        expect(await res.finished()).toBeNull();
      };
      await expect(table).toBeVisible();
      const initial = await names();
      await summary.getByTestId("change-store-0").press("Enter");
      const first = summary.getByTestId("store-options").getByRole("button").first();
      await expect(first).toBeFocused();
      const changed = await first.innerText();
      await first.press("Enter");
      chosen = [changed, initial[1]];
      expect(chosen[0]).not.toBe(initial[0]);
      await ordered();
      await next(() => opener.press("Enter"));
      await expect(report.getByRole("columnheader").nth(1)).toHaveText(chosen[0]);
      await expect(report.getByRole("columnheader").nth(2)).toHaveText(chosen[1]);
      await expect(report).toHaveAttribute("dir",lang === "ar" ? "rtl" : "ltr");
      await expect(close).toBeFocused();
      const dialog = page.getByRole("dialog").and(report);
      const region = dialog.getByRole("region", {
        name: lang === "ar" ? "تقرير مقارنة المتاجر" : "Store comparison report",
        exact: true,
      });
      await page.keyboard.press("Tab");
      await expect(region).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(close).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await expect(region).toBeFocused();
      expect(await region.evaluate(node => node.scrollWidth <= node.clientWidth + 1 &&
        document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const axe = await new AxeBuilder({page}).include('[data-testid="investor-report"]').analyze();
      expect(axe.violations.map(issue => issue.id)).toEqual([]);
      await page.keyboard.press("Escape");
      await expect(report).toHaveCount(0);
      await expect(opener).toBeFocused();

      mode = "missing";
      await next(() => opener.press("Enter"));
      await expect(heading).toBeFocused();
      const withheld = async () => {
        await expect(retry).toBeVisible();
        await expect(table).toHaveCount(0);
        await expect(report).toHaveCount(0);
        await expect(opener).toHaveCount(0);
      };
      await withheld();
      await next(() => retry.press("Enter"));
      await withheld();
      await next(() => returnTo(page, context, 204));
      await withheld();

      mode = "initial";
      await next(() => retry.press("Enter"));
      await ordered();
      for (const dismiss of ["close","escape"] as const) {
        mode = dismiss;
        const unavailable = lang === "ar" ? "غير متاح" : "Unavailable";
        const zero = lang === "ar" ? "٠" : "0";
        const notApplicable = lang === "ar" ? "لا ينطبق" : "Not applicable";
        const values = dismiss === "close" ? [unavailable,zero] : [zero,unavailable];
        const averages = dismiss === "close" ? [unavailable,notApplicable] : [notApplicable,unavailable];
        await next(() => opener.press("Enter"));
        await expect(report.getByRole("columnheader").nth(1)).toHaveText(chosen[0]);
        await expect(report.getByRole("columnheader").nth(2)).toHaveText(chosen[1]);
        await expect(report.getByRole("row").nth(1).getByRole("cell")).toHaveText(values);
        if (dismiss === "close") {
          await page.screenshot({path: info.outputPath("report.png"), animations:"disabled"});
          await close.press("Enter");
        } else await page.keyboard.press("Escape");
        await expect(report).toHaveCount(0);
        await expect(opener).toBeFocused();
        await ordered();
        await expect(summary.getByTestId("comparison-orderCount").getByRole("cell")).toHaveText(values);
        await expect(summary.getByTestId("comparison-averageOrderHalalas").getByRole("cell")).toHaveText(averages);
      }
      expect(errors).toEqual([]);
      mode = "denied";
      const refusedRead = page.waitForResponse(isCompare);
      await opener.press("Enter");
      const refused = await refusedRead;
      expect(refused.status()).toBe(404);
      expect(refused.request().postDataJSON()).toEqual({action, period});
      expect(await refused.finished()).toBeNull();
      await expect(summary.getByRole("status")).toHaveText(lang === "ar"
        ? "لا يمكنك عرض هذه المقارنة." : "You can’t view this comparison.");
      await expect(report).toHaveCount(0);
      await expect(table).toHaveCount(0);
      await expect(opener).toHaveCount(0);
      await expect(heading).toBeFocused();
    });

    for (const loss of ["expiry","revocation"] as const) {
      test(`${id}-${loss === "expiry" ? "02" : "03"} ${loss} conceals both tables and discards awaited response`, async ({page,context}) => {
        if (loss === "expiry") await page.clock.install();
        await openLocalized(page, context, lang);
        const summary = page.getByTestId("investor-comparison");
        const report = page.getByTestId("investor-report");
        await expect(summary.getByRole("table")).toBeVisible();
        await summary.getByTestId("change-store-0").press("Enter");
        await summary.getByTestId("store-options").getByRole("button").first().press("Enter");
        if (loss === "expiry") {
          const replaced = gates();
          const heldRoute = "**/api/dashboard";
          const replacePeriod = async (route: import("@playwright/test").Route) => {
            const command = route.request().postDataJSON();
            if (command?.action !== action || command.period !== period) return route.continue();
            expect(command).toEqual({action, period});
            const real = await route.fetch({maxRedirects: 0});
            expect(real.status()).toBe(200);
            replaced.started.resolve();
            await replaced.release.promise;
            await route.fulfill({response: real});
            replaced.delivered.resolve();
          };
          await page.route(heldRoute, replacePeriod);
          const obsolete = page.waitForResponse(res => isCompare(res) &&
            res.request().postDataJSON().period === period);
          try {
            await summary.getByTestId("investor-report-open").press("Enter");
            await replaced.started.promise;
            await expect(report.getByRole("status")).toBeVisible();
            await expect(summary.locator("table")).toBeHidden();
            const current = page.waitForResponse(res => isCompare(res) &&
              res.request().postDataJSON().period === "7d");
            await page.evaluate(() => history.pushState(null, "", "?tab=compare&period=7d"));
            expect((await current).status()).toBe(200);
            await expect(page.getByTestId("home-view")).toHaveAttribute("data-period", "7d");
            await expect(summary.getByRole("table")).toBeVisible();
            await expect(report).toHaveCount(0);
          } finally {
            replaced.release.resolve();
          }
          const old = await obsolete;
          expect(old.status()).toBe(200);
          expect(await old.finished()).toBeNull();
          await replaced.delivered.promise;
          await page.unroute(heldRoute, replacePeriod);
          await page.clock.runFor(50);
          await expect(report).toHaveCount(0);
          await expect(page.getByTestId("home-view")).toHaveAttribute("data-period", "7d");
          await expect(summary.getByRole("table")).toBeVisible();
          await page.goto(reportPath);
          await expect(page.getByTestId("home-view")).toHaveAttribute("data-period", period);
          await expect(summary.getByRole("table")).toBeVisible();
          await expect(page.locator("html")).toHaveAttribute("lang", lang);
          await summary.getByTestId("change-store-0").press("Enter");
          await summary.getByTestId("store-options").getByRole("button").first().press("Enter");
        }
        const gate = gates();
        await page.route("**/api/dashboard", async route => {
          if (route.request().postDataJSON()?.action !== action) return route.continue();
          expect(route.request().postDataJSON()).toEqual({action,period});
          const real = await route.fetch({maxRedirects:0});
          expect(real.status()).toBe(200);
          gate.started.resolve();
          await gate.release.promise;
          await route.fulfill({response:real});
          gate.delivered.resolve();
        });
        const late = page.waitForResponse(isCompare);
        try {
          await summary.getByTestId("investor-report-open").press("Enter");
          await gate.started.promise;
          await expect(report.getByRole("status")).toBeVisible();
          await expect(summary.locator("table")).toBeHidden();
          if (loss === "expiry") {
            await page.clock.fastForward(4 * 60 * 60 * 1000 + 1000);
          } else {
            await context.clearCookies({name:/^souqak-dashboard-preview-/});
            await returnTo(page, context, 403);
          }
          await expect(page.getByTestId("restart-session")).toBeFocused();
          await expect(summary).toHaveCount(0);
          await expect(report).toHaveCount(0);
        } finally {
          gate.release.resolve();
        }
        const response = await late;
        expect(response.status()).toBe(200);
        expect(await response.finished()).toBeNull();
        await gate.delivered.promise;
        if (loss === "expiry") await page.clock.runFor(50);
        else await page.evaluate(() => new Promise<void>(resolve =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        await expect(report).toHaveCount(0);
        await expect(summary).toHaveCount(0);
        await expect(page.getByTestId("restart-session")).toBeFocused();
      });
    }
  });
}
