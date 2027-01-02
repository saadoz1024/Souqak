import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, mkdir } from "node:fs/promises";
import { form, value } from "../../tests/fixtures/product-options.mjs";
import { chromium, expect } from "@playwright/test";

const homeRights = ["vendor.order.read", "vendor.catalog.read"];
const quoteRight = "vendor.quote.request";
const store = "test-one";
const directory = "/vendor/home?tab=suppliers&store=" + store;
const supplierId = "indigo-weaving";
const profileUrl = directory + "&supplier=" + supplierId;
const productPath = "/api/vendor/quotes/" + store + "/products/" + supplierId;
const names = { ar: "النسيج النيلي", en: "Indigo Weaving" };
const goods = [
  ["canvas-roll", "لفة قماش", "Canvas roll"],
  ["linen-roll", "لفة كتان", "Linen roll"],
];
const other = [["paper-roll", "لفة ورق", "Paper roll"]];
const sizes = [
  { width: 390, height: 844 },
  { width: 1366, height: 900 },
];

export default async function check({ origin, as, addPerson, database }) {
  async function account(name, quote, listed) {
    const person = await addPerson(name);
    const rights = quote ? [...homeRights, quoteRight] : homeRights;
    const { accountId } = person;
    await as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [accountId, store, rights]);
    const payload = { members: [[accountId, { permissions: rights, owner: false, manage: false,
      membershipVersion: name + "-v1" }]], pending: [], events: [] };
    await as(null, `INSERT INTO team_private.state AS held (merchant_id, payload) VALUES ($1,$2::jsonb)
      ON CONFLICT (merchant_id) DO UPDATE SET payload =
        jsonb_set(held.payload, '{members}', (held.payload->'members') || (excluded.payload->'members'))`,
    [store, JSON.stringify(payload)]);
    await as(null, "INSERT INTO dashboard.entitlements VALUES ($1,$2,'vendor','home')", [accountId, store]);
    if (listed) await as(null, "INSERT INTO directory.entitlements VALUES ($1,$2,'vendor.suppliers.read')", [accountId, store]);
    return person;
  }

  async function supplier(id, name, products) {
    const merchant = id + "-source";
    const profile = { id, name, city: { ar: "جدة", en: "Jeddah" }, category: { ar: "نسيج", en: "Textiles" },
      products: products.map(([, ar, en]) => ({ ar, en })), rating: 4, minimumHalalas: 0 };
    await as(null, "INSERT INTO souqak.stores (id,active,kind) VALUES ($1,true,'supplier')", [merchant]);
    await as(null, "INSERT INTO directory.profiles (merchant_id,kind,profile,active) VALUES ($1,'supplier',$2::jsonb,true)",
      [merchant, JSON.stringify(profile)]);
    await as(null, "UPDATE directory.profiles SET listed=true,approved_revision=revision WHERE merchant_id=$1", [merchant]);
    for (const [id, ar, en] of products)
      await as(null, `INSERT INTO souqak.products (id,merchant_id,slug,published,name_ar,name_en,description_ar,
        description_en,category,brand,price_halalas,original_halalas,rating,store_label,cost_halalas)
        VALUES ($1,$2,$1,true,$3,$4,'وصف','Description','home','fixture',2500,2500,4,'Fixture',0)`, [id, merchant, ar, en]);
  }

  const authorized = await account("ven030Buyer", true, true);
  const directoryOnly = await account("ven030Directory", false, true);
  const quoteOnly = await account("ven030Quote", true, false);
  // Keep independent browser sessions within the normal sign-in limit.
  const wrongStoreBuyer = await account("ven030WrongStore", true, true);
  const flagOffBuyer = await account("ven030FlagOff", true, true);
  await supplier(supplierId, names, goods);
  await supplier("paper-mill", { ar: "مطحنة الورق", en: "Paper Mill" }, other);
  await supplier("empty-mill", { ar: "المطحنة الجديدة", en: "New Mill" }, []);
  await as(null, "INSERT INTO sourcing.minimums VALUES ('linen-roll', 12)");

  const maker = await addPerson("ven030Maker");
  const businessId = supplierId + "-source";
  await as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [maker.accountId, businessId,
    ["vendor.taxonomy.read", "vendor.taxonomy.write", "vendor.taxonomy.publish", "supplier.catalog.write", "supplier.catalog.publish", "supplier.stock.write"]]);
  const optionCall = async (call, parameters) => {
    const { rows: [{ answer }] } = await database.query({ personId: maker.accountId, businessId }, "SELECT " + call + " AS answer", parameters);
    assert.equal(answer.outcome, "ok");
    return answer;
  };
  const { term } = await optionCall("souqak.change_term($1,NULL,'create',$2::jsonb)", ["t-" + randomUUID(),
    JSON.stringify(form("attribute", ["اللون", "Colour"], { values: [value("طبيعي", "Natural"), value("عاجي", "Ivory")] }))]);
  await optionCall("souqak.save_product_options($1,0,$2::jsonb)", ["linen-roll", JSON.stringify({ options: [term.id],
    combinations: term.values.map(({ id }) => ({ valueIds: [id], sku: null, priceMinor: 2500, originalPriceMinor: 2500, onHand: 50 })),
  })]);
  const [natural, ivory] = await as(null, "SELECT id FROM souqak.product_combinations WHERE product_id='linen-roll' ORDER BY position,id");
  await as(null, "UPDATE souqak.product_combinations SET retired_at=now() WHERE id=$1", [natural.id]);

  const tables = ["sourcing.quotes", "sourcing.versions", "sourcing.lines", "sourcing.history",
    "messaging.conversations", "messaging.messages", "souqak.orders"];
  const snapshot = () => Promise.all(tables.map(table => as(null,
    `SELECT to_jsonb(row) AS value FROM ${table} AS row ORDER BY to_jsonb(row)::text`)));
  const before = await snapshot();

  const manifest = JSON.parse(await readFile(".next/server/server-reference-manifest.json", "utf8"));
  const wrapper = Object.entries(manifest.node).filter(([, action]) =>
    /[/\\]vendor-page\.tsx$/.test(action.filename) && Object.hasOwn(action.workers, "app/(dash)/[area]/home/page"));
  assert.equal(wrapper.length, 1, "one reviewed vendor-home session-check action");
  const actionId = wrapper[0][0];

  const shots = process.env.SOUQAK_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome" });
  async function visit(person, lang, viewport, run) {
    const context = await browser.newContext({ viewport, isMobile: viewport.width === 390,
      hasTouch: viewport.width === 390, serviceWorkers: "block" });
    try {
      const blocked = [];
      const faults = [];
      await context.route("**/*", async route => {
        const request = route.request();
        const url = new URL(request.url());
        const method = request.method();
        const signIn = method === "POST" && url.pathname === "/api/account/sign-in";
        const sessionCheck = method === "POST" && url.pathname === "/vendor/home" &&
          request.headers()["next-action"] === actionId;
        const read = ["GET", "HEAD"].includes(method) && !/\/(?:messages|conversations|checkout)(?:\/|$)/.test(url.pathname);
        if (url.origin === origin && (read || signIn || sessionCheck)) return route.continue();
        blocked.push(method + " " + url.origin + url.pathname);
        return route.abort();
      });
      await context.addCookies([{ url: origin, name: "souqak-lang", value: lang }]);
      const page = await context.newPage();
      page.on("pageerror", error => faults.push(error.message));
      await page.goto(origin + directory);
      await expect(page).toHaveURL(url => url.pathname === "/sign-in", { timeout: 30_000 });
      await page.locator("#email").fill(person.email);
      await page.locator("#password").fill(person.password);
      const signedIn = page.waitForResponse(response => response.url() === origin + "/api/account/sign-in"
        && response.request().method() === "POST");
      await page.locator("#password").press("Enter");
      assert.equal((await signedIn).status(), 200, "synthetic sign-in");
      await expect(page).toHaveURL(url => url.pathname === "/vendor/home", { timeout: 30_000 });

      async function getProducts() {
        return page.evaluate(async path => {
          const response = await fetch(path, { cache: "no-store" });
          return { status: response.status, body: await response.json() };
        }, productPath);
      }
      await run(page, getProducts);
      assert.deepEqual(blocked, [], "no blocked request attempted");
      assert.deepEqual(faults, [], "no browser runtime error");
    } finally {
      await context.close();
    }
  }

  const entry = page => page.getByTestId("supplier-quote-preview");
  const reviewPath = profileUrl + "&quoteReview=1";
  const byText = (lang, ar, en) => lang === "ar" ? ar : en;
  try {
    for (const lang of ["ar", "en"]) {
      const t = (ar, en) => byText(lang, ar, en);
      for (const viewport of sizes) {
        const prefix = lang + "-" + viewport.width;
        await visit(authorized, lang, viewport, async (page, getProducts) => {
          const capture = name => shots && page.screenshot({ path: shots + "/" + prefix + "-" + name + ".png" });
          await page.locator("#supplier-q").fill(names[lang]);
          await page.getByTestId("apply-filters").click({ timeout: 30_000 });
          await expect(page).toHaveURL(url => url.searchParams.get("q") === names[lang]);
          await page.getByTestId("open-" + supplierId).click({ timeout: 30_000 });
          await expect(page.getByTestId("profile")).toContainText(names[lang]);
          const matchedProfile = new URL(page.url());
          await expect(entry(page)).toBeVisible();
          await capture("profile");
          const { body, status } = await getProducts();
          assert.equal(status, 200);
          assert.equal(body.result.supplier.id, supplierId);
          const catalog = body.result.products;
          assert.deepEqual(catalog.map(({ id, minimum }) => [id, minimum]), [["canvas-roll", 1], ["linen-roll", 12]]);
          assert.deepEqual(catalog[1].options.map(({ id }) => id), [ivory.id]);

          await entry(page).click();
          await expect(page).toHaveURL(url => url.searchParams.get("quoteReview") === "1");
          const preview = page.getByRole("region", { name: t("معاينة طلب عرض السعر", "Quote request preview"), exact: true });
          const product = preview.getByRole("combobox", { name: t("المنتج", "Product"), exact: true });
          await expect(product).toHaveValue(catalog[0].id);
          await product.selectOption(catalog[1].id);
          const option = preview.getByRole("combobox", { name: t("الخيار", "Option"), exact: true });
          const quantity = preview.getByRole("textbox", { name: t("الكمية", "Quantity"), exact: true });
          const review = preview.getByRole("button", { name: t("مراجعة الطلب", "Review request") });
          await expect(option.locator("option")).toHaveCount(2);
          await review.click();
          await expect(option).toBeFocused();
          await expect(preview.getByRole("alert")).toContainText(t("اختر خيارًا", "Choose an option"));
          await option.selectOption(ivory.id);
          await quantity.fill(t("١١", "11"));
          await review.click();
          await expect(quantity).toBeFocused();
          await expect(preview.getByRole("alert")).toContainText(t("أقل من الحد الأدنى", "below the minimum"));
          await capture("minimum-error");
          for (const invalid of ["0", "1.5", "1000001"]) {
            await quantity.fill(invalid);
            await review.click();
            await expect(quantity).toBeFocused();
            await expect(preview.getByRole("alert")).toContainText(t("عددًا صحيحًا", "a whole number"));
          }
          await quantity.fill(t("٢٤", "24"));
          await capture("edit");
          await quantity.press("Enter");
          const summary = page.getByRole("region", { name: t("مراجعة طلب عرض السعر (معاينة)", "Review quote request (preview)"), exact: true });
          await expect(summary.getByRole("heading")).toBeFocused();
          for (const text of [names[lang], goods[1][lang === "ar" ? 1 : 2], t("عاجي", "Ivory"), t("٢٤", "24")])
            await expect(summary).toContainText(text);
          const layout = await summary.evaluate(element => {
            const controls = [...element.querySelectorAll("a,button,input,select")].map(node => node.getBoundingClientRect());
            return { wide: document.documentElement.scrollWidth > document.documentElement.clientWidth,
              small: controls.some(box => box.width < 44 || box.height < 44), dir: getComputedStyle(element).direction };
          });
          assert.deepEqual(layout, { wide: false, small: false, dir: lang === "ar" ? "rtl" : "ltr" });
          await capture("review");
          await summary.getByRole("button", { name: t("العودة للتعديل", "Back to edit") }).click();
          await expect(product).toHaveValue(catalog[1].id);
          await expect(option).toHaveValue(ivory.id);
          await expect(quantity).toHaveValue(t("٢٤", "24"));
          await preview.getByRole("link", { name: t("إلغاء", "Cancel") }).click();
          await expect(page).toHaveURL(url => url.pathname === matchedProfile.pathname && url.search === matchedProfile.search);
          await expect(page.getByTestId("profile")).toContainText(names[lang]);
          await entry(page).click();
          await expect(page).toHaveURL(url => url.searchParams.get("quoteReview") === "1");
          await expect(preview).toBeVisible();
          await page.goBack();
          await expect(page.getByTestId("profile")).toContainText(names[lang]);
          await page.getByTestId("back").click();
          await expect(page.locator("#supplier-q")).toHaveValue(names[lang]);
          console.log("ok - " + prefix + ": supplier, non-default product and option IDs, quantity errors, review, Edit, Cancel, browser Back and filter");
        });
      }
    }
    await visit(directoryOnly, "en", sizes[1], async (page, getProducts) => {
      await page.getByTestId("open-" + supplierId).click({ timeout: 30_000 });
      await expect(page.getByTestId("profile")).toBeVisible();
      await expect(entry(page)).toHaveCount(0);
      assert.equal((await getProducts()).status, 403);
      await page.goto(origin + reviewPath);
      await expect(page.locator('main [role="alert"]')).toHaveText("Quote request preview is unavailable.");
      await expect(page.locator("#quote-preview-product")).toHaveCount(0);
    });
    await visit(quoteOnly, "en", sizes[1], async page => {
      await page.goto(origin + reviewPath);
      await expect(page.locator('main [role="alert"]')).toHaveText("The supplier directory is unavailable for this account.");
      await expect(page.getByText(names.en)).toHaveCount(0);
    });
    await visit(wrongStoreBuyer, "en", sizes[1], async page => {
      await page.goto(origin + reviewPath.replace("store=test-one", "store=test-two"));
      await expect(page.locator('main [role="alert"]')).toHaveText("You can’t view this dashboard.");
      await expect(page.getByText(names.en)).toHaveCount(0);
      await page.goto(origin + reviewPath.replace(supplierId, "empty-mill"));
      await expect(page.getByText("There are no products available for a quote request.")).toBeVisible();
      await page.getByRole("link", { name: "Cancel" }).click();
      await expect(page.getByTestId("profile")).toContainText("New Mill");
    });
    console.log("ok - both gates, wrong store, empty supplier, and recovery");
    const flag = process.env.SOUQAK_LOCAL_VENDOR_QUOTE_REVIEW;
    delete process.env.SOUQAK_LOCAL_VENDOR_QUOTE_REVIEW;
    try {
      await visit(flagOffBuyer, "en", sizes[1], async page => {
        await page.getByTestId("open-" + supplierId).click({ timeout: 30_000 });
        await expect(page.getByTestId("profile")).toBeVisible();
        await expect(entry(page)).toHaveCount(0);
        await page.goto(origin + reviewPath);
        await expect(page.locator('main [role="alert"]')).toHaveText("Quote request preview is unavailable.");
        await expect(page.locator("#quote-preview-product")).toHaveCount(0);
      });
    } finally {
      if (flag !== undefined) process.env.SOUQAK_LOCAL_VENDOR_QUOTE_REVIEW = flag;
    }
    console.log("ok - flag off keeps the profile available and closes the preview");
  } finally {
    await browser.close();
    assert.deepEqual(await snapshot(), before, "quote, message, and order snapshots unchanged");
  }
}
