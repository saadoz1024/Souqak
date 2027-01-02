// VEN-014. A store opens one stored product from its list, to read, and Back returns to the same list.
// After a build: node tools/app-local.mjs <free port> tools/checks/vendor-product-details.mjs
// SOUQAK_STEPS=<pattern> runs a part, so that parts can run side by side on ports of their own.
import assert from "node:assert/strict";
import { openBrowser } from "./supplier-browser.mjs";

const store = "test-one", both = ["vendor.order.read", "vendor.catalog.read"];
const id = n => `${store}-product-${n}`;
const firstChoice = "ven14-clay-10";
const long = {
  ar: "كوب خزفي مصنوع يدويًا من طين محلي، بطلاء آمن للطعام ومقبض مريح. يناسب القهوة والشاي، ويتحمل غسالة الصحون والميكروويف. قد يختلف اللون قليلًا من قطعة إلى أخرى، وهذا من طبيعة العمل اليدوي. يصل كل كوب في علبة من الورق المعاد تدويره.",
  en: "A ceramic cup made by hand from local clay, with a food-safe glaze and a comfortable handle. It suits coffee and tea and can go into the dishwasher and the microwave. The colour can differ a little from piece to piece, which belongs to work done by hand. Every cup comes in a box of recycled paper.",
};
// What the store keeps about the product and this page has no use for.
const hidden = ["ven14-hidden-slug", "ven14-hidden-brand", "ven14-hidden-label", "ven14-hidden-reason", "234.56", "23456", "987654321", "originalPriceMinor",
  "descriptionAr", "historyTotal", "refusal", "cost_halalas", "Hidden clay category", "فئة مخفية للاختبار"];

