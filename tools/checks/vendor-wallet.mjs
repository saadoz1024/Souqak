// After a production build, use tools/app-local.mjs to run against the isolated synthetic database.
import assert from "node:assert/strict";
import { openBrowser } from "./supplier-browser.mjs";

const wallet = "/vendor/home?tab=wallet&store=test-one";
const id = "00000000-0000-0000-0000-000000000021";
const foreignId = "00000000-0000-0000-0000-000000000099";
const exportPath = `/api/vendor/wallet/test-one/${id}/reference`;
const words = {
  en: { wallet: "Wallet", menu: "Store menu", paid: "Paid", next: "Next", open: "View details", detail: "Transaction details",
    back: "Back to transactions", download: "Download transaction reference", empty: "No transactions match this filter." },
  ar: { wallet: "المحفظة", menu: "قائمة المتجر", paid: "تم الدفع", next: "التالي", open: "عرض التفاصيل", detail: "تفاصيل المعاملة",
    back: "العودة إلى المعاملات", download: "تحميل مرجع المعاملة", empty: "لا توجد معاملات بهذه الحالة." },
};

export default async function check({ origin, people, as, addPerson }) {
  const admin = (sql, values) => as(null, sql, values);
  const enabled = process.env.SOUQAK_WALLET_REFERENCE_EXPORT === "1";
  await addPerson("noFinance", { "test-one": "read" });
  await addPerson("otherFinance", { "test-two": "all" });
  await admin(`INSERT INTO souqak.synthetic_wallet_transactions
    SELECT 'test-one', lpad(i::text,32,'0')::uuid, 'earnings', i::text, 12345,
        '2026-12-28'::timestamptz - i * interval '1 hour', 'paid', 'SYN-WALLET-' || i
    FROM generate_series(1,21) i
    UNION ALL SELECT 'test-two', $1::uuid, 'fee', '999', -99, now(), 'rejected', 'SYN-OTHER-999'`, [foreignId]);
  await admin("INSERT INTO souqak.wallet_reference_entitlements VALUES ('test-one')");
  const { open, run, settle, shot, sound } = await openBrowser({ origin, world: { people } });
  const cases = {};

  for (const [lang, w] of Object.entries(words)) for (const width of [390, 1366]) {
    cases[`wallet ${lang} ${width}`] = async () => {
      const seen = await open("vendor", lang, width);
      const { page, go } = seen;
      await go("/vendor/home?tab=products&store=test-one");
      if (width === 390) await page.getByRole("button", { name: w.menu, exact: true }).click();
      await page.getByRole("link", { name: w.wallet, exact: true }).click();
      await page.waitForURL(origin + wallet);
      await page.getByRole("link", { name: w.paid, exact: true }).click();
      await page.getByRole("link", { name: w.next, exact: true }).click();
      const list = wallet + "&status=paid&page=2";
      await page.waitForURL(origin + list);
      await sound(page, width, "section[aria-labelledby=wallet-transactions]");
      await shot(page, `wallet-ledger-${lang}-${width}`);
      const transaction = page.getByRole("link", { name: `${w.open} · 21`, exact: true });
      await transaction.focus();
      await page.keyboard.press("Enter");
      await page.getByRole("heading", { name: w.detail }).waitFor();
      await settle(page);
      assert.match(await page.locator("dl").innerText(), /123\.45/);
      assert.doesNotMatch(await page.content(), /SYN-WALLET-21/);
      const button = page.getByRole("button", { name: w.download, exact: true });
      assert.equal(await button.isEnabled(), enabled);
      if (enabled) {
        const waiting = page.waitForEvent("download");
        await button.click();
        const file = await waiting;
        assert.equal(file.suggestedFilename(), "wallet-reference.txt");
        const chunks = await (await file.createReadStream()).toArray();
        assert.equal(Buffer.concat(chunks).toString(), "SYN-WALLET-21\n");
      }
      await sound(page, width, "section[aria-labelledby=wallet-detail]");
      await shot(page, `wallet-detail-${lang}-${width}`);
      await page.getByRole("link", { name: w.back, exact: true }).click();
      await page.waitForURL(origin + list);
      assert.equal(await page.getByRole("link", { name: w.paid, exact: true }).getAttribute("aria-current"), "true");
      await transaction.waitFor();
      await go(wallet + "&status=transit");
      await page.getByText(w.empty, { exact: true }).waitFor();
      return seen;
    };
  }

  await run(cases, {
    "wallet refusals and missing transaction": async () => {
      const outsider = await open("otherFinance", "en", 1366);
      const noFinance = await open("noFinance", "en", 1366);
      const vendor = await open("vendor", "en", 1366);
      try {
        for (const seen of [outsider, noFinance]) {
          await seen.go(wallet + "&transaction=" + id);
          await seen.page.getByRole("main").getByRole("alert").waitFor();
          assert.equal(await seen.page.locator("dl").count(), 0);
          assert.equal((await seen.context.request.get(origin + exportPath)).status(), 403);
        }
        await vendor.go(wallet + "&transaction=" + foreignId);
        await vendor.page.getByText("We couldn’t find this transaction.", { exact: true }).waitFor();
        assert.doesNotMatch(await vendor.page.content(), /SYN-OTHER-999/);
        const foreignExport = `/api/vendor/wallet/test-one/${foreignId}/reference`;
        assert.equal((await vendor.context.request.get(origin + foreignExport)).status(), enabled ? 404 : 403);
        assert.equal((await vendor.context.request.get(origin + exportPath)).status(), enabled ? 200 : 403);
        if (enabled) {
          await vendor.go(wallet + "&transaction=" + id);
          const button = vendor.page.getByRole("button", { name: words.en.download, exact: true });
          await button.waitFor();
          await admin("UPDATE souqak.synthetic_wallet_transactions SET export_reference=NULL WHERE merchant_id='test-one' AND id=$1", [id]);
          const response = vendor.page.waitForResponse(r => new URL(r.url()).pathname === exportPath);
          await button.click();
          assert.equal((await response).status(), 404);
          await vendor.page.getByText("Couldn’t download the reference. Refresh and try again.", { exact: true }).waitFor();
          const expected = vendor.errors.findIndex(message => /404.*Not Found/.test(message));
          if (expected !== -1) vendor.errors.splice(expected, 1);
          await vendor.page.reload();
          await vendor.ready();
          assert.equal(await button.isDisabled(), true);
        }
      } finally {
        await outsider.context.close();
        await noFinance.context.close();
      }
      return vendor;
    },
  });
}
