// Run through tools/app-local.mjs with SOUQAK_LOCAL_VENDOR_PRODUCT_REVIEW=1.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const path = "/vendor/home?tab=products&store=test-one";
const entry = "#vendor-product-review-entry";
const entryName = { ar: "معاينة منتج جديد", en: "Review a new product" };
const field = name => `#product-review-${name}`;
const copy = {
  en: { next: "Next", back: "Back", exit: "Exit review", basics: "Basic information", images: "Images",
    pricing: "Price", shipping: "Shipping information", preview: "Product preview",
    product: "Sample desk organizer", description: "A desktop tray for pens and small supplies.", brand: "Sample brand",
    empty: "No images selected.", select: "Select image", promote: "Make main image",
    a: "Sample image A", b: "Sample image B", main: "Main image", ended: "Your access to this review ended.",
    captions: { a: "Image A", b: "Image B" },
    home: "Home", units: { price: "SAR", width: "cm", weight: "kg" },
    required: "(required)",
    checking: "Checking session…", failed: "Couldn’t verify the session.", retry: "Retry" },
  ar: { next: "التالي", back: "رجوع", exit: "الخروج من المعاينة", basics: "المعلومات الأساسية", images: "الصور",
    pricing: "السعر", shipping: "معلومات الشحن", preview: "معاينة المنتج",
    product: "منظم مكتب تجريبي", description: "صينية مكتبية للأقلام والأدوات الصغيرة.", brand: "علامة تجريبية",
    empty: "لم يتم اختيار صور.", select: "اختيار الصورة", promote: "تعيين كصورة رئيسية",
    a: "الصورة التجريبية أ", b: "الصورة التجريبية ب", main: "الصورة الرئيسية", ended: "انتهت صلاحية وصولك إلى هذه المعاينة.",
    captions: { a: "صورة أ", b: "صورة ب" },
    home: "المنزل", units: { price: "ر.س.", width: "سم", weight: "كجم" },
    required: "(مطلوب)",
    checking: "جارٍ التحقق من الجلسة…", failed: "تعذّر التحقّق من الجلسة.", retry: "إعادة المحاولة" },
};