export default async function check({ origin, as, addPerson, people: cast }) {
  const admin = (sql, values) => as(null, sql, values);
  await admin(`UPDATE souqak.products SET name_ar='كوب خزفي', name_en='Clay cup', description_ar=$2, description_en=$3, slug='ven14-hidden-slug', brand='ven14-hidden-brand',
    store_label='ven14-hidden-label', price_halalas=12950, original_halalas=23456, cost_halalas=987654321 WHERE id=$1`, [id(9), long.ar, long.en]);
  await admin("INSERT INTO souqak.product_details (product_id, merchant_id, sku, revision) VALUES ($1,$2,'CUP-9',1)", [id(9), store]);
  await admin("UPDATE souqak.products SET published=false, waiting=true, sent_at=now() WHERE id=$1", [id(10)]);
  await admin("UPDATE souqak.products SET refusal='ven14-hidden-reason', name_ar=$2, name_en=$3 WHERE id=$1",
    [id(12), "منتجخزفيطويل".repeat(16), "Unbroken".repeat(24)]);
  await admin("UPDATE souqak.products SET category='no-such-name' WHERE id=$1", [id(11)]);
  const top = "t-00000000-0000-4000-8000-000000000001";
  const child = "t-00000000-0000-4000-8000-000000000002";
  await admin(`INSERT INTO souqak.catalog_terms
    (id, merchant_id, kind, slug, name_ar, name_en, description_ar, description_en, parent_id, for_options, published, revision)
    VALUES ($1,$3,'category','home','المنزل','Home','','',NULL,false,true,1),
           ($2,$3,'category','hidden-clay','فئة مخفية للاختبار','Hidden clay category','','',$1,false,false,1)`, [top, child, store]);
  await admin("INSERT INTO souqak.product_details (product_id, merchant_id, category_id, revision) VALUES ($1,$2,$3,1)", [id(12), store, child]);
  await admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar, description_en,
    category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
    SELECT 'ven14-clay-' || n, $1, 'ven14-clay-' || n, true, 'طبق خزفي ' || n, 'Clay plate ' || n,
           'وصف تجريبي', 'Test description', 'home', 'brand', 100, 100, 4, 'store', 7
    FROM generate_series(1,10) n ORDER BY n`, [store]);
  await admin("INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar, description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas) " +
    "SELECT 'ven14-' || s.id, s.id, 'ven14-' || s.id, false, 'منتج متجر آخر', 'Product of another store', 'سر', 'Secret', 'home', 'brand', 100, 100, 4, 'store', 7 FROM souqak.stores s WHERE s.id = 'test-two'");
  await admin("INSERT INTO souqak.stores (id, active, kind) VALUES ('ven14-supplier', true, 'supplier')");
  await admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar, description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
    VALUES ('ven14-supplied','ven14-supplier','ven14-supplied',false,'منتج مورد','Product of a supplier','سر','Secret','home','brand',100,100,4,'store',7)`);

  const people = { reader: cast.vendor };
  for (const [name, shop, rights] of [["leaver", store, both], ["racer", store, both], ["withoutOrders", store, [both[1]]], ["withoutProducts", store, [both[0]]],
    ["supplier", "ven14-supplier", ["supplier.catalog.read"]]]) {
    people[name] = await addPerson("ven14" + name);
    await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [people[name].accountId, shop, rights]);
  }
  const withdraw = (name, right) => admin("UPDATE souqak.memberships SET permissions = array_remove(permissions, $2) WHERE user_id=$1", [people[name].accountId, right]);
  const numbers = Object.fromEntries((await admin("SELECT id, number::int FROM souqak.products")).map(row => [row.id, row.number]));
  const snapshot = async () => JSON.stringify(await admin(`SELECT (SELECT jsonb_agg(p ORDER BY p.id) FROM souqak.products p) AS products,
    (SELECT jsonb_agg(h ORDER BY h.id) FROM souqak.product_history h) AS history, (SELECT jsonb_agg(d ORDER BY d.product_id) FROM souqak.product_details d) AS details`));
  const stored = await snapshot();

  const words = {
    ar: { title: "تفاصيل المنتج", back: "العودة إلى المنتجات", view: "عرض التفاصيل", next: "التالي", none: "لم نعثر على هذا المنتج.", denied: "لا يمكنك عرض هذه اللوحة.",
      search: "ابحث باسم المنتج", pages: "صفحات المنتجات", current: "صفحة 2 من 2", previous: "السابق",
      more: "عرض المزيد", less: "عرض أقل", states: { published: "منشور", waiting: "بانتظار الموافقة", draft: "مسودة", archived: "مؤرشف" },
      actions: ["تعديل المنتج", "حذف المنتج"],
      actionNote: "يمكن عرض التفاصيل فقط. التعديل والحذف غير متاحين هنا.",
      statistics: ["إحصائيات المنتج", "الفترة غير متاحة", "الطلبات", "المشاهدات", "إجمالي المبيعات"],
      unavailable: "غير متاح هنا",
      cup: ["كوب خزفي", "SKU: CUP-9", "منشور",
        "صور المنتج غير متاحة هنا.", "معلومات المنتج", "السعر", "129.50 ر.س", "المخزون", "قطعة واحدة",
        "الفئة", "الرعاية المنزلية", "المواصفات", "غير متاح هنا", "الوصف", long.ar, "عرض المزيد"] },
    en: { title: "Product details", back: "Back to products", view: "View details", next: "Next", none: "We couldn’t find this product.", denied: "You can’t view this dashboard.",
      search: "Search by product name", pages: "Product pages", current: "Page 2 of 2", previous: "Previous",
      more: "Show more", less: "Show less", states: { published: "Published", waiting: "Waiting for approval", draft: "Draft", archived: "Archived" },
      actions: ["Edit product", "Delete product"],
      actionNote: "Editing and deleting are unavailable in this drawer.",
      statistics: ["Product statistics", "Period unavailable", "Orders", "Views", "Total sales"],
      unavailable: "Unavailable here",
      cup: ["Clay cup", "SKU: CUP-9", "Published",
        "Product images are unavailable here.", "Product information", "Price", "129.50 SAR", "Stock", "1 piece",
        "Category", "Home care", "Specifications", "Unavailable here", "Description", long.en, "Show more"] },
  };
  const { open, sound, shot, run, settle } = await openBrowser({ origin, world: { people } });
  const base = "/vendor/home?tab=products&store=" + store;
  const at = (product, more = "") => `${base}${more}&product=${product}`;
  const dialog = page => page.getByRole("dialog");
  const lines = async page => (await dialog(page).innerText()).split("\n").map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean);

  /** Neither the page as it stands nor the answer of the server holds these, in the text, the HTML or the data for React. */
  async function clean(page, more = []) {
    const raw = await (await page.context().request.get(page.url())).text();
    for (const part of [...hidden, ...more]) for (const text of [raw, await page.content()]) assert.equal(text.includes(part), false, "the page holds " + part);
    return raw;
  }
  async function opened(page, lang) {
    await dialog(page).waitFor();
    await settle(page);
    assert.equal(await page.locator("#product-title").innerText(), words[lang].title);
  }
  async function availability(page, w) {
    const box = dialog(page);
    const note = box.locator("#product-action-note");
    assert.equal(await note.count(), 1);
    assert.equal(await note.innerText(), w.actionNote);
    const icons = box.getByTestId("product-action-icons");
    assert.equal(await icons.getAttribute("aria-hidden"), "true");
    assert.equal(await icons.locator(":scope > span > svg:visible").count(), 2);
    assert.equal(await box.locator("button:disabled").count(), 2);
    for (const action of w.actions) {
      const button = box.getByRole("button", { name: action, exact: true });
      assert.equal(await button.count(), 1);
      assert.equal(await button.isDisabled(), true);
      assert.equal(await button.getAttribute("aria-describedby"), "product-action-note");
      assert.equal(await button.evaluate(element => Boolean(element.closest("footer"))), true);
    }

    const [title, period, ...metrics] = w.statistics;
    const statistics = box.getByRole("region", { name: title, exact: true });
    assert.equal(await statistics.getByText(period, { exact: true }).count(), 1);
    assert.deepEqual(await statistics.locator("dt").allInnerTexts(), metrics);
    assert.deepEqual(await statistics.locator("dd").allInnerTexts(), metrics.map(() => w.unavailable));
  }
  const tick = (page, product) => page.locator("#choose-" + numbers[product]);
  /** The list with exactly these choices, no product open, and the keyboard on the row that was opened. */
  async function listed(page, choices, row) {
    await page.waitForFunction(link => !document.querySelector("dialog") && document.activeElement?.id === link, "product-" + row);
    assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams), { tab: "products", store, ...choices });
    await settle(page);
  }

  const journey = (lang, width) => async () => {
    const seen = await open("reader", lang, width), { page, go } = seen, w = words[lang];
    const link = n => page.locator("#product-" + id(n));
    const pager = page.getByRole("navigation", { name: w.pages, exact: true });
    if (width < 1100) {
      await go(base + "&page=2");
      assert.equal(await pager.locator('[aria-current="page"]').isVisible(), false, "phone pagination uses a page count");
      for (const name of [w.previous, w.next]) {
        const target = await pager.getByRole("link", { name, exact: true }).boundingBox();
        assert.ok(target && target.width >= 44 && target.height >= 44, `${name} has a 44 px target on the middle page`);
      }
      await sound(page, width, "main");
    }
    // Choose across two pages of the same filtered results, then exercise each way back.
    const filters = { status: "published", period: "7d", search: lang === "ar" ? "خزفي" : "CLAY" };
    await go(`${base}&${new URLSearchParams(filters)}`);
    await tick(page, firstChoice).check();
    await page.getByRole("link", { name: w.next, exact: true }).click();
    await link(9).waitFor();
    await settle(page);
    await tick(page, id(9)).check();
    const choose = new URL(page.url()).searchParams.get("choose");
    assert.deepEqual(choose.split(".").slice(1).sort(), [numbers[firstChoice], numbers[id(9)]].map(String).sort());
    const chosen = { ...filters, page: "2", choose };
    const kept = async () => {
      assert.equal(await tick(page, id(9)).isChecked(), true, "the product is still chosen");
      assert.equal(await page.getByTestId("choice-count").getAttribute("data-chosen"), "2");
    };
    assert.equal(await page.getByRole("link", { name: `${w.view} ${w.cup[0]}`, exact: true }).count(), 1, "the link says what it opens");
    const search = page.getByRole("searchbox", { name: w.search, exact: true });
    const label = page.locator("#product-search-label");
    assert.equal(await label.count(), 1, "the accessible name references one label");
    assert.equal(await search.getAttribute("aria-labelledby"), "product-search-label");
    assert.equal(await label.textContent(), w.search);
    assert.equal(await search.count(), 1, "the search retains its localized accessible name");
    assert.equal(await search.inputValue(), filters.search);
    assert.equal(await label.isVisible(), width < 1100);
    await search.fill(filters.search + " 9");
    assert.equal(await search.count(), 1, "the search keeps its name after typing a term");
    await search.fill(filters.search);
    if (width >= 1100) {
      const currentPage = pager.locator('[aria-current="page"]');
      assert.equal(await currentPage.count(), 1, "one page is marked current");
      assert.equal(await currentPage.locator('[aria-hidden="true"]').innerText(), "2");
      assert.ok((await currentPage.ariaSnapshot()).includes(w.current), "the current page announces its position");
    }
    const eye = await link(9).boundingBox();
    assert.ok(eye.width >= 44 && eye.height >= 44, "the link is large enough for a finger");
    await sound(page, width, "main");
    await link(9).click();
    await opened(page, lang);
    const [name, sku, status, ...details] = w.cup;
    const [statistics, period, ...metrics] = w.statistics;
    const all = [w.title, "#" + numbers[id(9)], name, sku, status, w.actionNote, ...details,
      statistics, period, ...metrics.flatMap(label => [label, w.unavailable]), ...w.actions];
    assert.deepEqual(await lines(page), all);
    assert.equal(await page.locator("[data-product]").count(), 1, "the list stands behind it");
    await kept();
    assert.deepEqual(await dialog(page).locator("button:not(:disabled), input, form, select, textarea").allInnerTexts(), [w.more], "it is only to read");
    await availability(page, w);
    assert.match(await clean(page), /129\.50/, "the server's answer holds the product, so it is no sign-in page");
    await sound(page, width, "dialog", "#product-text, #product-text *");
    await shot(page, `product-${lang}-${width}`);

    const toggle = dialog(page).locator('button[aria-controls="product-text"]');
    const height = () => page.locator("#product-text").evaluate(text => text.clientHeight);
    const closed = await height();
    await toggle.press("Enter");
    assert.equal(await toggle.getAttribute("aria-expanded"), "true");
    assert.ok(await height() > closed);
    assert.equal(await toggle.innerText(), w.less);
    await sound(page, width, "dialog");
    await shot(page, `product-open-${lang}-${width}`);
    await toggle.press("Enter");
    assert.equal(await height(), closed);

    // Coming back to the window hides the product until the rights are checked again.
    assert.equal(await page.evaluate(() => { dispatchEvent(new Event("focus")); return document.querySelector("dialog"); }), null);
    await opened(page, lang);
    await page.reload();
    await opened(page, lang);
    assert.deepEqual(await lines(page), all, "a reload keeps the product");
    await page.keyboard.press("Escape");
    await listed(page, chosen, id(9));
    await kept();
    await page.keyboard.press("Enter");
    await opened(page, lang);
    await dialog(page).getByRole("link", { name: w.back, exact: true }).click();
    await listed(page, chosen, id(9));
    await kept();
    await page.keyboard.press("Enter");
    await opened(page, lang);
    await page.goBack();
    await listed(page, chosen, id(9));
    await kept();

    await go(at("no-such-product", "&status=draft"));
    await opened(page, lang);
    assert.deepEqual(await lines(page), [w.title, w.none]);
    await sound(page, width, "dialog");
    await shot(page, `missing-${lang}-${width}`);
    return seen;
  };

  /** Every status: what the row says is what the details say, and it is the stored one. */
  const statuses = (lang, width) => async () => {
    const seen = await open("reader", lang, width), { page, go } = seen, w = words[lang];
    for (const [n, state] of [[9, "published"], [10, "waiting"], [12, "draft"], [11, "archived"]]) {
      const search = n === 9 ? "&search=" + encodeURIComponent(w.cup[0]) : "";
      await go(at(id(n), "&status=" + state + search));
      await opened(page, lang);
      const row = page.locator(`[data-product="${id(n)}"]`);
      const [rowName, rowNumber, rowPrice] = await row.locator("bdi").allTextContents();
      const rowStatus = await row.locator("[data-status]").innerText();
      const said = await lines(page);
      const price = said[said.indexOf(lang === "ar" ? "السعر" : "Price") + 1];
      const status = (await dialog(page).locator("[data-status]").innerText()).trim();
      assert.deepEqual([said[2], said[1], price, status], [rowName, rowNumber, rowPrice, rowStatus], state);
      assert.equal(status, w.states[state]);
      assert.equal(await dialog(page).locator("[data-status]").getAttribute("data-status"), state);
      assert.equal(said.includes(lang === "ar" ? "الفئة" : "Category"), n === 9 || n === 10,
        "a hidden assignment or an unknown legacy category has no label");
      if (n === 12) assert.equal(said.includes(lang === "ar" ? "الرعاية المنزلية" : "Home care"), false);
      assert.equal(said.some(line => line.startsWith("SKU")), n === 9, "no line for an SKU that is not there");
      assert.equal(await dialog(page).locator("button:not(:disabled)").count(), n === 9 ? 1 : 0, "only a long description has an enabled button");
      await availability(page, w);
      await clean(page, ["no-such-name"]);
      await sound(page, width, "dialog", "#product-text, #product-text *");
      if (state === "draft") await shot(page, `product-long-name-${lang}-${width}`);
    }
    return seen;
  };

  /** Reflow at the CSS viewport of a 640 × 600 window viewed at 200% page zoom. */
  const zoomReflow = lang => async () => {
    const seen = await open("reader", lang, 640), { page, go } = seen;
    const width = 320;
    await page.setViewportSize({ width, height: 300 });
    await go(at(id(12), "&status=draft"));
    await opened(page, lang);

    const box = dialog(page);
    const title = box.getByRole("heading", { name: words[lang].title, exact: true });
    assert.equal(await title.evaluate(heading => heading === document.activeElement), true,
      "initial focus lands on the dialog heading");

    const body = box.getByRole("group", { name: words[lang].title, exact: true });
    const name = body.getByRole("heading", { level: 3 }).first();
    const fixtureName = lang === "ar" ? "منتجخزفيطويل".repeat(16) : "Unbroken".repeat(24);
    assert.equal(await name.innerText(), fixtureName);
    const filter = page.locator("main form").filter({ has: page.locator("#product-search") });
    assert.equal(await filter.evaluate(form => {
      const { left, right } = form.getBoundingClientRect();
      return form.scrollWidth <= form.clientWidth && [...form.querySelectorAll("label, input:not([type=hidden]), button")].every(control => {
        const box = control.getBoundingClientRect();
        return box.left >= left && box.right <= right;
      });
    }), true, "the background search fits the filter card");
    await sound(page, width, "dialog");
    assert.equal(await box.evaluate(panel => panel.scrollWidth <= panel.clientWidth + 1), true,
      "the panel has no horizontal overflow");
    const layout = await name.evaluate(heading => {
      const scroll = heading.closest('[role="group"]');
      const left = scroll.getBoundingClientRect().left + scroll.clientLeft;
      const right = left + scroll.clientWidth;
      const text = document.createRange();
      text.selectNodeContents(heading);
      const lines = [...text.getClientRects()].filter(rect => rect.width > 0);
      return {
        wraps: lines.length > 1,
        fits: scroll.scrollWidth <= scroll.clientWidth + 1 &&
          lines.every(rect => rect.left >= left - 1 && rect.right <= right + 1),
      };
    });
    assert.deepEqual(layout, { wraps: true, fits: true }, "the whole product name wraps inside the scroll area");

    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    assert.equal(await body.evaluate(region => document.activeElement === region && region.matches(":focus-visible")), true,
      "keyboard focus reaches the scroll area");
    await page.keyboard.press("PageDown");
    await page.waitForFunction(() => {
      const region = document.activeElement;
      return region?.matches('dialog[open] [role="group"]') && region.scrollTop > 0;
    });
    await shot(page, `product-reflow-200-${lang}`);
    return seen;
  };

  async function refused(page, lang) {
    await page.getByRole("alert").filter({ hasText: words[lang].denied }).waitFor();
    assert.equal(await page.locator("main :is(table, dialog, form[role=search]), #vendor-frame-notifications, #vendor-frame-menu").count(), 0);
    await clean(page, ["Clay cup", "كوب خزفي", "129.50", "CUP-9", "Product of"]);
  }
  const refusal = (name, lang, width, shop = store) => async () => {
    const seen = await open(name, lang, width), { page, go } = seen, answers = [];
    for (const product of [id(9), "ven14-test-two", "ven14-supplied", "no-such-product"]) {
      await go(at(product).replace("store=" + store, "store=" + shop));
      await refused(page, lang);
      answers.push(await page.locator("main").innerText());
    }
    assert.equal(new Set(answers).size, 1, "every ID is refused alike");
    return seen;
  };

  const retryRead = (lang, width) => async () => {
    const seen = await open("reader", lang, width), { page, go } = seen;
    const location = at(id(9), "&status=published");
    const message = lang === "ar" ? "تعذّر تحميل المنتجات." : "Couldn’t load products.";
    const retry = page.getByRole("button", { name: lang === "ar" ? "إعادة المحاولة" : "Retry", exact: true });
    await admin("ALTER FUNCTION souqak.read_vendor_product(text) RENAME TO read_vendor_product_itself");
    try {
      await admin(`CREATE FUNCTION souqak.read_vendor_product(text) RETURNS jsonb LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'ven14 synthetic product read failure'; END $$`);
      await admin("GRANT EXECUTE ON FUNCTION souqak.read_vendor_product(text) TO sq_app");
      await go(location);
      await page.getByRole("alert").filter({ hasText: message }).waitFor();
      await retry.waitFor();
      assert.equal(await dialog(page).count(), 0);
      await clean(page, ["ven14 synthetic product read failure", "Clay cup", "كوب خزفي", "CUP-9", "129.50"]);
      await shot(page, `product-read-failed-${lang}-${width}`);
    } finally {
      await admin("DROP FUNCTION IF EXISTS souqak.read_vendor_product(text)");
      await admin("ALTER FUNCTION souqak.read_vendor_product_itself(text) RENAME TO read_vendor_product");
    }
    await retry.press("Enter");
    await opened(page, lang);
    assert.equal(page.url(), origin + location);
    assert.ok((await lines(page)).includes("SKU: CUP-9"));
    await shot(page, `product-read-retried-${lang}-${width}`);
    return seen;
  };

  await run({
    "layout B phone menu": async () => {
      const seen = await open("reader", "en", 390), { page, go } = seen;
      await go(base);
      const toggle = page.getByRole("button", { name: "Store menu" });
      const products = page.locator("#vendor-frame-products");
      assert.equal(await toggle.getAttribute("aria-expanded"), "false");
      assert.equal(await products.isVisible(), false);
      await toggle.press("Enter");
      await products.waitFor();
      assert.equal(await products.getAttribute("aria-current"), "page");
      assert.equal(await products.getAttribute("href"), base);
      await products.press("Escape");
      assert.equal(await toggle.getAttribute("aria-expanded"), "false");
      assert.equal(await toggle.evaluate(button => button === document.activeElement), true);
      return seen;
    },
    "journey ar 1366": journey("ar", 1366),
    "journey en 1366": journey("en", 1366),
    "journey ar 390": journey("ar", 390),
    "journey en 390": journey("en", 390),
    "statuses ar 390": statuses("ar", 390),
    "statuses en 1366": statuses("en", 1366),
    "direct drawer returns to filtered page 2": async () => {
      const seen = await open("reader", "en", 1366), { page, go } = seen;
      const filters = { search: "CLAY", status: "published", period: "7d", page: "2" };
      await go(at(id(9), "&" + new URLSearchParams(filters)));
      await opened(page, "en");
      await dialog(page).getByRole("link", { name: words.en.back, exact: true }).press("Enter");
      await listed(page, filters, id(9));
      assert.equal(new URL(page.url()).hash, "#product-" + id(9));
      assert.equal(await page.locator("#product-search").inputValue(), filters.search);
      assert.deepEqual(await page.locator("[data-product]").evaluateAll(rows => rows.map(row => row.dataset.product)), [id(9)]);
      return seen;
    },
    "allowed session recheck restores drawer close focus": async () => {
      const seen = await open("reader", "ar", 390), { page, go } = seen;
      await go(at(id(9)));
      await opened(page, "ar");
      const close = dialog(page).getByRole("link", { name: words.ar.back, exact: true });
      await close.focus();
      assert.equal(await close.evaluate(link => link === document.activeElement), true);
      assert.equal(await page.evaluate(() => { dispatchEvent(new Event("focus")); return document.querySelector("dialog"); }), null);
      await opened(page, "ar");
      assert.equal(await close.evaluate(link => link === document.activeElement), true, "the close link regains focus after access is confirmed");
      return seen;
    },
    "allowed session recheck keeps deliberate drawer focus": async () => {
      const seen = await open("reader", "en", 1366), { page, go } = seen;
      await go(at(id(9)));
      await opened(page, "en");
      await dialog(page).getByRole("link", { name: words.en.back, exact: true }).focus();
      await page.evaluate(() => {
        document.addEventListener("focusin", ({ target }) => {
          if (target instanceof HTMLElement && target.id === "product-title")
            target.closest("dialog")?.querySelector('[role="group"]')?.focus();
        });
        dispatchEvent(new Event("focus"));
      });
      await opened(page, "en");
      const body = dialog(page).getByRole("group", { name: words.en.title });
      assert.equal(await body.evaluate(group => group === document.activeElement), true, "the guard keeps focus already moved within the drawer");
      return seen;
    },
    "the frame's size": async () => {
      const seen = await open("reader", "ar", 1440);
      await seen.page.setViewportSize({ width: 1440, height: 1204 });
      await seen.go(at(id(9), "&page=2"));
      await opened(seen.page, "ar");
      await availability(seen.page, words.ar);
      const box = dialog(seen.page);
      const [statistics, footer] = await Promise.all([
        box.getByRole("region", { name: words.ar.statistics[0], exact: true }).boundingBox(),
        box.locator("footer").boundingBox(),
      ]);
      assert.ok(statistics && footer && statistics.y + statistics.height <= footer.y,
        "the statistics fit above the drawer actions in the desktop comparison");
      await shot(seen.page, "product-ar-1440");
      return seen;
    },
    "desktop list footer and row focus": async () => {
      const seen = await open("reader", "ar", 1440), { page, go } = seen;
      await page.setViewportSize({ width: 1440, height: 1204 });
      await go(base + "&page=2");
      const region = page.getByRole("region", { name: "صفوف المنتجات" });
      const pager = page.getByRole("navigation", { name: "صفحات المنتجات" });
      const range = page.getByTestId("product-total");
      await region.waitFor();
      const [table, footer, count] = await Promise.all([region.boundingBox(), pager.boundingBox(), range.boundingBox()]);
      assert.ok(footer.y >= table.y + table.height - 1 && count.y >= table.y + table.height - 1,
        "the pager and range sit below the table viewport");
      assert.ok(count.y < footer.y + footer.height && footer.y < count.y + count.height, "the pager and range share the footer");
      assert.match(await pager.locator('[aria-current="page"]').textContent(), /^2صفحة 2 من [1-9][0-9]*$/);
      const firstPage = pager.getByRole("link", { name: "صفحة 1", exact: true });
      assert.equal(await firstPage.getAttribute("href"), base);
      const pageBox = await firstPage.boundingBox();
      assert.ok(pageBox.width >= 44 && pageBox.height >= 44, "numbered page links keep a 44 px target");
      const longName = region.locator("#name-" + id(12));
      assert.equal(await longName.evaluate(name => getComputedStyle(name).webkitLineClamp), "2");
      assert.equal(await longName.textContent(), "منتجخزفيطويل".repeat(16));
      await region.focus();
      await page.keyboard.press("PageDown");
      await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "region" && document.activeElement.scrollTop > 0);
      const last = region.locator("a[id^=product-]").last();
      const lastId = await last.getAttribute("id");
      await last.press("Enter");
      await opened(page, "ar");
      await page.keyboard.press("Escape");
      await listed(page, { page: "2" }, lastId.slice("product-".length));
      assert.equal(await region.evaluate(element => element.scrollTop > 0), true, "returning focus reveals the last row in the scroll region");
      return seen;
    },
    "200% reflow ar": zoomReflow("ar"),
    "200% reflow en": zoomReflow("en"),
    "not found": async () => {
      const seen = await open("reader", "en", 1366), { page, go } = seen, answers = [];
      for (const product of ["ven14-test-two", "ven14-supplied", "no-such-product", "", "%3Cb%3E", "a%00b", id(9).toUpperCase(), "x".repeat(200), `${id(9)}&product=${id(9)}`]) {
        await go(at(product));
        await opened(page, "en");
        assert.deepEqual(await lines(page), [words.en.title, words.en.none], product);
        answers.push(await dialog(page).evaluate(box => box.outerHTML));
        await clean(page, ["Product of", "منتج متجر آخر", "منتج مورد"]);
      }
      assert.equal(new Set(answers).size, 1, "every reason looks the same");
      return seen;
    },
    "without the order right": refusal("withoutOrders", "ar", 390),
    "without the product right": refusal("withoutProducts", "en", 1366),
    "supplier rights only, in the supplier's store": refusal("supplier", "en", 1366, "ven14-supplier"),
    "supplier rights only, in a vendor's store": refusal("supplier", "ar", 390),
    "another store": refusal("reader", "en", 1366, "test-two"),
    "signed out": async () => {
      const seen = await open(null, "en", 1366), path = at(id(9), "&status=published");
      const answer = await seen.page.goto(origin + path);
      await seen.page.waitForURL(url => url.pathname === "/sign-in" && url.searchParams.get("next") === path);
      assert.equal((await answer.text()).includes("Clay cup"), false);
      return seen;
    },
    "a right withdrawn while the product is open": async () => {
      const seen = await open("leaver", "en", 1366), { page, go } = seen;
      await go(at(id(9)));
      await opened(page, "en");
      await withdraw("leaver", "vendor.catalog.read");
      await page.evaluate(() => dispatchEvent(new Event("focus")));
      await refused(page, "en");
      return seen;
    },
  }, {
    "a failed product read offers a safe retry in Arabic": retryRead("ar", 390),
    "a failed product read offers a safe retry in English": retryRead("en", 1366),
    // Alone: for a moment another function stands in front of the read. The page has checked both rights by then, and one goes.
    "a right withdrawn during the load": async () => {
      const seen = await open("racer", "en", 1366), { page } = seen;
      await admin("CREATE TABLE souqak.ven14_test_read_outcomes (answer jsonb)");
      await admin("ALTER FUNCTION souqak.read_vendor_product(text) RENAME TO read_vendor_product_itself");
      try {
        await admin(`CREATE FUNCTION souqak.read_vendor_product(target_id text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
          DECLARE answer jsonb;
          BEGIN
            UPDATE souqak.memberships SET permissions = array_remove(permissions, 'vendor.order.read') WHERE user_id = '${people.racer.accountId}';
            answer := souqak.read_vendor_product_itself(target_id);
            INSERT INTO souqak.ven14_test_read_outcomes VALUES (answer);
            RETURN answer;
          END $$`);
        await admin("GRANT EXECUTE ON FUNCTION souqak.read_vendor_product(text) TO sq_app");
        const html = await (await page.goto(origin + at(id(9)))).text();
        const [{ permissions }] = await admin("SELECT permissions FROM souqak.memberships WHERE user_id=$1", [people.racer.accountId]);
        assert.deepEqual(permissions, ["vendor.catalog.read"], "the right went between the check of the page and the read");
        assert.deepEqual(await admin("SELECT answer FROM souqak.ven14_test_read_outcomes"), [{ answer: { outcome: "denied" } }]);
        for (const part of ["Clay cup", "129.50", "CUP-9"]) assert.equal(html.includes(part), false, part);
        await refused(page, "en");
      } finally {
        await admin("DROP FUNCTION IF EXISTS souqak.read_vendor_product(text)");
        await admin("ALTER FUNCTION souqak.read_vendor_product_itself(text) RENAME TO read_vendor_product");
        await admin("DROP TABLE souqak.ven14_test_read_outcomes");
      }
      return seen;
    },
  });
  assert.equal(await snapshot(), stored, "reading changed a product");
  console.log("Stored products, details and history are the same before and after.");
}
