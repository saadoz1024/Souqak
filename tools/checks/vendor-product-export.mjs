// After a build: node tools/app-local.mjs <free port> tools/checks/vendor-product-export.mjs
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, expect } from "@playwright/test";

const store = "test-one";
const endpoint = "/api/vendor/catalog-export/" + store;
const path = "/vendor/home?tab=products&store=test-one&search=Test+product&status=published&period=7d&page=2";
const labels = {
  ar: ["تصدير نتائج التصفية", "تصدير المنتجات المحددة", "تعذّر تصدير المنتجات. حاول مرة أخرى."],
  en: ["Export filtered products", "Export selected products", "Couldn’t export products. Try again."],
};

export default async function check({ origin, as, people }) {
  const vendor = people.vendor;
  const shots = process.env.SOUQAK_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const setCapability = allowed => as(null, `UPDATE souqak.memberships SET permissions=CASE WHEN $3::boolean
    THEN array_append(permissions, 'vendor.catalog.export') ELSE array_remove(permissions, 'vendor.catalog.export') END
    WHERE user_id=$1 AND merchant_id=$2`, [vendor.accountId, store, allowed]);
  await as(null, `INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en,
      description_ar, description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
    SELECT 'export-check-' || n, $1, 'export-check-' || n, true, 'منتج إضافي ' || n, 'Test product ' || n,
      'Not for export', 'Not for export', 'private-category', 'test-brand', 105, 900, 4, 'store', 3
    FROM generate_series(13,15) n`, [store]);
  const foreign = (await as(null, "SELECT number::integer FROM souqak.products WHERE merchant_id='test-two' ORDER BY number LIMIT 1"))[0].number;
  const olderNumbers = (await as(null, "SELECT number::integer FROM souqak.products WHERE merchant_id=$1 AND published ORDER BY number LIMIT 3",
    [store])).map(row => row.number);

  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const [lang, [filtered, selected, failure]] of Object.entries(labels)) {
      for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 900 }]) {
        const tag = lang + "-" + viewport.width;
        const context = await browser.newContext({ viewport, hasTouch: viewport.width < 700, acceptDownloads: true });
        try {
          await context.addCookies([{ url: origin, name: "souqak-lang", value: lang }]);
          const page = await context.newPage();
          const errors = [];
          page.on("pageerror", error => errors.push(error.message));
          const exportFiltered = page.getByRole("button", { name: filtered, exact: true });
          const exportSelected = page.getByRole("button", { name: selected, exact: true });
          await page.goto(origin + path);
          await page.locator("#email").fill(vendor.email);
          await page.locator("#password").fill(vendor.password);
          await page.locator("#password").press("Enter");
          await expect(page.getByTestId("product-total")).toHaveAttribute("data-total", "13");
          await expect(exportFiltered).toHaveCount(0);
          await setCapability(true);
          await page.reload();
          await expect(exportFiltered).toBeEnabled();
          await expect(exportSelected).toBeDisabled();
          const rowCheck = page.locator("#choose-" + olderNumbers[0]);
          await rowCheck.press("Space");
          await expect(rowCheck).toBeChecked();
          const activeUrl = page.url();
          const currentPath = new URL(activeUrl);
          assert.equal(currentPath.searchParams.get("page"), "2");
          assert.ok(currentPath.searchParams.has("choose"));

          await page.route("**" + endpoint, route => route.fulfill({ status: 503, json: { error: "unavailable" } }), { times: 1 });
          await exportSelected.press("Enter");
          await expect(page.getByText(failure)).toBeVisible();
          assert.equal(page.url(), activeUrl);
          await expect(rowCheck).toBeChecked();

          for (const [button, rows] of [[exportSelected, 1], [exportFiltered, 13]]) {
            const download = page.waitForEvent("download");
            await button.press("Enter");
            const file = await download;
            assert.equal(file.suggestedFilename(), "products.csv");
            const csv = await readFile(await file.path(), "utf8");
            const lines = csv.trimEnd().split("\r\n");
            assert.equal(lines[0], "\uFEFFnumber,name_ar,name_en,price,currency,status");
            assert.equal(lines.length, rows + 1);
            assert.ok(lines.some(line => line.startsWith(olderNumbers[0] + ",")));
            assert.ok(!lines.some(line => line.startsWith(foreign + ",")));
            assert.doesNotMatch(csv, /Not for export|Test description|private-category|test-brand/);
            assert.equal(page.url(), activeUrl);
            await expect(rowCheck).toBeChecked();
          }

          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
          for (const action of [exportFiltered, exportSelected]) assert.ok((await action.boundingBox()).height >= 44);
          if (shots) {
            await exportFiltered.scrollIntoViewIfNeeded();
            await page.screenshot({ path: join(shots, tag + ".png") });
          }
          const direct = numbers => page.request.post(origin + endpoint, {
            headers: { origin, "x-souqak-account": vendor.accountId }, data: { mode: "selected", numbers },
          });
          assert.equal((await direct([olderNumbers[0], foreign])).status(), 404);
          await setCapability(false);
          assert.equal((await direct([olderNumbers[0]])).status(), 403);
          await page.reload();
          await expect(exportFiltered).toHaveCount(0);
          assert.deepEqual(errors, []);
          console.log(`ok - VEN-070 ${tag} downloads, failure and list state, foreign selection and revoked permission`);
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
}