export default async function check({ origin, people, as, addPerson }) {
  const catalogOnly = await addPerson("productReviewCatalogOnly");
  const ordersOnly = await addPerson("productReviewOrdersOnly");
  for (const [person, right] of [[catalogOnly, "vendor.catalog.read"], [ordersOnly, "vendor.order.read"]])
    await as(null, "INSERT INTO souqak.memberships VALUES ($1,'test-one',true,$2)", [person.accountId, [right]]);
  const switcher = await addPerson("productReviewSwitcher");
  await as(null, "INSERT INTO souqak.memberships VALUES ($1,'test-one',true,$2),($1,'test-two',true,$2)",
    [switcher.accountId, ["vendor.catalog.read", "vendor.order.read"]]);
  const timerVendor = await addPerson("productReviewTimer");
  await as(null, "INSERT INTO souqak.memberships VALUES ($1,'test-one',true,$2)",
    [timerVendor.accountId, ["vendor.catalog.read", "vendor.order.read"]]);

  const vendor = people.vendor;
  const target = origin + path + "&review=basics";
  const shots = process.env.SOUQAK_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const snapshots = async () => [
    await as(null, "SELECT * FROM souqak.products ORDER BY id"),
    await as(null, "SELECT * FROM inventory.stock ORDER BY product_id"),
    await as(null, "SELECT * FROM souqak.files ORDER BY id"),
  ];
  const baseline = await snapshots();
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const guest = await browser.newContext();
    try {
      const response = await guest.request.get(target, { maxRedirects: 0 });
      assert.match(response.headers().location ?? "", /^\/sign-in\?/);
    } finally {
      await guest.close();
    }
    for (const person of [catalogOnly, ordersOnly, people.shopper, people.closedStore])
      await visit(person, "en", { width: 1366, height: 900 }, async page => {
        await page.goto(person === people.closedStore ? target.replace("test-one", "test-closed") : target);
        await expect(page.locator("main").getByRole("alert")).toContainText("You can’t view this dashboard.");
        await expect(page.locator(field("name"))).toHaveCount(0);
      });

    for (const lang of ["en", "ar"]) {
      for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 900 }]) {
        const t = copy[lang];
        const name = `${lang}-${viewport.width}`;
        await visit(vendor, lang, viewport, async page => {
          if (viewport.width === 1366) await page.addInitScript(commitStockDuringShippingForward);
          if (name === "en-390") {
            await page.clock.install();
            await page.addInitScript(observeReviewPopstate);
            await expectRefused(page, target, { Forwarded: "for=127.0.0.1" });
            await expectRefused(page, target, { "X-Forwarded-For": "127.0.0.1" });
            await page.goto(target.replace("test-one", "test-two"));
            await expect(page.locator("main").getByRole("alert")).toContainText("You can’t view this dashboard.");
            await page.goto(target.replace("basics", "images"));
            await expect(page).toHaveURL(target);
            await expect(page.locator(field("name"))).toHaveValue("");
          }
          const flag = process.env.SOUQAK_LOCAL_VENDOR_PRODUCT_REVIEW;
          try {
            delete process.env.SOUQAK_LOCAL_VENDOR_PRODUCT_REVIEW;
            if (name === "en-390") await expectRefused(page, target);
            await page.goto(origin + path);
            await expect(page.locator("#product-search")).toBeVisible();
            await expect(page.locator(entry)).toHaveCount(0);
            await capture(page, name, "products-default-off");
          } finally {
            process.env.SOUQAK_LOCAL_VENDOR_PRODUCT_REVIEW = flag;
          }
          const initialAccess = page.waitForRequest(request =>
            request.url() === origin + path && request.method() === "POST" && !!request.headers()["next-action"]);
          await page.goto(origin + path);
          const reviewEntry = page.getByRole("link", { name: entryName[lang], exact: true });
          await expect(reviewEntry).toBeVisible();
          await expect(reviewEntry.locator("svg[aria-hidden=true]")).toBeVisible();
          assert.ok(await reviewEntry.evaluate((link, isPhone) => {
            const header = link.closest("header");
            const title = header?.querySelector("h1");
            const caption = header?.querySelector("p");
            if (!title || !caption) return false;
            const box = link.getBoundingClientRect();
            const heading = title.getBoundingClientRect();
            const subtitle = caption.getBoundingClientRect();
            if (box.height < 44 || document.documentElement.scrollWidth > innerWidth) return false;
            if (isPhone) return box.top >= subtitle.bottom && Math.abs(box.width - header.clientWidth) < 1;
            const opposite = getComputedStyle(header).direction === "rtl" ? box.right <= heading.left : box.left >= heading.right;
            return opposite && box.top < heading.bottom && box.bottom > heading.top;
          }, viewport.width === 390), "Products review entry aligns with the heading and fits the viewport");
          await capture(page, name, "products-entry");
          const accessAction = (await initialAccess).headers()["next-action"];
          const storage = await browserStorage(page);
          const unexpected = [];
          let accessRequests = 0;
          const reviewRequest = request => {
            const url = new URL(request.url());
            const allowed = request.method() === "POST" && url.pathname === "/vendor/home" &&
              url.searchParams.get("tab") === "products" && url.searchParams.get("store") === "test-one" &&
              request.headers()["next-action"] === accessAction;
            if (allowed) accessRequests++;
            if (!allowed && !["http:", "data:"].includes(url.protocol)) unexpected.push("protocol");
            if (url.protocol === "http:" && url.origin !== origin) unexpected.push("origin");
            if (!allowed && !["GET", "HEAD"].includes(request.method())) unexpected.push(`${request.method()} ${url.pathname}`);
            if (/^\/api\/(vendor\/(inventory|products|product-options)|files)\b/.test(url.pathname)) unexpected.push(url.pathname);
            if (url.pathname === "/api/catalog" && new URL(page.url()).searchParams.has("review")) unexpected.push(url.pathname);
          };
          page.on("request", reviewRequest);
          await page.locator(entry).click();
          const head = page.locator("#product-review-step");
          const next = page.getByRole("button", { name: t.next, exact: true });
          const back = page.getByRole("button", { name: t.back, exact: true });
          const preview = page.getByRole("complementary", { name: t.preview });
          const previewImages = preview.getByRole("img");
          const tiles = page.locator('main li[id^="product-review-image-"]');
          const expectImageOrder = async order => {
            await expect(previewImages).toHaveCount(order.length);
            for (const [index, sample] of order.entries())
              await expect(previewImages.nth(index)).toHaveAttribute("alt", t[sample]);
          };
          const expectPromotedImages = () => expectImageOrder(["b", "a"]);
          const basics = { name: t.product, description: t.description, category: "home", brand: t.brand };
          const expectValues = async values => {
            for (const [key, value] of Object.entries(values))
              await expect(page.locator(field(key))).toHaveValue(value);
          };
          const progress = page.locator("ol:has(li[aria-current=step])");
          const skip = page.locator("a.dash-skip[href='#vendor-frame-content']");
          const pageDirection = lang === "ar" ? "rtl" : "ltr";
          await expect(head).toHaveText(t.basics);
          await expect(skip).not.toBeInViewport();
          await skip.focus();
          await page.keyboard.press("Shift+Tab");
          await page.keyboard.press("Tab");
          await expect(skip).toBeFocused();
          await expect(skip).toBeInViewport();
          if (shots) await page.screenshot({ path: `${shots}/${name}-skip-focused.png` });
          await page.keyboard.press("Enter");
          await expect(page.locator("#vendor-frame-content")).toBeFocused();
          await expect(skip).not.toBeInViewport();
          await expect(page).toHaveURL(target);
          await checkRequired(page, ["name", "category"], t.required);
          await checkAccessibility(page, name, "Basics");
          await expect(preview).toContainText(t.empty);
          await expect(preview.getByRole("img")).toHaveCount(0);
          await expect(preview.locator("dl > div")).toHaveCount(5);
          const emptySlot = await preview.getByText(t.empty).boundingBox();
          assert.ok(emptySlot && Math.abs(emptySlot.width / emptySlot.height - 5 / 3) < 0.02, "empty image slot keeps the product image ratio");
          await expect(progress.locator(":scope > li")).toHaveCount(4);
          await expect(progress.locator("a, button")).toHaveCount(0);
          await expect(progress.locator("li[aria-current=step]")).toContainText(t.basics);
          await expect(page.locator("form[action='/search']")).toHaveCount(0);
          const unavailableSearch = page.getByText(lang === "ar" ? "البحث غير متاح في المعاينة" : "Search is unavailable in preview");
          if (viewport.width > 760) await expect(unavailableSearch).toBeVisible();
          for (const name of ["name", "description", "brand"]) {
            const input = page.locator(field(name));
            await expect(input).toHaveCSS("direction", pageDirection);
            await input.fill("Synthetic text");
            await expect(input).toHaveCSS("direction", "ltr");
            await input.fill("نص تجريبي");
            await expect(input).toHaveCSS("direction", "rtl");
            await input.clear();
            await expect(input).toHaveCSS("direction", pageDirection);
          }
          if (name === "ar-1366") await captureSourceFrame(page, "v057", 1176);
          await next.press("Enter");
          await expect(page.locator(field("name"))).toBeFocused();
          await expect(page.locator(field("name"))).toHaveAttribute("aria-invalid", "true");
          await expect(page.locator(field("name"))).toHaveAttribute("aria-describedby", field("name").slice(1) + "-error");
          await captureValidationViewport(page, name, "basics-error", skip);
          await capture(page, name, "basics-error");
          await page.locator(field("name")).fill(t.product);
          await page.locator(field("description")).fill(t.description);
          await page.locator(field("brand")).fill(t.brand);
          await next.press("Enter");
          await expect(page.locator(field("category"))).toBeFocused();
          await page.locator(field("category")).selectOption("home");
          if (viewport.width === 390) {
            const main = page.locator("main");
            const checkMasked = async () => {
              await expect(main.getByRole("status").filter({ hasText: t.checking })).toBeVisible();
              await expect(page.locator(field("name"))).toHaveCount(0);
              await expect(next).toHaveCount(0);
              await expect(page).toHaveURL(target);
            };
            await holdAccessRequest(page, () => next.press("Enter"), async route => {
              await checkMasked();
              await capture(page, name, "access-pending");
              await route.fulfill({ status: 503, contentType: "text/plain", body: "Temporary synthetic failure" });
            });
            await expect(main.getByRole("alert")).toHaveText(t.failed);
            await expect(page.locator(field("name"))).toHaveCount(0);
            await expect(next).toHaveCount(0);
            await expect(page).toHaveURL(target);
            await capture(page, name, "access-failed");
            const retry = main.getByRole("button", { name: t.retry, exact: true });
            await holdAccessRequest(page, () => retry.press("Enter"), async route => {
              await checkMasked();
              await capture(page, name, "access-retry-pending");
              await route.continue();
            });
            await expect(page.locator(field("name"))).toHaveValue(t.product);
            await expect(page.locator(field("description"))).toHaveValue(t.description);
            await expect(page.locator(field("brand"))).toHaveValue(t.brand);
            await expect(page.locator(field("category"))).toHaveValue("home");
            await expect(head).toBeFocused();
            await expect(page).toHaveURL(target);
            await capture(page, name, "access-recovered");
            console.log(`ok - ${name}: temporary action failure masked inputs and retry revalidated before restoring entries`);
          }
          await next.press("Enter");
          await expect(head).toHaveText(t.images);
          const mainImageStatus = page.locator("main").getByRole("status");
          await expect(mainImageStatus).toBeEmpty();
          await expect(page.locator("main input[type=file]")).toHaveCount(0);
          await expect(previewImages).toHaveCount(0);
          await expect(head).toBeFocused();
          await back.press("Enter");
          await expectValues(basics);
          await next.press("Enter");
          await expect(head).toHaveText(t.images);
          await page.getByRole("button", { name: `${t.select} · ${t.b}`, exact: true }).press("Enter");
          await expectImageOrder(["b"]);
          await expect(page.locator("#product-review-image-b")).toBeFocused();
          await expect(tiles.first()).toHaveAttribute("id", "product-review-image-b");
          await expect(tiles.first().getByText(t.main, { exact: true })).toBeVisible();
          await page.getByRole("button", { name: `${t.select} · ${t.a}`, exact: true }).press("Enter");
          await expectPromotedImages();
          assert.notEqual(await previewImages.first().getAttribute("src"), await previewImages.last().getAttribute("src"));
          for (const [sample, key] of [["a", "Space"], ["b", "Enter"]]) {
            await page.getByRole("button", { name: `${t.promote} · ${t[sample]}` }).press(key);
            const tile = page.locator(`#product-review-image-${sample}`);
            await expect(tile).toBeFocused();
            await expect(tile.getByText(t.main, { exact: true })).toBeVisible();
            await expect(mainImageStatus).toHaveText(`${t.main}: ${t[sample]}`);
            await expect.poll(() => tile.evaluate(node => getComputedStyle(node).outlineStyle)).toBe("solid");
            await expectImageOrder(sample === "a" ? ["a", "b"] : ["b", "a"]);
            const captionA = await page.locator("#product-review-image-a").getByText(t.captions.a, { exact: true }).boundingBox();
            const captionB = await page.locator("#product-review-image-b").getByText(t.captions.b, { exact: true }).boundingBox();
            assert.ok(captionA && captionB && captionA.y === captionB.y && captionA.height === captionB.height,
              "both sample captions stay aligned after promotion");
            if (viewport.width === 390 && sample === "a") await capture(page, name, "images-main-a");
          }
          await expect(page.getByRole("button", { name: t.main, exact: true })).toHaveCount(0);
          await expectPromotedImages();
          await expect(preview.getByRole("heading", { name: t.product })).toBeVisible();
          await expect(preview.getByText(t.brand, { exact: true })).toBeVisible();
          const populatedSlot = await preview.getByRole("img").first().boundingBox();
          assert.ok(populatedSlot && Math.abs(populatedSlot.height - emptySlot.height) <= 1, "selection keeps the image slot height");
          const promoteA = page.getByRole("button", { name: `${t.promote} · ${t.a}` });
          await page.keyboard.press("Tab");
          await expect(promoteA).toBeFocused();
          await page.keyboard.press("Tab");
          await expect(page.getByRole("link", { name: t.exit, exact: true })).toBeFocused();
          await page.keyboard.press("Shift+Tab");
          await expect(promoteA).toBeFocused();
          await checkAccessibility(page, name, "Images");
          await expect.poll(() => previewImages.evaluateAll(images => images.every(image =>
            image.complete && image.naturalWidth > 0))).toBe(true);
          for (const [index, sample] of ["b", "a"].entries()) {
            const inlineSource = await previewImages.nth(index).getAttribute("src");
            assert.match(inlineSource ?? "", /^data:image\//);
            await expect(tiles.nth(index)).toHaveAttribute("id", `product-review-image-${sample}`);
            await expect(tiles.nth(index).locator("img")).toHaveAttribute("src", inlineSource);
          }
          await capture(page, name, "images-main");
          if (name === "ar-390") {
            await page.setViewportSize({ width: 360, height: 844 });
            await expect(page.locator("#product-review-image-b")).toBeInViewport();
            await expect(page.locator("#product-review-image-a")).toBeInViewport();
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no image-strip overflow at 360 px RTL");
            await page.setViewportSize(viewport);
          }
          if (name === "ar-1366") await captureSourceFrame(page, "v058", 1106);
          await next.press("Enter");
          await expect(head).toHaveText(t.pricing);
          const price = page.locator(field("price"));
          const stock = page.locator(field("stock"));
          await checkRequired(page, ["price", "stock"], t.required);
          await checkAccessibility(page, name, "Pricing");
          if (name === "ar-1366") {
            await price.fill("١٢٠٫٠٠");
            await stock.fill("٢٥");
            await captureSourceFrame(page, "v061", 1495);
          }
          await stock.fill("-2");
          for (const rejected of ["0", "45.555"]) {
            await price.fill(rejected);
            await next.press("Enter");
            await expect(price).toBeFocused();
            await expect(price).toHaveValue(rejected);
            await expect(stock).toHaveValue("-2");
          }
          await captureValidationViewport(page, name, "price-error", skip);
          const rawPrice = lang === "ar" ? "٠٠٤٥٫٥٠" : "0045.50";
          const rawStock = lang === "ar" ? "٠٠" : "00";
          await price.fill(rawPrice);
          await next.press("Enter");
          await expect(stock).toBeFocused();
          await expect(stock).toHaveAttribute("aria-invalid", "true");
          await expect(stock).toHaveAttribute("aria-describedby", field("stock").slice(1) + "-error");
          await expectValues({ price: rawPrice, stock: "-2" });
          await captureValidationViewport(page, name, "stock-error", skip);
          await capture(page, name, "stock-error");
          await stock.fill("1.5");
          await next.press("Enter");
          await expect(stock).toBeFocused();
          await expectValues({ price: rawPrice, stock: "1.5" });
          await stock.fill(rawStock);
          await next.press("Enter");
          await expect(head).toHaveText(t.shipping);
          await expect(head).toBeFocused();
          await checkRequired(page, [], t.required);
          await checkAccessibility(page, name, "Shipping");
          await expect(progress.locator("li[aria-current=step] > span")).toHaveText(
            await page.evaluate(locale => new Intl.NumberFormat(locale).format(4), lang)
          );
          if (name === "ar-1366") await captureSourceFrame(page, "v059", 1826);
          await page.locator(field("weight")).fill("2.5");
          await page.locator(field("width")).fill("12");
          if (name === "en-390") {
            const main = page.locator("main");
            const pricing = target.replace("basics", "pricing");
            const checkPending = async () => {
              await expect(main.getByRole("status").filter({ hasText: t.checking })).toBeVisible();
              await expect(head).toHaveCount(0);
              await expect(page).toHaveURL(pricing);
            };
            await holdAccessRequest(page, () => page.evaluate(() => history.back()), async route => {
              await checkPending();
              await route.fulfill({ status: 503, contentType: "text/plain", body: "Temporary synthetic failure" });
            });
            await expect(main.getByRole("alert")).toHaveText(t.failed);
            await expect(head).toHaveCount(0);
            await expect(page).toHaveURL(pricing);
            await capture(page, name, "history-failed");
            const retry = main.getByRole("button", { name: t.retry, exact: true });
            await holdAccessRequest(page, () => retry.press("Enter"), async route => {
              await checkPending();
              await capture(page, name, "history-retry-pending");
              await route.continue();
            });
            await expect(page).toHaveURL(pricing);
            await expect(head).toHaveText(t.pricing);
            await expect(next).toBeFocused();
            await expect(price).toHaveValue(rawPrice);
            await expect(stock).toHaveValue(rawStock);
            await capture(page, name, "history-recovered");
            await page.evaluate(() => history.back());
            await expect(page).toHaveURL(target.replace("basics", "images"));
            await expect(head).toHaveText(t.images);
            await page.evaluate(() => history.forward());
            await expect(page).toHaveURL(pricing);
            await expect(head).toHaveText(t.pricing);
            await page.evaluate(() => history.forward());
            await expect(page).toHaveURL(target.replace("basics", "shipping"));
            await expect(head).toHaveText(t.shipping);
            await expect(page.locator(field("weight"))).toHaveValue("2.5");
            await expect(page.locator(field("width"))).toHaveValue("12");
            console.log("ok - failed browser Back retried Pricing with retained values and preserved history");

            await holdAccessRequest(page, () => page.evaluate(() => history.back()), async route => {
              await checkPending();
              await route.fulfill({ status: 503, contentType: "text/plain", body: "Temporary synthetic failure" });
            });
            await expect(main.getByRole("alert")).toHaveText(t.failed);
            await holdAccessRequest(page, () => retry.press("Enter"), async route => {
              await checkPending();
              await skip.focus();
              await route.continue();
            });
            await expect(page).toHaveURL(pricing);
            await expect(head).toHaveText(t.pricing);
            await expect(skip).toBeFocused();
            await expect(price).toHaveValue(rawPrice);
            await page.evaluate(() => history.forward());
            await expect(head).toHaveText(t.shipping);
            console.log("ok - history Retry restored Pricing without moving focus from the skip link");

            await holdAccessRequest(page, () => page.evaluate(() => history.back()), async route => {
              await checkPending();
              await route.fulfill({ status: 503, contentType: "text/plain", body: "Temporary synthetic failure" });
            });
            await expect(main.getByRole("alert")).toHaveText(t.failed);
            await holdAccessRequest(page, () => page.clock.fastForward(60_000), async route => {
              await expect(head).toHaveCount(0);
              await skip.focus();
              await route.continue();
            });
            await expect(page).toHaveURL(pricing);
            await expect(price).toHaveValue(rawPrice);
            await expect(skip).toBeFocused();
            await page.evaluate(() => history.forward());
            await expect(head).toHaveText(t.shipping);
            console.log("ok - history poll restored Pricing without moving focus from the skip link");

            const shippingAddress = target.replace("basics", "shipping");
            const requestsBeforeBack = accessRequests;
            await holdAccessRequest(page, () => page.evaluate(() => history.back()), async route => {
              await checkPending();
              await page.evaluate(() => history.forward());
              await expect(page).toHaveURL(shippingAddress);
              await page.clock.fastForward(60_000);
              await expect(main.getByRole("status").filter({ hasText: t.checking })).toBeVisible();
              await expect(head).toHaveCount(0);
              assert.equal(accessRequests, requestsBeforeBack + 1, "Forward waits for the held Back check to settle");
              const fail = route => route.fulfill({ status: 503, contentType: "text/plain", body: "Temporary synthetic failure" });
              await holdAccessRequest(page, () => fail(route), async fresh => {
                assert.equal(accessRequests, requestsBeforeBack + 2, "Forward dispatched a fresh check");
                await expect(main.getByRole("status").filter({ hasText: t.checking })).toBeVisible();
                await expect(main.getByRole("alert")).toHaveCount(0);
                await expect(head).toHaveCount(0);
                await expect(preview).toHaveCount(0);
                await fail(fresh);
              });
            });
            await expect(main.getByRole("alert")).toHaveText(t.failed);
            await expect(head).toHaveCount(0);
            await holdAccessRequest(page, () => page.clock.fastForward(60_000), async route => {
              await expect(page).toHaveURL(shippingAddress);
              await expect(head).toHaveCount(0);
              await route.continue();
            });
            await expect(page).toHaveURL(shippingAddress);
            await expect(head).toHaveText(t.shipping);
            await expect(head).toBeFocused();
            await expect(page.locator(field("width"))).toHaveValue("12");
            console.log("ok - Forward required a fresh check after the held Back; a later poll recovered its failure");
          }
          await back.press("Enter");
          await expect(next).toBeFocused();
          await expect(price).toHaveValue(rawPrice);
          await expect(stock).toHaveValue(rawStock);
          await expect(preview.getByRole("img").first()).toHaveAttribute("alt", t.b);
          await page.goForward();
          await expect(head).toHaveText(t.shipping);
          await expect(page.locator(field("weight"))).toHaveValue("2.5");
          await expect(page.locator(field("width"))).toHaveValue("12");
          await expect(page.locator("main input[type=file]")).toHaveCount(0);
          await expect(page.locator("main").getByRole("button", { name: /upload|save|publish|رفع|حفظ|نشر/i })).toHaveCount(0);
          await expect(page.getByRole("link", { name: t.exit, exact: true })).toHaveCount(1);
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no horizontal overflow");
          await capture(page, name, "shipping");
          if (shots && viewport.width === 390) {
            const width = page.locator(field("width"));
            const weight = page.locator(field("weight"));
            const exit = page.getByRole("link", { name: t.exit, exact: true });
            await width.focus();
            for (const [control, stage] of [[width, "width"], [weight, "weight"], [back, "back"], [exit, "exit"]]) {
              await expect(control).toBeFocused();
              await page.screenshot({ path: `${shots}/${name}-shipping-${stage}-focus.png` });
              if (stage !== "exit") await page.keyboard.press("Tab");
            }
          }
          if (name === "en-390") {
            const shippingAddress = page.url();
            const width = page.locator(field("width"));
            const requestsBeforeFragment = accessRequests;
            await width.focus();
            for (const [action, expected] of [
              ["fragment", shippingAddress + "#review-history-check"],
              ["back", shippingAddress],
              ["forward", shippingAddress + "#review-history-check"],
            ]) {
              await page.evaluate(action => new Promise(resolve => {
                window.addEventListener("hashchange", () => requestAnimationFrame(() => requestAnimationFrame(resolve)), { once: true });
                if (action === "fragment") location.hash = "review-history-check";
                else history[action]();
              }), action);
              await expect(page).toHaveURL(expected);
              assert.equal(accessRequests, requestsBeforeFragment, `${action}: fragment-only navigation did not recheck access`);
              await expect(head).toHaveText(t.shipping);
              await expect(width).toHaveValue("12");
              await expect(width).toBeFocused();
            }
            console.log("ok - fragment changes and same-step Back/Forward retained content and focus with no access action");
            await page.evaluate(() => { location.hash = "second-review-history-check"; });
            await expect(page).toHaveURL(shippingAddress + "#second-review-history-check");
            await back.press("Enter");
            await expect(page).toHaveURL(target.replace("basics", "pricing"));
            await expect(next).toBeFocused();
            assert.equal(accessRequests, requestsBeforeFragment + 1, "wizard Back rechecks only the previous step");
            await page.goForward();
            await expect(width).toHaveValue("12");
          }
          await expect(head).toHaveText(t.shipping);
          for (const [stage, focus] of [[t.pricing, next], [t.images, head], [t.basics, head]]) {
            await back.press("Enter");
            await expect(head).toHaveText(stage);
            await expect(focus).toBeFocused();
            await expectPromotedImages();
          }
          await expectValues(basics);
          await expect(preview.getByText(t.description, { exact: true })).toBeVisible();
          await page.goForward();
          await expect(head).toHaveText(t.images);
          await expect(page.locator("#product-review-image-b").getByText(t.main, { exact: true })).toBeVisible();
          await expect(page.locator("#product-review-image-b + #product-review-image-a")).toHaveCount(1);
          await expectPromotedImages();
          await page.goForward();
          await expect(head).toHaveText(t.pricing);
          await expectValues({ price: rawPrice, stock: rawStock });
          await page.goForward();
          await expect(head).toHaveText(t.shipping);
          await expectValues({ width: "12", weight: "2.5" });
          await expectPromotedImages();
          await expect(preview.locator("dl dd")).toHaveText([
            t.home, t.brand, rawStock, `2.5 ${t.units.weight}`, `12 ${t.units.width}`,
          ]);
          await expect(preview.getByText(`${rawPrice} ${t.units.price}`, { exact: true })).toBeVisible();
          console.log(`ok - ${name}: full Back/Forward retained all fields and promoted image order`);
          const pricingAddress = target.replace("basics", "pricing");
          for (const [input, rejected, original] of [[price, "0", rawPrice], [stock, "-2", rawStock]]) {
            await back.press("Enter");
            await expect(head).toHaveText(t.pricing);
            const pricingEntry = await page.evaluate(() => navigation.currentEntry.key);
            await input.fill(rejected);
            await page.goForward();
            await expect(page).toHaveURL(pricingAddress);
            await expect(head).toHaveText(t.pricing);
            await expect(input).toBeFocused();
            await expect(input).toHaveAttribute("aria-invalid", "true");
            await expect(input).toHaveValue(rejected);
            assert.equal(await page.evaluate(() => navigation.currentEntry.key), pricingEntry,
              "invalid Forward returns to the original Pricing entry");
            await input.fill(original);
            await next.press("Enter");
            await expect(head).toHaveText(t.shipping);
            await expectValues({ width: "12", weight: "2.5" });
          }
          console.log(`ok - ${name}: browser Forward refused invalid price and stock edits, then Next recovered Shipping`);
          if (name === "en-390") {
            await page.goBack();
            await expect(next).toBeFocused();
            await price.fill("0");
            for (let attempt = 0; attempt < 2; attempt++) {
              await page.goForward();
              await expect(page).toHaveURL(pricingAddress);
              await expect(price).toBeFocused();
              await expect(price).toHaveAttribute("aria-invalid", "true");
              await expect(price).toHaveValue("0");
            }
            await price.fill(rawPrice);
            await next.press("Enter");
            await expect(head).toHaveText(t.shipping);
            await page.goBack();
            await expect(page).toHaveURL(pricingAddress);
            await expect(next).toBeFocused();
            await page.goBack();
            await expect(page).toHaveURL(target.replace("basics", "images"));
            await expect(head).toHaveText(t.images);
            await expectPromotedImages();
            await page.goForward();
            await expectValues({ price: rawPrice, stock: rawStock });
            await page.goForward();
            await expect(head).toHaveText(t.shipping);
            await expectValues({ width: "12", weight: "2.5" });
            console.log("ok - rejected native Forward created no duplicate Pricing entry");

            const main = page.locator("main");
            const retry = main.getByRole("button", { name: t.retry, exact: true });
            for (const recovery of ["Retry", "poll"]) {
              for (const focusTiming of ["before popstate", "before commit", "stranded"]) {
                await page.goBack();
                await expect(next).toBeFocused();
                await price.fill("0");
                await holdAccessRequest(page, () => page.evaluate(() => history.forward()), route =>
                  route.fulfill({ status: 503, contentType: "text/plain", body: "Temporary synthetic failure" }));
                await expect(retry).toBeVisible();
                await holdCorrectiveBack(page);
                if (recovery === "Retry") await retry.press("Enter");
                else await page.clock.fastForward(60_000);
                await expect.poll(() => page.evaluate(() => typeof window.releaseReviewCorrection)).toBe("function");
                await expect(page).toHaveURL(target.replace("basics", "shipping"));
                await expect(head).toHaveCount(0);
                if (focusTiming === "before popstate") {
                  await skip.focus();
                  await expect(skip).toBeFocused();
                }
                await page.evaluate(beforeCommit => window.releaseReviewCorrection(beforeCommit),
                  focusTiming === "before commit");
                if (focusTiming === "before commit")
                  await expect.poll(() => page.evaluate(() => window.reviewCorrectionEvidence))
                    .toEqual({ trusted: true, beforeCommit: true, moved: true });
                await expect(page).toHaveURL(pricingAddress);
                await expect(price).toHaveAttribute("aria-invalid", "true");
                await expect(price).toHaveValue("0");
                const expectedFocus = focusTiming === "stranded" ? price : skip;
                await expect(expectedFocus, `corrective history focus via ${recovery}, ${focusTiming}`).toBeFocused();
                console.log(`ok - corrective history focus via ${recovery}, ${focusTiming}`);
                await price.fill(rawPrice);
                await next.press("Enter");
                await expect(head).toHaveText(t.shipping);
              }
            }
          }
          // These optional inputs have no approved numeric constraints in the preview.
          const width = page.locator(field("width"));
          const weight = page.locator(field("weight"));
          await width.fill("-12");
          await weight.fill("abc");
          await expect(preview.locator("dl dd")).toHaveText([
            t.home, t.brand, rawStock, `abc ${t.units.weight}`, `-12 ${t.units.width}`,
          ]);
          await back.press("Enter");
          await expect(next).toBeFocused();
          if (viewport.width === 1366) {
            // Commit a change during native Forward, before the review's own popstate listener runs.
            await stock.fill("-1");
            const previewStock = preview.locator("dl > div:nth-child(3) dd > bdi");
            await expect(previewStock).toHaveCount(0);
            await page.evaluate(value => { window.stockForShippingForward = value; }, rawStock);
            const shippingUrl = target.replace("basics", "shipping");
            const responses = [];
            const recordResponse = response => {
              const request = response.request();
              const url = new URL(request.url());
              if (url.origin === origin && url.pathname === "/vendor/home" &&
                  url.searchParams.get("tab") === "products" && url.searchParams.get("store") === "test-one" &&
                  request.method() === "POST" &&
                  request.headers()["next-action"] === accessAction) responses.push(response);
            };
            page.on("response", recordResponse);
            try {
              await page.goForward();
              await expect(page).toHaveURL(shippingUrl);
              assert.deepEqual(await page.evaluate(() => window.shippingForwardCommit),
                { trusted: true, before: null, after: rawStock });
              await expect(head).toHaveText(t.shipping);
              await expect.poll(() => responses.length, { message: "one genuine Shipping access recheck" }).toBe(1);
              assert.equal(responses[0].status(), 200, "Shipping access recheck succeeded");
              assert.match(await responses[0].text(), /"allowed"/);
              const actionStep = new URL(responses[0].url()).searchParams.get("review") ?? "Products";
              console.log(`ok - ${name}: native Shipping Forward survived a committed change during popstate (access action posted from ${actionStep})`);
            } finally {
              page.off("response", recordResponse);
            }
          } else {
            await page.goForward();
          }
          await expect(head).toHaveText(t.shipping);
          await expectValues({ width: "-12", weight: "abc" });
          await expect(width).not.toHaveAttribute("aria-invalid", "true");
          await expect(weight).not.toHaveAttribute("aria-invalid", "true");
          console.log(`ok - ${name}: optional Width -12 and Weight abc retained as text in the review`);
          assert.deepEqual(await browserStorage(page), storage, "review leaves existing browser storage unchanged");
          await page.getByRole("link", { name: t.exit, exact: true }).press("Enter");
          await expect(page.locator(entry)).toBeFocused();
          await page.locator(entry).click();
          await expectValues({ name: "", description: "", category: "", brand: "" });
          await expect(preview).toContainText(t.empty);
          await page.locator(field("name")).fill(t.product);
          await page.locator(field("category")).selectOption("home");
          await next.press("Enter");
          await expect(head).toHaveText(t.images);
          await expect(previewImages).toHaveCount(0);
          await expect(mainImageStatus).toBeEmpty();
          await expect(page.getByRole("button", { name: `${t.select} · ${t.a}`, exact: true })).toBeVisible();
          await expect(page.getByRole("button", { name: `${t.select} · ${t.b}`, exact: true })).toBeVisible();
          await next.press("Enter");
          await expect(head).toHaveText(t.pricing);
          await expectValues({ price: "", stock: "" });
          await price.fill("1");
          await stock.fill("0");
          await next.press("Enter");
          await expect(head).toHaveText(t.shipping);
          await expectValues({ width: "", weight: "" });
          await back.press("Enter");
          await expect(head).toHaveText(t.pricing);
          await back.press("Enter");
          await expect(head).toHaveText(t.images);
          await page.getByRole("button", { name: `${t.select} · ${t.b}`, exact: true }).press("Enter");
          await expect(page.locator("#product-review-image-b")).toBeFocused();
          await page.getByRole("button", { name: `${t.select} · ${t.a}`, exact: true }).press("Enter");
          await expectImageOrder(["b", "a"]);
          await expect(preview).toContainText(t.product);

          const exit = page.getByRole("link", { name: t.exit, exact: true });
          const products = origin + path + entry;
          await page.evaluate(() => { document.documentElement.dataset.reviewTestDocument = "review"; });
          await exit.press("Enter");
          await expect(page).toHaveURL(products);
          await expect(page.locator(entry)).toBeFocused();
          await expect(preview).toHaveCount(0);
          const marker = page.locator("html");
          await expect(marker).not.toHaveAttribute("data-review-test-document");
          await page.evaluate(() => { document.documentElement.dataset.reviewTestDocument = "products"; });

          const response = await page.goBack();
          assert.ok(response?.ok(), "native Back loads a fresh review document");
          await expect(page).toHaveURL(target);
          await expect(marker).not.toHaveAttribute("data-review-test-document");
          await expect(head).toHaveText(t.basics);
          await expectValues({ name: "", description: "", category: "", brand: "" });
          await expect(previewImages).toHaveCount(0);
          await expect(preview).toContainText(t.empty);
          await expect(preview).not.toContainText(t.product);
          await page.locator(field("name")).fill(t.product);
          await page.locator(field("category")).selectOption("home");
          await next.press("Enter");
          await expect(head).toHaveText(t.images);
          await expect(previewImages).toHaveCount(0);
          await expect(mainImageStatus).toBeEmpty();
          for (const sample of ["a", "b"])
            await expect(page.getByRole("button", { name: `${t.select} · ${t[sample]}`, exact: true })).toBeVisible();
          await exit.press("Enter");
          await expect(page).toHaveURL(products);
          await expect(page.locator(entry)).toBeFocused();
          console.log(`ok - ${name}: populated Images Exit and native Back opened a fresh review`);
          assert.deepEqual(await browserStorage(page), storage, "review leaves existing browser storage unchanged");
          page.off("request", reviewRequest);
          assert.deepEqual(unexpected, []);
          console.log(`ok - ${name}: fresh entry after exit cleared all prior fields and images with zero write requests`);
        });
      }
    }

    await visit(switcher, "en", { width: 1366, height: 900 }, async page => {
      await page.goto(origin + path);
      await page.locator("#vendor-frame-account").click();
      await page.getByRole("link", { name: "Choose another store", exact: true }).click();
      const choice = page.locator(`main a[href="${path.replace("test-one", "test-two")}"]`);
      await expect(choice).toBeVisible();
      const stored = () => page.evaluate(() => sessionStorage.getItem("souqak-vendor-business-choice"));
      await page.evaluate(() => document.addEventListener("click", event => event.preventDefault(), { once: true }));
      await choice.click();
      const pending = await stored();
      assert.equal(JSON.parse(pending)?.nextStore, "test-two");
      await page.goto(target.replace("test-one", "test-three"));
      await expect(page.locator("main").getByRole("alert")).toContainText("You can’t view this dashboard.");
      await expect(page.locator(field("name"))).toHaveCount(0);
      assert.equal(await stored(), pending, "denied preview preserves the pending business selection");
      await page.goto(origin + path.replace("test-one", "test-two"));
      await expect(page.locator("#product-search")).toBeVisible();
      await expect.poll(async () => JSON.parse(await stored())?.nextStore).toBe(null);
      assert.match(JSON.parse(await stored()).generation, /^[0-9a-f]{32}$/);
      console.log("ok - denied direct review preserved the pending business switch until normal confirmation");
    });

    await visit(timerVendor, "en", { width: 1366, height: 900 }, async page => {
      await page.clock.install();
      await as(null, "UPDATE auth_private.sessions SET expires_at=$1 WHERE account_id=$2", [Date.now() + 75_000, timerVendor.accountId]);
      await page.goto(target);
      await page.locator(field("name")).fill("Will expire with a poll pending");
      const protectedControls = page.locator("#vendor-frame-account, #vendor-frame-notifications, #vendor-frame-products");
      await expect(protectedControls).toHaveCount(3);
      const notice = page.locator("main").getByRole("alert");
      await holdAccessRequest(page, () => page.clock.fastForward(60_000), async route => {
        await expect(protectedControls).toHaveCount(3);
        await expect(page.locator(field("name"))).toBeVisible();
        await page.clock.fastForward(20_000);
        await expect(notice).toHaveText(copy.en.ended);
        await expect(notice).toBeFocused();
        await expect(protectedControls).toHaveCount(0);
        await expect(page.locator(field("name"))).toHaveCount(0);
        await capture(page, "en-1366", "timer-expired-poll-pending");
        const completed = route.request().response();
        await route.continue();
        const response = await completed;
        assert.equal(response?.status(), 200);
        await response.finished();
      });
      await expect(protectedControls).toHaveCount(0);
      await expect(page.locator(field("name"))).toHaveCount(0);
      console.log("ok - the expiry timer discarded the form and protected controls while a poll was held");
    });

    const expiryVendor = people.twoStores;
    const expiryTarget = target.replace("test-one", "test-two");
    await visit(expiryVendor, "en", { width: 390, height: 844 }, async page => {
      await page.goto(expiryTarget);
      await page.locator(field("name")).fill("Will not follow to another store");
      await page.goto(expiryTarget.replace("test-two", "test-three"));
      await expect(page.locator("main").getByRole("alert")).toContainText("You can’t view this dashboard.");
      await expect(page.locator(field("name"))).toHaveCount(0);
      await page.goto(expiryTarget);
      await expect(page.locator(field("name"))).toHaveValue("");
      await page.locator(field("name")).fill("Will be discarded");
      await as(null, "UPDATE auth_private.sessions SET expires_at=$1 WHERE account_id=$2", [Date.now() - 1, expiryVendor.accountId]);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      const notice = page.locator("main").getByRole("alert");
      await expect(notice).toHaveText(copy.en.ended);
      await expect(notice).toBeFocused();
      const messageBox = await notice.boundingBox();
      const returnBox = await page.getByRole("link", { name: "Return to Products", exact: true }).boundingBox();
      assert.ok(messageBox && returnBox && returnBox.y - messageBox.y - messageBox.height >= 8,
        "focus outline clears Return to Products");
      await expect(page.locator(field("name"))).toHaveCount(0);
      await capture(page, "en-390", "expired");
      await page.goto(expiryTarget.replace("basics", "shipping"));
      await expect(page).toHaveURL(/\/sign-in\?/);
      await expect(page.locator(field("name"))).toHaveCount(0);
    });
    assert.deepEqual(await snapshots(), baseline, "catalog, stock and files unchanged");
    console.log("ok - default off, missing and wrong scope, inbound forwarding denial, server expiry and discard");
  } finally {
    await browser.close();
  }

  async function visit(person, lang, viewport, run) {
    const context = await browser.newContext({ viewport });
    try {
      await context.addCookies([{ url: origin, name: "souqak-lang", value: lang }]);
      const response = await context.request.post(origin + "/api/account/sign-in", {
        headers: { Origin: origin }, data: { email: person.email, password: person.password }, maxRedirects: 0,
      });
      assert.equal(response.status(), 200, "synthetic sign-in");
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("console", message => {
        if (message.type() === "error" && !/^Failed to load resource:.*\b(?:404|503)\b/.test(message.text()))
          errors.push(message.text());
      });
      await run(page);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  }

  async function capture(page, name, stage) {
    if (!shots) return;
    const scroll = await page.evaluate(() => {
      const position = { x: scrollX, y: scrollY };
      window.scrollTo(0, 0);
      return position;
    });
    try {
      await page.screenshot({ path: `${shots}/${name}-${stage}.png`, fullPage: true });
    } finally {
      await page.evaluate(({ x, y }) => window.scrollTo(x, y), scroll);
    }
  }

  async function captureValidationViewport(page, name, stage, skip) {
    const geometry = await skip.evaluate(link => ({
      scrollY, focused: link.matches(":focus"), rect: link.getBoundingClientRect().toJSON(),
    }));
    assert.ok(!geometry.focused && geometry.rect.bottom <= 0, `${name} ${stage}: unfocused skip link is above the live viewport`);
    console.log(`ok - ${name} ${stage}: skip link above viewport, scrollY=${geometry.scrollY}, rect=${JSON.stringify(geometry.rect)}`);
    if (shots) await page.screenshot({ path: `${shots}/${name}-${stage}-viewport.png` });
  }

  async function captureSourceFrame(page, frame, height) {
    if (!shots) return;
    const original = page.viewportSize();
    const focused = await page.evaluateHandle(() => document.activeElement);
    try {
      await page.setViewportSize({ width: 1440, height });
      await page.evaluate(async active => {
        await document.fonts.ready;
        if (active instanceof HTMLElement) active.blur();
        window.scrollTo(0, 0);
      }, focused);
      await page.screenshot({ path: `${shots}/ar-1440-${frame}.png` });
      if (frame === "v057" || frame === "v058") {
        const geometry = await page.evaluate(() => {
          const title = document.getElementById("product-review-preview");
          const media = title.nextElementSibling.querySelector("img") ?? title.nextElementSibling;
          const exit = document.getElementById("product-review-exit");
          const footer = exit.parentElement;
          const bounds = element => {
            const { x, y, width, height } = element.getBoundingClientRect();
            return [x, y, width, height].map(Math.round);
          };
          const { fontSize, lineHeight } = getComputedStyle(title);
          return { card: bounds(title.parentElement), media: bounds(media), fontSize, lineHeight,
            footer: bounds(footer), inset: getComputedStyle(footer).paddingInlineStart,
            actions: [...footer.querySelectorAll("a, button")].map(bounds) };
        });
        console.log(`Arabic 1440 ${frame} geometry (x, y, width, height): ${JSON.stringify(geometry)}`);
      }
    } finally {
      await page.setViewportSize(original);
      await focused.evaluate(active => {
        if (active instanceof HTMLElement) active.focus({ preventScroll: true });
      });
      await focused.dispose();
    }
  }
}

