// ACC-017. Run through tools/app-local.mjs on an unused loopback port after a production build.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

const store = "test-two";
const home = tab => `/vendor/home?tab=${tab}&store=${store}`;
const filtered = home("notifications") + "&status=unread";
const copy = {
  ar: {
    wallet: "المحفظة", orders: "الطلبات", products: "المنتجات",
    digital: "المنتجات الرقمية", unread: "غير مقروءة", denied: "لا يمكنك عرض هذه اللوحة.",
  },
  en: {
    wallet: "Wallet", orders: "Orders", products: "Products",
    digital: "Digital products", unread: "Unread", denied: "You can’t view this dashboard.",
  },
};

export default async function check({ origin, as, addPerson }) {
  const finance = await addPerson("walletSidebarFinance");
  const vendor = await addPerson("walletSidebarVendor");
  const financeRights = ["vendor.finance.read"];
  for (const [person, rights] of [
    [finance, financeRights],
    [vendor, [...financeRights, "vendor.order.read", "vendor.catalog.read"]],
  ]) {
    await as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [person.accountId, store, rights]);
  }

  const shots = process.env.SOUQAK_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const lang of ["ar", "en"]) {
      for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 900 }]) {
        const words = copy[lang];
        const phone = viewport.width === 390;
        const label = `${lang}-${viewport.width}`;
        await visit(finance, lang, viewport, async page => {
          await page.goto(origin + home("wallet"));
          await expect(page.getByRole("heading", { name: words.wallet, level: 1 })).toBeVisible();
          const menu = await openMenu(page, phone);
          await expect(menu.locator("#vendor-frame-wallet")).toHaveAttribute("aria-current", "page");
          for (const tab of ["orders", "products"]) {
            await expect(menu.getByRole("link", { name: words[tab], exact: true })).toHaveCount(0);
            await expect(menu.locator("span[aria-describedby=vendor-frame-unavailable]").getByText(words[tab], { exact: true })).toBeVisible();
          }
          await expect(menu.locator("span[aria-describedby=vendor-frame-unavailable]").getByText(words.digital, { exact: true })).toBeVisible();
          if (shots) await page.screenshot({ path: `${shots}/wallet-finance-${label}.png` });
          for (const tab of ["orders", "products"]) {
            await page.goto(origin + home(tab));
            const main = page.locator("main");
            await expect(main.getByRole("alert")).toHaveText(words.denied);
            await expect(main.locator("table, #vendor-frame-orders bdi")).toHaveCount(0);
            await expect(main).not.toContainText("Test product 1");
          }
        });
        await visit(vendor, lang, viewport, async page => {
          for (const tab of ["orders", "products"]) {
            await page.goto(origin + filtered);
            const menu = await openMenu(page, phone);
            const link = menu.locator(`#vendor-frame-${tab}`);
            await expect(link).toHaveAttribute("href", home(tab));
            for (let step = 0; step < 40 && !await link.evaluate(node => node === document.activeElement); step++) {
              await page.keyboard.press("Tab");
            }
            await expect(link).toBeFocused();
            await page.keyboard.press("Enter");
            await expect(page).toHaveURL(origin + home(tab));
            await expect(page.getByRole("heading", { name: words[tab], level: 1 })).toBeVisible();
            await expect(page.locator("main [role=alert]")).toHaveCount(0);

            await page.goBack();
            await expect(page).toHaveURL(url => url.pathname + url.search === filtered);
            await expect(page.getByRole("link", { name: words.unread, exact: true })).toHaveAttribute("aria-current", "true");
            if (phone) await expect(page.locator("button[aria-controls=vendor-frame-menu]")).toHaveAttribute("aria-expanded", "true");
            await expect(link).toBeFocused();
            if (shots) await page.screenshot({ path: `${shots}/back-${tab}-${label}.png` });
          }
        });
        console.log(`ok - ${label}: finance-only Wallet labels and direct denials, permitted keyboard links and Back focus`);
      }
    }
  } finally {
    await browser.close();
  }

  async function visit({ email, password }, lang, viewport, checkPage) {
    const context = await browser.newContext({ viewport });
    try {
      await context.addCookies([{ url: origin, name: "souqak-lang", value: lang }]);
      const response = await context.request.post(origin + "/api/account/sign-in", {
        headers: { Origin: origin }, data: { email, password }, maxRedirects: 0,
      });
      assert.equal(response.status(), 200, "synthetic sign-in");
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await checkPage(page);
      assert.deepEqual(errors, [], "browser errors");
    } finally {
      await context.close();
    }
  }
}

async function openMenu(page, phone) {
  if (phone) await page.locator("button[aria-controls=vendor-frame-menu]").press("Enter");
  return page.locator("#vendor-frame-menu");
}
