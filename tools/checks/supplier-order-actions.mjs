// After a build: node tools/app-local.mjs <free port> tools/checks/supplier-order-actions.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import { addSupplierOrders, good } from "../../tests/fixtures/supplier-orders.mjs";
import { readSellerOrder } from "../../lib/server/fulfilment.ts";
import { openBrowser } from "./supplier-browser.mjs";

export default async function check({ origin, as, database }) {
  const admin = (sql, values) => as(null, sql, values);
  const world = await addSupplierOrders({ admin, db: database });
  const { open, rest, run, shot, sound } = await openBrowser({ origin, world });
  const list = "/supplier/orders?store=sup-one";
  const place = () => world.place("2026-03-02T13:00:00Z", [{ productId: "oak-chair", quantity: 1 }]);
  const read = id => good(readSellerOrder(world.supplier, "supplier", id));
  const url = (id, store = "sup-one") => origin + "/api/supplier/orders/" + store + "/" + id;
  const send = async (at, name, id, data, store = "sup-one") => {
    const response = await at.context.request.post(url(id, store), {
      headers: { origin, "x-souqak-account": world.people[name].accountId }, data,
    });
    return [response.status(), await response.json()];
  };
  const watch = (page, id) => {
    const posts = [];
    page.on("request", req => {
      if (req.method() === "POST" && req.url() === url(id)) posts.push(req.postDataJSON());
    });
    return posts;
  };
  const stored = id => admin(`SELECT status, revision::text,
    (SELECT count(*)::int FROM souqak.fulfilment_actions a WHERE a.order_id = w.order_id) AS actions,
    (SELECT count(*)::int FROM souqak.order_declines d WHERE d.order_id = w.order_id) AS declines,
    (SELECT count(*)::int FROM souqak.parcels p WHERE p.order_id = w.order_id) AS parcels
    FROM souqak.wholesale_orders w WHERE w.order_id = $1`, [id]);
  const status = at => at.drawer.getByRole("button", { name: "Change status" });
  const options = at => at.drawer.locator("#order-steps");
  const detail = (at, id) => at.go(list + "&order=" + id);
  const stage = (at, value) => expect(at.drawer.locator("header [data-stage]")).toHaveAttribute("data-stage", value);

  await run({
    async "SUP-026 cancel and transition through prepared, packed and shipped"() {
      const id = await place(), at = await open("supplier", "en", 1366), { page, drawer } = at;
      const posts = watch(page, id), before = await stored(id);
      await detail(at, id);
      await stage(at, "new");
      await rest(page);
      await status(at).press("Enter");
      await expect(options(at)).toBeVisible();
      await shot(page, "status-en-1366");
      await sound(page, 1366, "dialog[open]");
      await page.keyboard.press("Escape");
      await expect(options(at)).toBeHidden();
      await expect(status(at)).toBeFocused();
      assert.deepEqual(posts, []);
      assert.deepEqual(await stored(id), before);
      for (const [step, label, next] of [
        ["accept", "Accept the order", "being_prepared"],
        ["pack", "Ready to ship", "ready_to_ship"],
        ["ship", "Shipped", "shipped"],
      ]) {
        await rest(page);
        await status(at).click();
        await rest(page);
        await options(at).getByRole("button", { name: label, exact: true }).dblclick();
        await stage(at, next);
        assert.equal((await read(id)).stage, next);
        assert.equal(posts.at(-1).action, step);
      }
      assert.deepEqual(posts.map(post => post.action), ["accept", "pack", "ship"]);
      await expect(status(at)).toHaveCount(0);
      await expect(drawer.getByRole("button", { name: "Reject order" })).toHaveCount(0);
      assert.equal((await stored(id))[0].actions, 3);
      assert.equal((await stored(id))[0].parcels, 1);
      await rest(page);
      await page.keyboard.press("Escape");
      await expect(drawer).toBeHidden();
      await expect(at.row(id).locator("xpath=ancestor::tr")).toContainText("Shipped");
      return at;
    },
    async "SUP-026 stale, fresh review and replay after a lost response"() {
      const id = await place(), at = await open("supplier", "en", 1366), { page } = at;
      const posts = watch(page, id);
      await detail(at, id);
      await rest(page);
      await status(at).click();
      const accept = { action: "accept", revision: (await read(id)).revision, key: randomUUID() };
      const [accepted] = await send(at, "supplier", id, accept);
      assert.equal(accepted, 200);
      await rest(page);
      await options(at).getByRole("button", { name: "Accept the order" }).click();
      await expect(at.drawer.getByRole("alert")).toContainText("This is how it stands now");
      await stage(at, "being_prepared");
      const intercept = url(id);
      const lose = async route => {
        if (route.request().method() !== "POST") return route.continue();
        await route.fetch();
        await route.abort("failed");
        await page.unroute(intercept, lose);
      };
      await page.route(intercept, lose);
      await rest(page);
      await status(at).click();
      await rest(page);
      await options(at).getByRole("button", { name: "Shipped", exact: true }).dblclick();
      const retry = at.drawer.getByRole("button", { name: "Retry change" });
      await expect(retry).toBeVisible();
      assert.equal((await read(id)).stage, "shipped");
      const after = await stored(id);
      await rest(page);
      await retry.click();
      await stage(at, "shipped");
      assert.deepEqual(posts.slice(-2).map(post => post.action), ["ship", "ship"]);
      assert.deepEqual(posts.at(-1), posts.at(-2));
      assert.deepEqual(await stored(id), after);
      assert.equal(after[0].actions, 2);
      assert.equal(after[0].parcels, 1);
      const simulated = at.errors.splice(0);
      assert.ok(simulated.every(error => /Failed to load resource.*(?:409|ERR_FAILED)/.test(error)), simulated.join("\n"));
      return at;
    },
    async "SUP-027 required reason, both dismissals, and single durable rejection"() {
      const id = await place(), at = await open("supplier", "ar", 390), { page, drawer } = at;
      const posts = watch(page, id), before = await stored(id);
      await detail(at, id);
      await rest(page);
      await drawer.getByRole("button", { name: "تغيير الحالة" }).tap();
      await expect(options(at)).toBeVisible();
      await page.locator("html[data-hold]").waitFor({ state: "detached", timeout: 2500 });
      await shot(page, "status-ar-390");
      await sound(page, 390, "dialog[open]");
      await page.keyboard.press("Escape");
      const trigger = drawer.getByRole("button", { name: "رفض الطلب", exact: true });
      const ask = page.getByRole("dialog", { name: "رفض الطلب؟" });
      const no = ask.getByRole("button", { name: "لا، احتفظ بالطلب" });
      const yes = ask.getByRole("button", { name: "رفض الطلب", exact: true });
      const field = ask.getByRole("textbox", { name: "سبب الرفض" });
      const reason = "المنتج غير متوفر الآن";
      await rest(page);
      await trigger.tap();
      await expect(no).toBeFocused();
      await rest(page);
      await shot(page, "reject-ar-390");
      await sound(page, 390, "dialog dialog[open]");
      await yes.tap();
      await expect(field).toBeFocused();
      await expect(ask.getByRole("alert")).toBeVisible();
      assert.deepEqual(posts, []);
      await field.fill(reason);
      await rest(page);
      await no.tap();
      await expect(ask).toBeHidden();
      await expect(trigger).toBeFocused();
      assert.deepEqual(await stored(id), before);
      await rest(page);
      await trigger.tap();
      await expect(field).toHaveValue(reason);
      await page.keyboard.press("Escape");
      await expect(ask).toBeHidden();
      await expect(drawer).toBeVisible();
      await expect(trigger).toBeFocused();
      assert.deepEqual(posts, []);
      assert.deepEqual(await stored(id), before);
      await rest(page);
      await trigger.tap();
      await expect(field).toHaveValue(reason);
      await rest(page);
      await yes.dblclick();
      await stage(at, "cancelled");
      await expect(drawer.getByText(reason, { exact: true })).toBeVisible();
      assert.deepEqual(posts.map(post => [post.action, post.reason]), [["decline", reason]]);
      assert.equal((await stored(id))[0].declines, 1);
      const after = await stored(id);
      assert.equal((await send(at, "supplier", id, posts[0]))[0], 200);
      assert.deepEqual(await stored(id), after);
      await page.reload();
      await stage(at, "cancelled");
      assert.equal((await read(id)).declineReason, reason);
      return at;
    },
  }, {
    async "SUP-026 and SUP-027 deny cross-store, read-only, lost read, bad reason and ineligible decline"() {
      const id = await place();
      const reader = await open("supplierReads", "en", 1366);
      const other = await open("supplierEmpty", "en", 1366);
      const supplier = await open("supplier", "en", 1366);
      try {
        const write = { action: "decline", reason: "Synthetic rejection", key: randomUUID(), revision: (await read(id)).revision };
        const before = await stored(id);
        await detail(reader, id);
        await stage(reader, "new");
        await expect(status(reader)).toHaveCount(0);
        await expect(reader.drawer.getByRole("button", { name: "Reject order" })).toHaveCount(0);
        assert.deepEqual(await send(reader, "supplierReads", id, write), [403, { error: "denied" }]);
        assert.deepEqual(await send(other, "supplierEmpty", id, write, "sup-empty"), [404, { error: "missing" }]);
        assert.deepEqual(await send(supplier, "supplier", id, { ...write, reason: "  " }), [400, { error: "invalid", fields: { reason: "required" } }]);
        const shipped = world.orders.shipped;
        assert.deepEqual(await send(supplier, "supplier", shipped, { ...write, revision: (await read(shipped)).revision }), [409, { error: "state" }]);
        await world.revoke();
        assert.deepEqual(await send(supplier, "supplier", id, write), [403, { error: "denied" }]);
        assert.deepEqual(await stored(id), before);
      } finally {
        await Promise.all([reader, other, supplier].map(at => at.context.close()));
      }
    },
  });
}