async function checkRequired(page, fields, cue) {
  const form = page.locator("main form");
  await expect(form.locator(":required")).toHaveCount(fields.length);
  for (const name of fields) {
    const control = form.locator(field(name));
    await expect(control).toHaveJSProperty("required", true);
    if (name === "category") {
      await expect(control).toHaveAttribute("aria-required", "true");
      await expect(control).toHaveAccessibleDescription(cue);
    }
    await expect(form.locator(`label[for="${field(name).slice(1)}"]`).getByText(cue, { exact: true })).toBeVisible();
  }
}

async function checkAccessibility(page, context, step) {
  const missedTargets = await page.locator("main form").evaluate(form =>
    [...form.querySelectorAll("button, a, input, select, textarea")].filter(control => {
      const { width, height } = control.getBoundingClientRect();
      return width < 44 || height < 44;
    }).map(control => control.id || control.textContent.trim())
  );
  assert.deepEqual(missedTargets, [], `${context} ${step}: 44 CSS pixel targets`);
  await page.evaluate(async () => { await document.fonts.ready; });
  const { violations, incomplete } = await new AxeBuilder({ page }).include("main")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  assert.deepEqual(violations.map(item => [item.id, item.nodes.map(node => node.target)]), [], `${context} ${step}: axe`);
  console.log(`ok - ${context} ${step}: 44px targets, axe WCAG 2.1 A/AA; review items: ${incomplete.map(item => item.id).join(", ") || "none"}`);
}

