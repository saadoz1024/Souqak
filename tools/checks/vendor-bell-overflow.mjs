// Run with tools/app-local.mjs on an unused loopback port after building the candidate.
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

const stores = [["test-one", 99], ["test-two", 100]];
const rights = ["vendor.order.read", "vendor.catalog.read"];

export default async function check({ origin, as, addPerson }) {
  const person = await addPerson("vendorBellOverflow");
  const personId = person.accountId;
  for (const [store] of stores) {
    await as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [personId, store, rights]);
  }

  const notices = () => as(null, `SELECT id, merchant_id, read_at::text AS read_at
    FROM souqak.notifications WHERE person_id=$1 ORDER BY id`, [personId]);
  const inbox = store => new URL(`/vendor/home?tab=notifications&store=${store}`, origin);

  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const page = await context.newPage();
    const bell = page.locator("#vendor-frame-notifications");
    const badge = bell.locator("bdi");
    const count = page.getByTestId("unread-count");

    await page.goto(inbox(stores[0][0]).href);
    await page.locator("#email").fill(person.email);
    await page.locator("#password").fill(person.password);
    await page.locator("#password").press("Enter");
    await expect(count).toBeVisible({ timeout: 90_000 });

    // An unread account notice, including the sign-in, belongs to both store bells.
    const [{ unread: shared }] = await as(null, `SELECT count(*)::int AS unread
      FROM souqak.notifications
      WHERE person_id=$1 AND merchant_id IS NULL AND kind LIKE 'account.%' AND read_at IS NULL`, [personId]);
    for (const [store, total] of stores) {
      const size = total - shared;
      assert.ok(size > 0, "the dedicated fixture has too many shared notices");
      const [{ saved }] = await as(null, `SELECT sum(souqak.notify(
          'vendor.order.new', gen_random_uuid()::text, person => $1, business => $2,
          permission => 'vendor.order.read', vals => jsonb_build_object('number', serial::text)
        ))::int AS saved FROM generate_series(1, $3::int) AS fixture(serial)`, [personId, store, size]);
      assert.equal(saved, size, `fixture notices stored for ${store}`);
    }
    const before = await notices();

    const writes = [];
    context.on("request", request => {
      const { pathname } = new URL(request.url());
      if (request.method() === "POST" &&
          (pathname === "/api/notifications/read" || /^\/api\/vendor\/notices\/[^/]+\/read$/.test(pathname))) {
        writes.push(pathname);
      }
    });

    for (const lang of ["ar", "en"]) {
      await context.addCookies([{ url: origin, name: "souqak-lang", value: lang }]);
      for (const [store, total] of stores) {
        const url = inbox(store);
        await page.goto(url.href);
        const label = lang === "ar" ? `الإشعارات، ${total} غير مقروءة` : `Notifications, ${total} unread`;
        await expect(bell).toHaveAccessibleName(label);
        await expect(badge).toBeVisible();
        await expect(badge).toHaveText(total === 99 ? "99" : "99+");
        await expect(count).toHaveText(String(total));
        const { id } = before.find(row => row.merchant_id === store && row.read_at === null);
        url.searchParams.set("notice", id);
        await page.goto(url.href);
        await expect(page.locator("#vendor-notification")).toBeVisible();
        await expect(bell).toHaveAccessibleName(label);
        await expect(badge).toHaveText(total === 99 ? "99" : "99+");
        await expect(count).toHaveText(String(total));
      }
    }

    assert.deepEqual(writes, [], "viewing an inbox or notice sent a read write");
    assert.deepEqual(await notices(), before, "viewing an inbox or notice changed stored notifications");
    console.log("ok - 99 and 100 unread stay store scoped in both languages, with 99+ only at 100 and no read writes");
  } finally {
    await browser.close();
  }
}
