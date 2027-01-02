// VEN-038. After a build: SOUQAK_PUBLIC_STORES=1 SOUQAK_TEST_UPLOADS=1 node tools/app-local.mjs <port> tools/checks/vendor-store-details.mjs
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { png } from "../../tests/file-samples.ts";
import { openBrowser } from "./supplier-browser.mjs";

export default async function check({ origin, people, as, addPerson, uploads }) {
  assert.ok(uploads, "Run with SOUQAK_TEST_UPLOADS=1 to check synthetic store branding");
  const owner = (sql, values) => as(null, sql, values);
  const reader = await addPerson("ProfileReader");
  const limited = await addPerson("ProfileLimited");
  const dashboard = ["vendor.order.read", "vendor.catalog.read"];
  const read = [...dashboard, "vendor.store.read"];
  const stores = [
    { id: "profile-cedar", name: "Cedar", draft: "blue", live: "green" },
    { id: "profile-dune", name: "Dune", draft: "yellow", live: "default" },
    { id: "profile-closed", name: "Closed", draft: "green", live: "blue", closed: true },
  ];
  const [cedar, dune, closed] = stores;
  const branding = {
    draft: { logoFileId: `f-${randomUUID()}`, coverFileId: `f-${randomUUID()}` },
    live: { logoFileId: `f-${randomUUID()}`, coverFileId: `f-${randomUUID()}` },
  };
  const version = (store, phase) => ({
    theme: store[phase],
    profile: { handle: store.id, name: { ar: `${phase === "live" ? "المنشور" : "المسودة"} ${store.name}`, en: `${store.name} ${phase}` },
      ...(store === cedar ? branding[phase] : {}) },
  });

  for (const store of stores) {
    const members = [[reader.accountId, { membershipVersion: "v1" }]];
    if (store === cedar) members.push([limited.accountId, { membershipVersion: "v1" }]);
    await owner("INSERT INTO souqak.stores (id,active,kind,label) VALUES ($1,$2,'vendor',$3)", [store.id, !store.closed, store.name]);
    await owner("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [reader.accountId, store.id, read]);
    await owner("INSERT INTO souqak.store_handles (handle,merchant_id) VALUES ($1,$1)", [store.id]);
    await owner("INSERT INTO appearance_private.published_versions (merchant_id,revision,layout) VALUES ($1,1,$2)", [store.id, version(store, "live")]);
    await owner("INSERT INTO appearance_private.live_versions VALUES ($1,1,$1)", [store.id]);
    await owner("INSERT INTO appearance_private.drafts VALUES ($1,2,$2)", [store.id, version(store, "draft")]);
    await owner("INSERT INTO team_private.state (merchant_id,payload) VALUES ($1,$2)", [
      store.id, { members, pending: [], events: [] },
    ]);
    await owner("INSERT INTO inventory.entitlements VALUES ($1,$2,'v1','inventory.read')", [reader.accountId, store.id]);
  }
  await owner("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [limited.accountId, cedar.id, dashboard]);
  await owner("INSERT INTO inventory.entitlements VALUES ($1,$2,'v1','inventory.read')", [limited.accountId, cedar.id]);
  const draftLogo = png(120, 120);
  const publishedLogo = png(160, 120);
  const brokenCover = draftLogo.subarray(0, 16);
  const publishedCover = png(240, 120);
  for (const [id, bytes, width] of [[branding.draft.logoFileId, draftLogo, 120], [branding.live.logoFileId, publishedLogo, 160],
    [branding.draft.coverFileId, brokenCover, 120], [branding.live.coverFileId, publishedCover, 240]]) {
    const key = randomUUID();
    await uploads.seedContent(key, bytes);
    await owner(`INSERT INTO souqak.files
      (id,merchant_id,purpose,parent_id,position,name,media_type,bytes,width,height,sha256,storage_key,scan,uploaded_by,upload_key)
      VALUES ($1,$2,'store-picture',$1,1,'test.png','image/png',$3,$4,120,$5,$6,'clean',$7,$8)`,
    [id, cedar.id, bytes.length, width, createHash("sha256").update(bytes).digest("hex"), key, reader.accountId, randomUUID()]);
  }

  const snapshot = () => owner(`
    SELECT s.id, to_jsonb(d) AS draft, to_jsonb(v) AS published, to_jsonb(l) AS live,
      (SELECT jsonb_agg(to_jsonb(h) ORDER BY to_jsonb(h)::text) FROM souqak.setting_history h
        WHERE h.merchant_id=s.id) AS history
    FROM souqak.stores s
    JOIN appearance_private.drafts d ON d.merchant_id=s.id
    JOIN appearance_private.live_versions l ON l.merchant_id=s.id
    JOIN appearance_private.published_versions v ON v.merchant_id=s.id AND v.revision=l.revision
    WHERE s.id=ANY($1) ORDER BY s.id`, [stores.map(store => store.id)]);
  const privatePath = store => `/api/vendor/store/${store.id}`;
  const filePath = (store, id) => `/api/files/${id}?as=${store.id}`;
  async function json(request, path, status) {
    const response = await request.get(origin + path, { maxRedirects: 0 });
    assert.equal(response.status(), status, path);
    assert.match(response.headers()["cache-control"], /no-store/, path);
    return response.json();
  }
  const publicPages = () => Promise.all([cedar, dune].map(async store => {
    const response = await fetch(`${origin}/api/stores/${store.id}`);
    assert.equal(response.status, 200, store.id);
    return response.json();
  }));
  const { open, run, shot, sound } = await openBrowser({ origin, world: { people } });
  const settings = store => `/vendor/home?tab=settings&store=${store.id}`;
  const details = store => settings(store) + "&view=details";
  const snapshots = await snapshot();
  assert.equal(snapshots.length, 3);
  const publicBefore = await publicPages();
  async function assertUnchangedSnapshots() {
    assert.deepEqual(await snapshot(), snapshots);
    assert.deepEqual(await publicPages(), publicBefore);
  }
  const themeNames = { blue: ["أزرق", "Blue"], green: ["أخضر", "Green"], yellow: ["أصفر", "Yellow"], default: ["افتراضي", "Default"] };

  const cases = Object.fromEntries(["ar", "en"].flatMap(lang => [390, 1366].map(width =>
    [`selected store details ${lang} ${width}`, async () => {
      const seen = await open("ProfileReader", lang, width);
      const { page } = seen;
      const t = (ar, en) => lang === "ar" ? ar : en;
      const apiWrites = [];
      page.on("request", sent => {
        if (sent.method() !== "GET" && new URL(sent.url()).pathname.startsWith("/api/")) apiWrites.push(sent.method());
      });
      for (const store of [cedar, dune]) {
        await seen.go("/vendor/home?tab=settings");
        await page.getByRole("link", { name: version(store, "live").profile.name[lang], exact: true }).click();
        await page.waitForURL(origin + settings(store));
        const link = page.getByRole("link", { name: t("بيانات المتجر", "Store details"), exact: true });
        await link.waitFor();
        const inert = page.getByRole("list", { name: t("غير متاحة في لوحة التحكم حاليًا:", "Not available in your dashboard at the moment:"), exact: true });
        assert.equal(await inert.getByRole("listitem").count(), 5);
        assert.equal(await inert.locator("a,button,input,[tabindex],[role=button],[role=link]").count(), 0);
        await link.focus();
        await page.keyboard.press("Enter");
        await page.waitForURL(origin + details(store));
        for (const [stage, name] of [["draft", t("المسودة", "Draft")], ["live", t("النسخة المنشورة", "Published")]]) {
          const card = page.getByRole("region", { name, exact: true });
          await card.getByText(version(store, stage).profile.name[lang], { exact: true }).waitFor();
          assert.equal(await card.getByText(t(...themeNames[store[stage]]), { exact: true }).count(), 1);
          const swatch = card.locator(`[aria-hidden="true"][data-theme="${store[stage]}"]`);
          assert.ok(await swatch.isVisible());
          assert.notEqual(await swatch.evaluate(node => getComputedStyle(node).backgroundColor), "rgba(0, 0, 0, 0)");
          const unavailable = card.getByText(t("غير متاح", "Unavailable"), { exact: true });
          if (store === cedar) {
            const logo = card.getByRole("img", { name: t("شعار المتجر", "Store logo"), exact: true });
            await logo.waitFor();
            assert.equal(await logo.evaluate(image => image.src), origin + filePath(cedar, branding[stage].logoFileId));
            await logo.evaluate(image => image.decode());
            const cover = card.getByRole("img", { name: t("صورة غلاف المتجر", "Store cover image"), exact: true });
            if (stage === "draft") {
              await unavailable.nth(1).waitFor();
              assert.equal(await cover.count(), 0);
            } else {
              assert.equal(await cover.evaluate(image => image.src), origin + filePath(cedar, branding.live.coverFileId));
              await cover.evaluate(image => image.decode());
            }
          } else {
            assert.equal(await card.locator("img[src*='/api/files/']").count(), 0);
            for (const name of [version(cedar, "draft").profile.name[lang], version(cedar, "live").profile.name[lang]]) {
              assert.equal(await card.getByText(name, { exact: true }).count(), 0);
            }
          }
          assert.equal(await unavailable.count(), store === cedar ? stage === "draft" ? 2 : 1 : 3);
        }
        assert.equal(await page.locator("main :is(form,input,select,textarea,[contenteditable])").count(), 0);
        await sound(page, width, "main");
        await shot(page, `details-${store.id}-${lang}-${width}`, true);
        await page.getByRole("link", { name: t("العودة إلى إعدادات المتجر", "Back to store settings") }).click();
        await page.waitForURL(origin + settings(store) + "#settings-store-details");
        await link.waitFor();
      }
      assert.deepEqual(apiWrites, []);
      return seen;
    }])));
  await run(cases, {
    "private branding is scoped to its store": async () => {
      const member = await open("ProfileReader", "en", 1366);
      const { request } = member.context;
      const logo = await request.get(origin + filePath(cedar, branding.draft.logoFileId));
      assert.equal(logo.status(), 200);
      assert.match(logo.headers()["cache-control"], /no-store/);
      assert.deepEqual(await logo.body(), draftLogo);
      const published = await request.get(origin + filePath(cedar, branding.live.logoFileId));
      assert.equal(published.status(), 200);
      assert.deepEqual(await published.body(), publishedLogo);
      const cover = await request.get(origin + filePath(cedar, branding.draft.coverFileId));
      assert.equal(cover.status(), 200);
      assert.deepEqual(await cover.body(), brokenCover);
      const liveCover = await request.get(origin + filePath(cedar, branding.live.coverFileId));
      assert.equal(liveCover.status(), 200);
      assert.deepEqual(await liveCover.body(), publishedCover);
      assert.deepEqual(await json(request, filePath(dune, branding.draft.logoFileId), 404), { error: "missing" });
      assert.deepEqual(await json(request, filePath(dune, branding.draft.coverFileId), 404), { error: "missing" });
      const publicCover = await fetch(`${origin}/api/files/${branding.live.coverFileId}`);
      assert.equal(publicCover.status, 200);
      assert.deepEqual(Buffer.from(await publicCover.arrayBuffer()), publishedCover);
      return member;
    },
    "mounted protected store reads": async () => {
      const member = await open("ProfileReader", "en", 1366);
      const guest = await open(null, "en", 1366);
      const noRight = await open("ProfileLimited", "en", 1366);
      const foreign = await open("vendor", "en", 1366);
      try {
        const { request } = member.context;
        for (const [index, store] of [cedar, dune].entries()) {
          const { result } = await json(request, privatePath(store), 200);
          assert.equal(result.revision, "2");
          assert.deepEqual(result.page, version(store, "draft"));
          assert.deepEqual(result.live, { revision: "1", page: version(store, "live") });
          assert.equal(publicBefore[index].result.name.en, version(store, "live").profile.name.en);
          assert.equal(publicBefore[index].result.theme, store.live);
          assert.ok(!JSON.stringify(publicBefore[index]).includes(version(store, "draft").profile.name.en));
        }
        for (const [caller, store, status, error] of [
          [guest, cedar, 401, "signed_out"], [noRight, cedar, 403, "denied"],
          [foreign, cedar, 403, "denied"],
        ]) {
          assert.deepEqual(await json(caller.context.request, privatePath(store), status), { error });
        }
        await assertUnchangedSnapshots();
        return member;
      } finally {
        await Promise.all([guest.context.close(), noRight.context.close(), foreign.context.close()]);
      }
    },
    "inactive store dashboard denial": async () => {
      const member = await open("ProfileReader", "en", 1366);
      await member.go(details(closed));
      await member.page.getByRole("alert").filter({ hasText: "You can’t view this dashboard." }).waitFor();
      assert.equal(await member.page.getByRole("region", { name: "Draft" }).count(), 0);
      return member;
    },
    "inactive store profile is private and requires store read": async () => {
      const member = await open("ProfileReader", "en", 1366);
      try {
        const { request } = member.context;
        const { result } = await json(request, privatePath(closed), 200);
        assert.equal(result.revision, "2");
        assert.deepEqual(result.page, version(closed, "draft"));
        assert.deepEqual(result.live, { revision: "1", page: version(closed, "live") });
        assert.deepEqual(result.versions.map(item => item.revision), ["1"]);
        assert.deepEqual(result.history.map(({ id, action, revision, changes }) => ({ id, action, revision, changes })),
          [{ id: closed.id, action: "edit", revision: "2", changes: { parts: ["profile.handle", "profile.name", "theme"] } }]);
        const publicResponse = await fetch(`${origin}/api/stores/${closed.id}`);
        assert.equal(publicResponse.status, 404);
        await owner("UPDATE souqak.memberships SET permissions=$3 WHERE user_id=$1 AND merchant_id=$2", [reader.accountId, closed.id, dashboard]);
        assert.deepEqual(await json(request, privatePath(closed), 403), { error: "denied" });
      } finally {
        await member.context.close();
      }
    },
    "settings row is inert without store read": async () => {
      assert.deepEqual(await owner(`
        SELECT s.active AS store_active, m.active AS member_active, m.permissions,
          EXISTS (SELECT FROM inventory.entitlements e
            WHERE e.user_id=m.user_id AND e.merchant_id=m.merchant_id AND e.capability='inventory.read') AS stock_entitled
        FROM souqak.memberships m JOIN souqak.stores s ON s.id=m.merchant_id
        WHERE m.user_id=$1 AND s.id=$2`, [limited.accountId, cedar.id]),
      [{ store_active: true, member_active: true, permissions: dashboard, stock_entitled: true }]);
      const noRight = await open("ProfileLimited", "en", 1366);
      await noRight.go(settings(cedar));
      const panel = noRight.page.getByRole("region", { name: "Other settings", exact: true });
      assert.equal(await panel.count(), 1, await noRight.page.locator("main").innerText());
      const row = panel.getByRole("listitem").filter({ hasText: "Store details" });
      assert.equal(await row.count(), 1);
      assert.equal(await row.locator("a,button,input,[tabindex],[role=button],[role=link]").count(), 0);
      assert.equal(await noRight.page.getByRole("link", { name: "Store details", exact: true }).count(), 0);
      assert.equal(await noRight.page.getByRole("region", { name: "Draft" }).count(), 0);
      return noRight;
    },
    ...Object.fromEntries([["missing store read", "ProfileLimited"], ["foreign member", "vendor"]].map(([label, person]) =>
      [`direct dashboard denial for ${label}`, async () => {
        const caller = await open(person, "en", 1366);
        await caller.go(details(cedar));
        await caller.page.getByRole("alert").filter({ hasText: "You can’t view this dashboard." }).waitFor();
        assert.equal(await caller.page.getByRole("region", { name: "Draft" }).count(), 0);
        return caller;
      }])),
    "dashboard permission loss and continued access to the other store": async () => {
      const member = await open("ProfileReader", "en", 1366);
      await member.go(details(cedar));
      await member.page.getByText(version(cedar, "draft").profile.name.en, { exact: true }).waitFor();
      await owner("UPDATE souqak.memberships SET permissions=$3 WHERE user_id=$1 AND merchant_id=$2", [reader.accountId, cedar.id, dashboard]);
      await member.page.evaluate(() => dispatchEvent(new Event("focus")));
      await member.page.getByRole("alert").filter({ hasText: "You can’t view this dashboard." }).waitFor();
      assert.equal(await member.page.getByRole("region", { name: "Draft" }).count(), 0);
      await member.go(details(dune));
      await member.page.getByText(version(dune, "draft").profile.name.en, { exact: true }).waitFor();
      return member;
    },
    "unchanged private and public store snapshots": async () => {
      await assertUnchangedSnapshots();
    },
  });
}