async function expectRefused(page, url, headers) {
  const response = await page.request.get(url, { headers, maxRedirects: 0 });
  assert.equal(response.status(), 404, "unavailable preview");
}

function browserStorage(page) {
  return page.evaluate(() => [Object.entries(localStorage), Object.entries(sessionStorage)]);
}

async function holdAccessRequest(page, trigger, check) {
  const match = "**/vendor/home?**";
  const pending = Promise.withResolvers();
  const matches = request => request.method() === "POST" && !!request.headers()["next-action"];
  const intercept = async route => {
    if (matches(route.request())) pending.resolve(route);
    else await route.continue();
  };
  await page.route(match, intercept);
  try {
    const dispatched = page.waitForRequest(matches);
    await trigger();
    await dispatched;
    await check(await pending.promise);
  } finally {
    await page.unroute(match, intercept);
  }
}

async function holdCorrectiveBack(page) {
  await page.evaluate(() => {
    const back = history.back;
    history.back = () => {
      window.releaseReviewCorrection = beforeCommit => {
        delete window.releaseReviewCorrection;
        history.back = back;
        if (beforeCommit) {
          delete window.reviewCorrectionEvidence;
          window.afterReviewPopstate = event => {
            delete window.afterReviewPopstate;
            const beforeCommit = !document.getElementById("product-review-price");
            const skip = document.querySelector(".dash-skip");
            skip.focus();
            window.reviewCorrectionEvidence = { trusted: event.isTrusted, beforeCommit, moved: document.activeElement === skip };
          };
        }
        back.call(history);
      };
    };
  });
}

