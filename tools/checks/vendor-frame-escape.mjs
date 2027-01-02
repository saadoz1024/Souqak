import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";

const route = "/vendor/home?tab=products&store=test-one";
const labels = {
  ar: { rail: "قائمة المتجر", account: "خيارات الحساب", dashboards: "لوحات التحكم", dir: "rtl",
    category: "فئة البحث", allCategories: "جميع الفئات", term: "منتج تجريبي" },
  en: { rail: "Store menu", account: "Account options", dashboards: "Dashboards", dir: "ltr",
    category: "Search category", allCategories: "All categories", term: "Test product" },
};

export default async function check({ origin, as, addPerson }) {
  const person = await addPerson("vendorFrameEscape");
  await as(null, "INSERT INTO souqak.memberships VALUES ($1,'test-one',true,$2)", [
    person.accountId, ["vendor.order.read", "vendor.catalog.read"],
  ]);
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const errors = [];
    for (const [lang, words] of Object.entries(labels)) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
      });
      try {
        await context.addCookies([{ url: origin, name: "souqak-lang", value: lang }]);
        const page = await context.newPage();
        const problems = [];
        page.on("pageerror", error => problems.push(error.message));
        page.on("console", message => {
          if (message.type() === "error") problems.push(message.text());
        });
        await page.goto(origin + route);
        await page.locator("#email").fill(person.email);
        await page.locator("#password").fill(person.password);
        await page.locator("#password").press("Enter");
        await expect(page).toHaveURL(origin + route, { timeout: 90_000 });

        const rail = page.getByRole("button", { name: words.rail, exact: true });
        const railLink = page.locator("#vendor-frame-products");
        const railHome = page.locator("#vendor-frame-home");
        const marketplaceHome = page.locator("#vendor-frame-marketplace-home");
        const summary = page.locator("summary#vendor-frame-account");
        const notifications = page.locator("#vendor-frame-notifications");
        const account = page.locator("details").filter({ has: summary });
        const accountLink = account.getByRole("link", { name: words.dashboards, exact: true });
        const accountPanel = account.locator('a[href="/dashboards"]');
        await expect(summary.locator("xpath=ancestor::*[@lang][1]")).toHaveAttribute("dir", words.dir);
        await expect(summary).toHaveAccessibleName(words.account);

        await expect(rail).toHaveAttribute("aria-expanded", "false");
        await expect(railLink).toBeHidden();
        await expect(accountPanel).toBeHidden();

        await rail.focus();
        const clippedPosition = await summary.evaluate(node => Math.ceil(node.getBoundingClientRect().top + scrollY));
        await page.evaluate(top => window.scrollTo(0, top), clippedPosition);
        expect(await summary.evaluate(node => node.getBoundingClientRect().top)).toBeLessThan(0);
        for (const control of [summary, notifications]) {
          await page.keyboard.press("Shift+Tab");
          await expect(control).toBeFocused();
          await expect.poll(() => control.evaluate(node => {
            const style = getComputedStyle(node);
            const clearance = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
            return node.matches(":focus-visible") && node.getBoundingClientRect().top >= clearance;
          })).toBe(true);
        }
        console.log(`ok - ${lang} 390×844: reverse Tab scrolls Account and Notifications fully into view`);

        await rail.press("Enter");
        await expect(rail).toHaveAttribute("aria-expanded", "true");
        await expect(railLink).toBeVisible();
        await expect(railHome).toHaveCount(1);
        await expect(railHome).toHaveAttribute("href", "/vendor/home?tab=home&store=test-one");
        await railHome.focus();
        await expect(railHome).toBeFocused();
        await expect(marketplaceHome).toHaveCount(1);
        await expect(marketplaceHome).toHaveAttribute("href", "/");

        await summary.press("Enter");
        await expect(account).toHaveJSProperty("open", true);
        await expect(accountLink).toBeVisible();
        await accountLink.press("Escape");
        await expect(account).toHaveJSProperty("open", false);
        await expect(accountPanel).toBeHidden();
        await expect(summary).toBeFocused();
        await expect(summary).toHaveCSS("outline-style", "solid");
        await expect(summary).toHaveCSS("outline-width", "2px");
        await expect(rail).toHaveAttribute("aria-expanded", "true");

        await railLink.press("Escape");
        await expect(rail).toHaveAttribute("aria-expanded", "false");
        await expect(railLink).toBeHidden();
        await expect(rail).toBeFocused();
        await expect(rail).toHaveCSS("outline-style", "solid");
        await expect(rail).toHaveCSS("outline-width", "2px");
        await expect(account).toHaveJSProperty("open", false);
        await expect(page).toHaveURL(origin + route);
        expect(problems).toEqual([]);
        console.log(`ok - ${lang} 390×844: Account and Store menu Escape restore visible focus`);

        const form = page.locator('header form[action="/search"]');
        const category = form.locator("select");
        const trigger = form.getByRole("button", { name: words.category });
        const categoryName = label => `${label} (${words.category})`;
        const popup = form.getByRole("dialog", { name: words.category, exact: true });
        const filter = popup.getByRole("combobox");
        const home = lang === "ar" ? "الرعاية المنزلية" : "Home care";
        const longest = lang === "ar" ? "العناية بالحيوانات الأليفة" : "Beauty & fragrance";
        const chooseHome = async () => {
          await category.locator('option[value="home"]').waitFor({ state: "attached" });
          await trigger.click();
          await popup.getByRole("option", { name: home, exact: true }).click();
          await expect(trigger).toHaveAccessibleName(categoryName(home));
        };
        const query = form.getByRole("searchbox");
        const desktop = { width: 1366, height: 900 };
        const catalog = "**/api/catalog";
        const searched = value => expect(page).toHaveURL(url =>
          url.pathname === "/search" && url.searchParams.get("q") === words.term && url.searchParams.get("category") === value,
        );

        await page.setViewportSize(desktop);
        await page.emulateMedia({ forcedColors: "active" });
        await expect(railLink).toHaveAttribute("aria-current", "page");
        await expect(railLink).toHaveCSS("outline-width", "1px");
        await railHome.focus();
        await page.keyboard.press("Tab");
        await expect(page.locator("#vendor-frame-orders")).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(railLink).toBeFocused();
        await expect(railLink).toHaveCSS("outline-width", "2px");
        await expect(railLink).toHaveCSS("outline-offset", "2px");
        await page.keyboard.press("Shift+Tab");
        await expect(railLink).toHaveCSS("outline-width", "1px");
        await page.emulateMedia({ forcedColors: "none" });
        console.log(`ok - ${lang} 1366×900: forced colors distinguish current Products from keyboard focus`);

        await expect(trigger).toHaveAccessibleName(categoryName(words.allCategories));
        const pickerAxe = await new AxeBuilder({ page })
          .include('header form[action="/search"] button[aria-haspopup="dialog"]')
          .withRules(["label-content-name-mismatch"]).analyze();
        expect(pickerAxe.violations).toEqual([]);
        await expect(category.locator('option[value="home"]')).toHaveCount(1);
        expect((await trigger.boundingBox()).height).toBeGreaterThanOrEqual(44);
        await trigger.press("Enter");
        await expect(filter).toBeFocused();
        await expect(popup.getByRole("listbox", { name: words.category, exact: true })).toBeVisible();
        const options = popup.getByRole("option");
        await expect(options.filter({ hasText: longest })).toHaveCount(1);
        const labelsFit = await options.evaluateAll(rows => rows.every(row => {
          const label = row.querySelector("span");
          return row.getBoundingClientRect().height >= 44 && label.scrollWidth <= label.clientWidth + 1;
        }));
        expect(labelsFit).toBe(true);
        expect((await filter.boundingBox()).height).toBeGreaterThanOrEqual(44);
        await filter.fill(longest);
        await expect(options).toHaveCount(1);
        await filter.press("ArrowDown");
        await filter.press("Enter");
        await expect(trigger).toBeFocused();
        await expect(trigger).toHaveText(longest);
        await expect(trigger).toHaveAccessibleName(categoryName(longest));
        expect(await trigger.locator("span").evaluate(label => label.scrollWidth <= label.clientWidth + 1)).toBe(true);

        await trigger.press("ArrowDown");
        await filter.fill("no-matching-category-xyz");
        await expect(options).toHaveCount(0);
        await expect(popup.getByRole("status")).toBeVisible();
        await filter.press("Escape");
        await expect(trigger).toBeFocused();
        await expect(trigger).toHaveText(longest);
        await expect(popup).toBeHidden();

        await trigger.click();
        await query.click();
        await expect(popup).toBeHidden();
        await expect(query).toBeFocused();
        await chooseHome();
        await expect(category).toHaveAttribute("name", "category");
        await query.fill(words.term);
        await query.press("Enter");
        await searched("home");

        await page.goto(origin + route);
        await page.setViewportSize({ width: desktop.width, height: 600 });
        await trigger.press("Enter");
        await expect(filter).toBeFocused();
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await expect(trigger).toBeVisible();
        await expect(trigger).not.toBeInViewport();
        await expect(popup).toBeHidden();
        await expect(query).not.toBeFocused();
        await expect(marketplaceHome).not.toBeFocused();
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.setViewportSize(desktop);

        await chooseHome();
        await trigger.press("Enter");
        await expect(filter).toBeFocused();
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(popup).toBeHidden();
        await expect(marketplaceHome).toBeFocused();
        await expect(marketplaceHome).toBeInViewport();
        await expect(trigger).toBeHidden();
        await expect(category).toHaveValue("");
        await expect(category).not.toHaveAttribute("name", "category");
        await page.setViewportSize(desktop);
        await expect(trigger).toBeVisible();
        await expect(trigger).toHaveAccessibleName(categoryName(words.allCategories));
        await expect(category).toHaveValue("");
        await expect(category.locator('option[value="home"]')).toHaveCount(1);
        expect(problems).toEqual([]);

        await chooseHome();
        await trigger.press("Enter");
        await expect(filter).toBeFocused();
        await page.setViewportSize({ width: 900, height: 844 });
        await expect(popup).toBeHidden();
        await expect(query).toBeFocused();
        await expect(query).toBeInViewport();
        await expect(trigger).toBeHidden();
        await expect(category).not.toHaveAttribute("name");
        await query.fill(words.term);
        await query.press("Enter");
        await searched(null);

        await page.setViewportSize(desktop);
        await page.goto(origin + route);
        await chooseHome();
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(trigger).toBeHidden();
        await expect(category).toHaveValue("");

        const unavailable = response => new URL(response.url()).pathname === "/api/catalog" && response.status() === 503;
        await page.route(catalog, request => request.fulfill({ status: 503 }));
        await Promise.all([
          page.waitForResponse(unavailable),
          page.setViewportSize(desktop),
        ]);
        await expect(trigger).toBeVisible();
        await expect(trigger).toHaveAccessibleName(categoryName(words.allCategories));
        await expect(category.locator("option")).toHaveCount(1);
        await expect(category).not.toHaveAttribute("name");
        await query.fill(words.term);
        await query.press("Enter");
        await searched(null);

        await Promise.all([
          page.waitForResponse(unavailable),
          page.goto(origin + route),
        ]);
        await expect(category.locator("option")).toHaveCount(1);
        await expect(trigger).toHaveAccessibleName(categoryName(words.allCategories));
        await expect(category).not.toHaveAttribute("name", "category");
        await page.unroute(catalog);
        await query.fill(words.term);
        await query.press("Enter");
        await searched(null);
        console.log(`ok - ${lang}: public category search, narrow submission, and plain search after re-entry and cold-start failures`);
      } catch (error) {
        errors.push(new Error(`${lang} 390×844`, { cause: error }));
        console.error(lang, error);
      } finally {
        await context.close();
      }
    }
    if (errors.length) throw new AggregateError(errors, "Vendor frame Escape checks failed");
  } finally {
    await browser.close();
  }
}