function commitStockDuringShippingForward() {
  window.addEventListener("popstate", event => {
    const value = window.stockForShippingForward;
    if (value === undefined || new URLSearchParams(location.search).get("review") !== "shipping") return;
    delete window.stockForShippingForward;
    const stock = document.getElementById("product-review-stock");
    const previewStock = () => document
      .querySelector('aside[aria-labelledby="product-review-preview"] dl > div:nth-child(3) dd > bdi')?.textContent ?? null;
    const before = previewStock();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(stock, value);
    stock.dispatchEvent(new Event("input", { bubbles: true }));
    window.shippingForwardCommit = { trusted: event.isTrusted, before, after: previewStock() };
  });
}

function observeReviewPopstate() {
  const add = window.addEventListener;
  const remove = window.removeEventListener;
  const wrappers = new WeakMap();
  window.addEventListener = function (type, listener, options) {
    // Identify the wizard's review-step listener without depending on its bundle name.
    if (type !== "popstate" || typeof listener !== "function" ||
        !listener.toString().includes("URLSearchParams") || !/\.get\(\s*["']review["']\s*\)/.test(listener.toString()))
      return add.call(this, type, listener, options);
    const wrapped = function (event) {
      listener.call(this, event);
      // Run in this same listener invocation, before React can commit the returned form.
      window.afterReviewPopstate?.(event);
    };
    wrappers.set(listener, wrapped);
    return add.call(this, type, wrapped, options);
  };
  window.removeEventListener = function (type, listener, options) {
    return remove.call(this, type, wrappers.get(listener) ?? listener, options);
  };
}
