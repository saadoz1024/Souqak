// VEN-028, "Compare two suppliers". After a build, run through tools/app-local.mjs on an unused loopback port. Needs Chrome.
// With SOUQAK_TEST_PG_BIN it runs on a temporary native PostgreSQL. SOUQAK_SHOTS=<folder> keeps pictures.
// SOUQAK_PART=1 or 2 runs one half, so that both can run side by side on two ports. Without it everything runs.
// There is no approved frame of a comparison, so nothing here says that the page looks like one.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";

const rights = ["vendor.order.read", "vendor.catalog.read"];
const action = "vendor.suppliers.read";
// The name of the choice in the address of the list. "compare" opens the comparison and is never the choice.
const chosenKey = "choose";
const signInPath = "/api/account/sign-in";
const denied = "لا يمكنك عرض هذه اللوحة.";
const noDirectory = "دليل المورّدين غير متاح لهذا الحساب.";
const phoneSize = { width: 390, height: 844 };
const computerSize = { width: 1366, height: 900 };
// 760 is where the shared vendor styles change to the phone. Both sides of it, and of the other steps, are here.
const widths = [390, 480, 560, 561, 680, 760, 761, 900, 1100, 1101, 1366];
const fields = ["name", "category", "city", "rating", "minimum", "products"];

// Invented here and written out by hand. `sar` is what a person must read for `minimumHalalas`: it is typed, not
// calculated, and nothing of the page's own formatting is imported. Every value differs between amber and slate.
const amber = { id: "ven028-amber", rating: 4.15, minimumHalalas: 123450, sar: 1234.5,
  name: { ar: "عنبر الميناء", en: "Amber Harbour" }, category: { ar: "حقائب السفر", en: "Travel bags" },
  city: { ar: "جازان", en: "Jazan" },
  products: [{ ar: "حقائب ظهر مقاومة للماء", en: "Waterproof backpacks" }, { ar: "محافظ جوازات", en: "Passport wallets" }] };
const slate = { id: "ven028-slate", rating: 3.9, minimumHalalas: 88005, sar: 880.05,
  name: { ar: "سرو اللوح", en: "Slate Cypress" }, category: { ar: "أثاث المكاتب", en: "Office furniture" },
  city: { ar: "نجران", en: "Najran" },
  products: [{ ar: "كراسي مكتبية دوّارة", en: "Swivel office chairs" }, { ar: "مصابيح مكتب", en: "Desk lamps" },
    { ar: "خزائن ملفات", en: "Filing cabinets" }] };
// Lists no products.
const linen = { id: "ven028-linen", rating: 4.7, minimumHalalas: 45000, sar: 450,
  name: { ar: "كتان الفجر", en: "Dawn Linen" }, category: { ar: "مفروشات الأسرّة", en: "Bedding" },
  city: { ar: "عرعر", en: "Arar" }, products: [] };
// Shares its category with amber. It is the one that is unlisted while somebody compares.
const quartz = { id: "ven028-quartz", rating: 4.4, minimumHalalas: 99900, sar: 999,
  name: { ar: "كوارتز المرسى", en: "Quartz Anchor" }, category: { ar: "حقائب السفر", en: "Travel bags" },
  city: { ar: "سكاكا", en: "Sakaka" }, products: [{ ar: "أحزمة أمتعة", en: "Luggage straps" }] };
const unlisted = { id: "ven028-unlisted", rating: 2.35, minimumHalalas: 67125, sar: 671.25,
  name: { ar: "مورد محجوب للاختبار", en: "Withheld Check Supplier" }, category: { ar: "فئة محجوبة", en: "Withheld category" },
  city: { ar: "القريات", en: "Qurayyat" }, products: [{ ar: "منتج محجوب", en: "Withheld product" }] };
// Listed, but its store is closed.
const closed = { id: "ven028-closed", rating: 2.85, minimumHalalas: 71375, sar: 713.75,
  name: { ar: "مورد مغلق للاختبار", en: "Closed Check Supplier" }, category: { ar: "فئة مغلقة", en: "Closed category" },
  city: { ar: "بيشة", en: "Bisha" }, products: [{ ar: "منتج مغلق", en: "Closed product" }] };
// Long in both languages. Stored from the start, and listed only for the part that looks at long names.
const longOne = { id: "ven028-long-one", rating: 4.95, minimumHalalas: 1234567890, sar: 12345678.9,
  name: { ar: "الشركة التجريبية المتحدة لمستلزمات المخابز والمطاعم والفنادق المحدودة", en: "United Sample Company for Bakery, Restaurant and Hotel Supplies Limited" },
  category: { ar: "مستلزمات المطابخ التجارية ومعدات التعبئة", en: "Commercial kitchen supplies and packing equipment" },
  city: { ar: "مدينة الملك عبدالله الاقتصادية", en: "King Abdullah Economic City" }, products: [] };
const longTwo = { id: "ven028-long-two", rating: 4.55, minimumHalalas: 25000, sar: 250,
  name: { ar: "مؤسسة العينات الحديثة للأدوات المنزلية وتجهيزات الضيافة", en: "Modern Samples Establishment for Homeware and Hospitality Equipment" },
  category: { ar: "أدوات الضيافة", en: "Hospitality ware" }, city: { ar: "الرياض", en: "Riyadh" },
  products: [{ ar: "أطباق تقديم خزفية مقاومة للحرارة بأحجام متعددة", en: "Heat-resistant ceramic serving plates in several sizes" },
    { ar: "أكواب", en: "Cups" }] };
const long = [longOne, longTwo];
const all = [amber, slate, linen, quartz, unlisted, closed, ...long];
// The rows of the approved draft, in its order.
const rowNames = { ar: ["الفئة", "المدينة", "التقييم", "الحد الأدنى للطلب", "المنتجات المدرجة"],
  en: ["Category", "City", "Rating", "Minimum order", "Listed products"] };
const noProducts = { ar: "لا توجد منتجات مدرجة.", en: "No products listed." };
const corner = { ar: "المورّد", en: "Supplier" };
// What the list shows, the highest rating first.
const four = [linen, quartz, amber, slate];
const unknownId = "ven028-nobody";

// Contact, price and performance values are stored with every profile, outside its public form. None may leave the server.
const planted = {
  phone: "ven028-protected-phone", email: "ven028-protected@example.test", contact: { name: "ven028-protected-person" },
  website: "ven028-protected.example.test", unitPrice: 73109461, priceList: ["ven028-protected-price"],
  orderCount: 73109462, responseHours: 73109463, onTimeRate: "ven028-protected-rate", memberSince: "ven028-protected-year",
};
const storeOf = supplier => supplier.id.replace("ven028-", "ven028-source-");
const secrets = ["ven028-protected", "ven028-source-", "7310946"];

const words = ({ name, category, city, products }) => [name, category, city, ...products].flatMap(({ ar, en }) => [ar, en]);
const flat = text => text.replace(/\s+/g, "");
/** Words of the other suppliers that none of these has, with their ids. */
const foreignTo = shown => all.filter(item => !shown.includes(item)).flatMap(item => [item.id, ...words(item)])
  .filter(word => !shown.flatMap(words).includes(word));
const holds = (text, list) => list.filter(word => text.includes(word));
const listAddress = (store, more = []) => "/vendor/home?" + new URLSearchParams([["tab", "suppliers"], ["store", store], ...more]);
const chooseAddress = (suppliers, more = []) => listAddress("test-one", [...more, ...suppliers.map(({ id }) => [chosenKey, id])]);
const compareAddress = (ids, store = "test-one", more = []) => listAddress(store, [...more, ...ids.map(id => ["compare", id])]);

const plain = text => text.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) % 16)).replaceAll("٫", ".").replaceAll("٬", ",");
/** The numbers in a text, whichever digits and separators it is written with. */
const numbers = text => (plain(text)
  .match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map(found => Number(found.replaceAll(",", "")));

export default async function check({ origin, as, addPerson }) {
  assert.deepEqual(numbers("١٬٢٣٤٫٥٠ ر.س. · SAR 1,234.50 · ٣٫٩"), [1234.5, 1234.5, 3.9]);

  const chooser = await addPerson("compareChooser");
  // The same rights, for the new browsers: the app lets one person sign in five times in a while, and no more.
  const newcomer = await addPerson("compareNewcomer");
  const homeOnly = await addPerson("compareHomeOnly");
  const outsider = await addPerson("compareOutsider");

  /** A complete member: the rights, the place in the team with its version, and the vendor home. */
  async function join({ accountId }, store) {
    await as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [accountId, store, rights]);
    const place = [accountId, { permissions: rights, manage: false, owner: false, membershipVersion: `${store}-${accountId}` }];
    await as(null, `INSERT INTO team_private.state AS held (merchant_id, payload) VALUES ($1,$2::jsonb)
      ON CONFLICT (merchant_id) DO UPDATE SET payload =
        jsonb_set(held.payload, '{members}', (held.payload->'members') || (excluded.payload->'members'))`,
    [store, JSON.stringify({ members: [place], pending: [], events: [] })]);
    await as(null, "INSERT INTO dashboard.entitlements VALUES ($1,$2,'vendor','home')", [accountId, store]);
  }
  const allow = ({ accountId }, store) =>
    as(null, "INSERT INTO directory.entitlements VALUES ($1,$2,$3)", [accountId, store, action]);
  await join(chooser, "test-one");
  await join(newcomer, "test-one");
  await join(homeOnly, "test-one");
  await join(outsider, "test-two");
  await allow(chooser, "test-one");
  await allow(newcomer, "test-one");
  await allow(outsider, "test-two");

  // Who is in the directory at the moment.
  const listedNow = new Set();
  /** Listing names the exact revision that was reviewed, in a second step. */
  async function list(supplier) {
    const [{ revision }] = await as(null, "SELECT revision::text AS revision FROM directory.profiles WHERE merchant_id=$1", [storeOf(supplier)]);
    await as(null, "UPDATE directory.profiles SET listed=true, approved_revision=$2::uuid WHERE merchant_id=$1", [storeOf(supplier), revision]);
    if (supplier !== closed) listedNow.add(supplier);
  }
  async function unlist(supplier) {
    await as(null, "UPDATE directory.profiles SET listed=false WHERE merchant_id=$1", [storeOf(supplier)]);
    listedNow.delete(supplier);
  }
  for (const supplier of all) {
    const { sar, ...profile } = supplier;
    await as(null, "INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1,true,'supplier','ven028-protected-label')", [storeOf(supplier)]);
    await as(null, "INSERT INTO directory.profiles (merchant_id, kind, profile, active) VALUES ($1,'supplier',$2::jsonb,true)",
      [storeOf(supplier), JSON.stringify({ ...profile, ...planted })]);
    if (supplier !== unlisted && !long.includes(supplier)) await list(supplier);
  }
  await as(null, "UPDATE souqak.stores SET active=false WHERE id=$1", [storeOf(closed)]);
  const visible = await as(null, `SELECT p.item->>'id' AS id FROM directory.profiles p JOIN souqak.stores s ON s.id=p.merchant_id
    WHERE p.kind='supplier' AND p.active AND p.listed AND s.active ORDER BY 1`);
  assert.deepEqual(visible.map(({ id }) => id), [amber, linen, quartz, slate].map(({ id }) => id), "only these four are listed");

  /** Every table except the sign-in ones, with the version of each row, so that a row written back unchanged counts too. */
  async function records() {
    const tables = await as(null, `SELECT format('%I.%I', schemaname, tablename) AS name FROM pg_tables
      WHERE schemaname NOT LIKE 'pg\\_%' AND schemaname NOT IN ('information_schema','auth_private') ORDER BY 1`);
    assert.ok(tables.some(({ name }) => name === "directory.profiles"));
    const rows = await as(null, tables.map(({ name }) => `SELECT '${name}' AS name,
      count(*) || ' ' || coalesce(md5(string_agg(t.xmin::text || t::text, '|' ORDER BY t::text)), '') AS held FROM ${name} t`).join(" UNION ALL "));
    return new Map(rows.map(({ name, held }) => [name, held]));
  }
  const changed = (before, after) => [...after].filter(([name, held]) => before.get(name) !== held).map(([name]) => name).sort();

  const browser = await chromium.launch({ channel: "chrome" });
  const shots = process.env.SOUQAK_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });
  const step = text => console.log("ok - " + text);
  const shot = (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
  // Pictures are compared on an empty page of its own, so that nothing of the app has a say in it.
  const easel = await (await browser.newContext()).newPage();
  const people = new Map();

  async function visitor(lang, screen) {
    const context = await browser.newContext(screen === phoneSize ? { viewport: screen, isMobile: true, hasTouch: true } : { viewport: screen });
    await context.addCookies([{ url: origin, name: "souqak-lang", value: lang }]);
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    page.setDefaultNavigationTimeout(60_000);
    // `closed`: this person may see no supplier at the moment.
    const person = { page, problems: [], lang, size: screen, heard: [], closed: false };
    people.set(page, person);
    page.on("pageerror", error => person.problems.push(error.message));
    // The demo gets its suppliers there. This page is made on the server from what is stored.
    page.on("request", request => {
      if (new URL(request.url()).pathname.startsWith("/api/dashboard")) person.problems.push("Asked " + request.url());
    });
    // Whatever the server answers while somebody chooses, filters and compares, also what never reaches the page.
    // The page goes on as soon as it is signed in, and the browser then drops that answer. So it is read before the page gets it.
    await page.route(origin + signInPath, async route => {
      const response = await route.fetch();
      person.heard.push({ url: origin + signInPath, listed: [...listedNow], closed: person.closed, text: await response.text() });
      await route.fulfill({ response });
    });
    page.on("response", response => {
      const url = response.url();
      if (url === origin + signInPath) return;
      // The fixed files of the build, and the icon of the tab. Only that file: /design/home would be a page.
      if (!url.startsWith(origin + "/") || url.startsWith(origin + "/_next/static/") || url === origin + "/design/logo.svg") return;
      if (response.status() === 204 || (response.status() >= 300 && response.status() < 400)) return;
      person.heard.push(hear(response, { url, listed: [...listedNow], closed: person.closed }));
    });
    return person;
  }
  async function hear(response, answer) {
    try {
      return { ...answer, text: await response.text() };
    } catch (error) {
      // Broken off because the person went on. An answer that did arrive but could not be read is a failure of this check.
      return await response.finished().catch(reason => reason) ? null : { ...answer, unread: error.message };
    }
  }

  /** Everything the server sends for an address, also what the page would not draw. */
  const sent = async (page, path) => (await page.request.get(origin + path, { maxRedirects: 0 })).text();
  const here = page => page.url().slice(origin.length);
  const asked = url => new URL(url).searchParams.getAll("compare");

  /** What a text holds beyond what its address may show. A list: its results, the names of the chosen ones and the
   * categories of the filter. A comparison: its two. A supplier's page: that one. Any other address: no supplier at all.
   * What the address itself asks for may be repeated. */
  function tooMuch(text, address, listed, closed = false) {
    const { pathname, searchParams } = new URL(address);
    const named = name => listed.filter(({ id }) => searchParams.getAll(name).includes(id));
    let full = [];
    const allowed = [];
    if (!closed && pathname === "/vendor/home") {
      if (searchParams.has("supplier")) full = searchParams.getAll("supplier").length === 1 ? named("supplier") : [];
      else if (searchParams.has("compare")) full = asked(address).length === 2 && named("compare").length === 2 ? named("compare") : [];
      else {
        // An amount that is no number leaves no result, as on the page.
        const [min, max] = [Number(searchParams.get("min") || 0), Number(searchParams.get("max") || Infinity)];
        full = listed.filter(({ sar }) => sar >= min && sar <= max);
        allowed.push(...named(chosenKey).flatMap(({ id, name }) => [id, name.ar, name.en]), ...listed.flatMap(({ category }) => [category.ar, category.en]));
      }
    }
    const values = [...searchParams.values()];
    return holds(text, [...secrets, ...foreignTo(full)]).filter(word => !allowed.includes(word) && !values.some(value => value.includes(word)));
  }
  /** The page as it is now, the server's answer for its address, and every answer since the last time. */
  async function holdsNoMore(page, what) {
    const { closed } = people.get(page);
    const content = await page.content();
    // The page keeps the data it was made with, also when a choice has changed its address since.
    const madeFor = await page.evaluate(() => performance.getEntriesByType("navigation")[0].name);
    const [now, first] = [page.url(), madeFor].map(address => tooMuch(content, address, [...listedNow], closed));
    assert.deepEqual(now.filter(word => first.includes(word)), [], `${what}: the page data holds too much`);
    assert.deepEqual(tooMuch(await sent(page, here(page)), page.url(), [...listedNow], closed), [], `${what}: the server's answer holds too much`);
    await heardNoMore(page, what);
  }
  async function heardNoMore(page, what) {
    for (const answer of (await Promise.all(people.get(page).heard.splice(0))).filter(Boolean)) {
      assert.equal(answer.unread, undefined, `${what}: this check could not read the answer of ${answer.url}`);
      assert.deepEqual(tooMuch(answer.text, answer.url, answer.listed, answer.closed), [], `${what}: ${answer.url} answered with too much`);
    }
  }

  async function open(page, path) {
    const answer = await page.goto(origin + path);
    assert.ok(answer.status() < 500, `${path} answers ${answer.status()}`);
  }
  async function signIn(page, person) {
    await page.locator("#email").fill(person.email);
    await page.locator("#password").fill(person.password);
    await page.locator("#password").press("Enter");
    await expect(page).toHaveURL(url => url.pathname === "/vendor/home", { timeout: 60_000 });
  }

  /** How many points of two pictures differ by at least this contrast. */
  const differing = (one, two, contrast) => easel.evaluate(async ({ pictures, contrast }) => {
    const [a, b] = await Promise.all(pictures.map(async picture => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(picture), letter => letter.charCodeAt(0))], { type: "image/png" }));
      const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d");
      canvas.drawImage(image, 0, 0);
      return canvas.getImageData(0, 0, image.width, image.height);
    }));
    if (a.width !== b.width || a.height !== b.height) return Infinity;
    const light = (data, at) => [0.2126, 0.7152, 0.0722].reduce((sum, share, n) => {
      const part = data[at + n] / 255;
      return sum + share * (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
    }, 0.05);
    let count = 0;
    for (let at = 0; at < a.data.length; at += 4) {
      const [one, two] = [light(a.data, at), light(b.data, at)];
      if (Math.max(one, two) / Math.min(one, two) >= contrast) count++;
    }
    return count;
  }, { pictures: [one, two].map(picture => picture.toString("base64")), contrast });
  const picture = (page, clip) => page.screenshot({ clip, animations: "disabled", scale: "css" });

  const result = page => page.getByTestId("compare-result");
  const problem = page => page.getByTestId("compare-problem");

  /** Exactly these two suppliers side by side, in the order of the address, each value in the column of its own supplier,
   * and nothing else. `lang` is what the person reads. Answers the two columns. */
  async function compares(page, suppliers, lang, what) {
    await expect(result(page), what).toBeVisible({ timeout: 20_000 });
    await expect(problem(page), what).toHaveCount(0);
    const order = asked(page.url());
    assert.deepEqual([...order].sort(), suppliers.map(({ id }) => id).sort(), what + ": the address");
    const pair = order.map(id => suppliers.find(supplier => supplier.id === id));
    const read = await result(page).evaluate((region, { ids, fields }) => {
      const at = (id, field) => [...region.querySelectorAll(`[data-testid="compare-${id}-${field}"]`)].filter(node => node.checkVisibility());
      const cell = node => node.closest("th, td, [role=cell], [role=columnheader]") ?? node;
      const width = document.documentElement.clientWidth;
      const columns = ids.map(id => fields.map(field => {
        const found = at(id, field);
        const [node] = found;
        const own = at(id, "name")[0];
        const other = at(ids.find(item => item !== id), "name")[0];
        if (found.length !== 1 || !own || !other) return { id, field, found: found.length };
        const [box, mine, theirs] = [node, own, other].map(item => cell(item).getBoundingClientRect());
        const meets = name => Math.min(box.right, name.right) - Math.max(box.left, name.left) > 1;
        const styles = [node, cell(node)].flatMap(item => ["", "::before", "::after"].map(part => getComputedStyle(item, part)));
        const list = names => styles.map(style => names.map(name => style[name]).join(" ")).join(" / ");
        return { id, field, found: 1, text: node.innerText, belongs: meets(mine) && !meets(theirs),
          look: list(["content", "color", "backgroundColor", "backgroundImage", "fontWeight", "fontStyle", "fontSize", "textDecorationLine", "opacity",
            "filter", "transform", "boxShadow", "outlineStyle"]) + " with " + cell(node).querySelectorAll("svg, img").length + " icons",
          // A line between the columns belongs to the place. It may not follow a supplier: see values().
          lines: list(["borderTop", "borderBottom", "borderInlineStart", "borderInlineEnd"]),
          cut: box.left < 0 || box.right > width || (getComputedStyle(node).overflowX !== "visible" && node.scrollWidth > node.clientWidth + 1) };
      }));
      const heads = ids.map(id => at(id, "name")[0] && cell(at(id, "name")[0]).getBoundingClientRect()).map(box => box && { left: box.left, right: box.right, top: box.top, bottom: box.bottom });
      const named = new Set([...region.querySelectorAll('[data-testid^="compare-"][data-testid$="-name"]')].map(node => node.dataset.testid));
      return { columns, heads, named: [...named].sort(), text: region.innerText };
    }, { ids: order, fields });

    assert.deepEqual(read.named, order.map(id => `compare-${id}-name`).sort(), `${what}: the two that were asked for`);
    for (const { id, field, found, text, belongs, cut } of read.columns.flat()) {
      const label = `${what}: ${field} of ${id}`;
      assert.equal(found, 1, `${label} is shown once`);
      assert.ok(belongs, `${label} stands in the column of its own supplier`);
      assert.ok(!cut, `${label} is cut off`);
      const own = pair.find(supplier => supplier.id === id);
      // Nothing may stand beside a value, such as "highest".
      if (field === "minimum") {
        assert.deepEqual(numbers(text), [own.sar], label);
        assert.match(flat(plain(text)), lang === "ar" ? /^[\d,.]+ر\.س\.$/ : /^SAR[\d,.]+$/, label);
      } else if (field === "rating") {
        assert.deepEqual(numbers(text), [own.rating], label);
        assert.match(flat(plain(text)), /^[\d.]+$/, label);
      } else if (field === "products") {
        assert.equal(flat(text), flat(own.products.map(product => product[lang]).join("") || noProducts[lang]), label);
      } else assert.equal(flat(text), flat(own[field][lang]), label);
    }
    // The first of the address is read first: on the right in Arabic, on the left in English.
    const [first, second] = read.heads;
    assert.ok(Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top) > 1, what + ": the names stand side by side");
    assert.ok(lang === "ar" ? first.left >= second.right - 1 : first.right <= second.left + 1, what + ": the columns are in the order of the address");
    // No ranking: the two values of a row look the same, and beside the values there are only the names of the rows.
    for (const [n, field] of fields.entries()) {
      if (field === "products" && pair.some(({ products }) => !products.length)) continue;
      assert.equal(read.columns[0][n].look, read.columns[1][n].look, `${what}: ${field} marks one supplier`);
    }
    let rest = flat(read.text);
    for (const piece of [...read.columns.flat().map(({ text }) => text), ...rowNames[lang]].map(flat).sort((a, b) => b.length - a.length)) {
      assert.ok(rest.includes(piece), `${what}: "${piece}" is missing`);
      rest = rest.replace(piece, "");
    }
    // The corner of the table may be named for a screen reader.
    assert.ok(["", flat(corner[lang])].includes(rest), `${what}: "${rest}" is neither a value nor the name of a row`);
    await expect(page.locator('main a[href^="tel:"], main a[href^="mailto:"]')).toHaveCount(0);
    await holdsNoMore(page, what);
    return read.columns;
  }

  /** What Chrome itself tells a screen reader. Playwright's roles come from the tags, so they would not see that a table
   * laid out as a grid has stopped being one. `columns` is what compares() read. */
  async function readAsTable(page, columns, lang, what) {
    const session = await page.context().newCDPSession(page);
    const { nodes } = await session.send("Accessibility.getFullAXTree");
    await session.detach();
    const byId = new Map(nodes.map(node => [node.nodeId, node]));
    const below = node => (node.childIds ?? []).map(id => byId.get(id)).filter(Boolean).flatMap(child => [child, ...below(child)]);
    const is = (node, ...roles) => !node.ignored && roles.includes(node.role?.value);
    const says = node => flat([node, ...below(node)].filter(item => is(item, "StaticText")).map(item => item.name?.value ?? "").join(""));
    const tables = nodes.filter(node => is(node, "table"));
    assert.equal(tables.length, 1, what + ": one table");
    const rows = below(tables[0]).filter(node => is(node, "row")).map(row => ({
      heads: below(row).filter(node => is(node, "columnheader")).map(says), name: below(row).filter(node => is(node, "rowheader")).map(says),
      cells: below(row).filter(node => is(node, "cell", "gridcell")).map(says) }));
    assert.deepEqual(rows[0].heads.filter(text => text !== flat(corner[lang])), columns.map(column => flat(column[0].text)), what + ": the names head the columns");
    assert.deepEqual(rows.slice(1).map(({ name, cells }) => ({ name, cells })),
      rowNames[lang].map((name, n) => ({ name: [flat(name)], cells: columns.map(column => flat(column[n + 1].text)) })), what + ": each row has its name and one value for each supplier");
  }
  async function accessible(page, what) {
    const { violations } = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    assert.deepEqual(violations.map(({ id, nodes }) => [id, nodes[0].html.slice(0, 160)]), [], what);
  }

  /** The choice is refused: no comparison, a message and a way back. No supplier is named, also not one that could be
   * chosen. Answers the message, and everything the person reads. */
  async function rejects(page, what) {
    await expect(problem(page), what).toBeVisible({ timeout: 20_000 });
    await expect(problem(page), what).toHaveText(/\S/);
    await expect(result(page), what).toHaveCount(0);
    await expect(page.getByTestId("compare-back"), what).toBeVisible();
    // tooMuch() lets two listed suppliers through, so the refusal is read once more against every word.
    const never = [...secrets, ...foreignTo([])].filter(word => !asked(page.url()).some(id => id.includes(word)));
    for (const text of [await page.content(), await sent(page, here(page))])
      assert.deepEqual(holds(text, never), [], `${what}: the page data names a supplier`);
    await holdsNoMore(page, what);
    return { message: await problem(page).innerText(), whole: await page.locator("main").innerText() };
  }

  /** The page is closed to this person, and neither it nor the server's answer names any supplier. */
  async function refused(page, what, reason) {
    await expect(page.locator('main [role="alert"]').filter({ hasText: reason }), what).toBeVisible({ timeout: 30_000 });
    for (const id of ["compare-result", "compare-problem", "compare-bar", "compare-open", "compare-clear", "apply-filters"])
      await expect(page.getByTestId(id), what).toHaveCount(0);
    for (const text of [await page.content(), await sent(page, here(page))])
      assert.deepEqual(holds(text, [...secrets, ...all.flatMap(words)]), [], what);
    await holdsNoMore(page, what);
  }

  /** Exactly these suppliers, in the order of the page. Any other test id that starts with "supplier-" counts as one. */
  async function lists(page, suppliers, what) {
    await expect(async () => {
      const found = await page.locator('[data-testid^="supplier-"]').evaluateAll(nodes => nodes.map(node => node.dataset.testid));
      assert.deepEqual(found.filter(id => !["supplier-count", "supplier-empty"].includes(id)), suppliers.map(({ id }) => "supplier-" + id), what);
      if (!suppliers.length) assert.ok(await page.getByTestId("apply-filters").isVisible(), what + ": the page is there");
    }).toPass({ timeout: 20_000 });
  }
  const card = (page, { id }) => page.getByTestId("supplier-" + id);
  /** The label a person presses, in the card of its supplier, and the tick box in it. */
  const choice = (page, supplier) => card(page, supplier).locator(`label[data-testid="compare-choose-${supplier.id}"]`);
  const box = (page, supplier) => choice(page, supplier).locator("input[type=checkbox]");
  const view = (page, { id }) => page.getByTestId("open-" + id);
  const bar = page => page.getByTestId("compare-bar");
  const opener = page => page.getByTestId("compare-open");
  const clearer = page => page.getByTestId("compare-clear");

  /** The bar names each of these, also on a phone and also when the filter hides them. On a phone a long name may end in
   * "…", but its whole text stays in the bar, and it may not push the other name out. */
  async function named(page, suppliers, what) {
    const { lang } = people.get(page);
    const phone = page.viewportSize().width <= 760;
    await expect(async () => {
      for (const supplier of suppliers) {
        const label = `${what}: the bar names ${supplier.id}`;
        const read = await bar(page).evaluate((bar, name) => {
          const node = [...bar.querySelectorAll("*")].filter(item => item.textContent.trim() === name).at(-1);
          if (!node?.checkVisibility()) return null;
          const range = document.createRange();
          range.selectNodeContents(node);
          // What is left after every box around the name has cut it, and the screen.
          let [left, right, top, bottom] = [0, document.documentElement.clientWidth, -Infinity, Infinity];
          let cut = false;
          for (let item = node; item !== bar.parentElement; item = item.parentElement) {
            const { display, overflowX, overflowY } = getComputedStyle(item);
            if (display === "inline" || (overflowX === "visible" && overflowY === "visible")) continue;
            const box = item.getBoundingClientRect();
            [left, right, top, bottom] = [Math.max(left, box.left), Math.min(right, box.right), Math.max(top, box.top), Math.min(bottom, box.bottom)];
            if (item === node && item.scrollWidth > item.clientWidth + 1) cut = true;
          }
          const lines = [...range.getClientRects()];
          return { cut: cut || lines.some(line => line.left < left - 1 || line.right > right + 1 || line.top < top - 4 || line.bottom > bottom + 4),
            shown: Math.max(0, ...lines.map(line => Math.min(line.bottom, bottom) - Math.max(line.top, top) > 8 ? Math.min(line.right, right) - Math.max(line.left, left) : 0)) };
        }, supplier.name[lang]);
        assert.ok(read, label + " with its whole text");
        // About three letters and the "…".
        assert.ok(read.shown >= 40, label + " where a person sees it");
        if (!phone || !long.includes(supplier)) assert.ok(!read.cut, label + " without cutting it");
      }
    }).toPass({ timeout: 5_000 });
  }

  /** Exactly these are ticked, also when the list does not show them: then the bar still counts them. With two, every
   * other box is really off. An aria-disabled box would still take the keyboard. */
  async function ticked(page, suppliers, listed, what) {
    for (const supplier of listed) {
      const label = `${what}: ${supplier.id}`;
      await expect(box(page, supplier), label).toBeChecked({ checked: suppliers.includes(supplier) });
      await expect(box(page, supplier), label).toHaveJSProperty("disabled", suppliers.length === 2 && !suppliers.includes(supplier));
    }
    if (suppliers.length) {
      await expect(bar(page), what + ": the bar").toBeVisible();
      await expect(clearer(page), what + ": the way to clear the choice").toBeVisible();
      await expect(async () => assert.equal(numbers(await bar(page).innerText())[0], suppliers.length, what + ": the bar says how many")).toPass({ timeout: 5_000 });
      await named(page, suppliers, what);
    } else await expect(bar(page), what + ": no bar without a choice").toHaveCount(0);
    if (suppliers.length === 2) await expect(opener(page), what).toBeEnabled();
  }
  /** The same, and the address says it: nothing but the address may carry the choice. */
  async function chosen(page, suppliers, listed, what) {
    await expect(page, what + ": the choice is in the address").toHaveURL(url =>
      url.searchParams.getAll(chosenKey).sort().join() === suppliers.map(({ id }) => id).sort().join() && !url.searchParams.has("compare"));
    await ticked(page, suppliers, listed, what);
  }
  async function choose(page, supplier) {
    await choice(page, supplier).click();
    await expect(box(page, supplier), supplier.id + " is chosen").toBeChecked();
  }
  /** Sends the filter by its own form. An empty value takes that part away. */
  async function filterBy(page, min, max, what) {
    await page.locator("#supplier-min").fill(min);
    await page.locator("#supplier-max").fill(max);
    await page.getByTestId("apply-filters").click();
    await expect(page, what).toHaveURL(url => (url.searchParams.get("min") ?? "") === min && (url.searchParams.get("max") ?? "") === max);
  }

  /** A point of the target, 3 px inside the side that is named. It has to belong to the target. */
  async function point(target, side, what) {
    await target.scrollIntoViewIfNeeded();
    const { x, y, own } = await target.evaluate((node, side) => {
      if (!node.closest('[data-testid="compare-bar"]')) node.scrollIntoView({ block: "center", behavior: "instant" });
      const { left, right, top, bottom } = node.getBoundingClientRect();
      const x = side === "left" ? left + 3 : side === "right" ? right - 3 : (left + right) / 2;
      const y = side === "top" ? top + 3 : side === "bottom" ? bottom - 3 : (top + bottom) / 2;
      return { x, y, own: node.contains(document.elementFromPoint(x, y)) };
    }, side);
    assert.ok(own, `${what}: something else is at the ${side} of the target`);
    return [x, y];
  }
  const sides = ["middle", "left", "right", "top", "bottom"];
  const tap = async (page, target, side, what) => page.touchscreen.tap(...await point(target, side, what));

  /** The choice as a picture, with the pointer away from it. */
  async function looks(page, supplier) {
    await page.mouse.move(0, 0);
    const clip = await choice(page, supplier).evaluate(node => {
      node.scrollIntoView({ block: "center", behavior: "instant" });
      const { x, y, width, height } = node.getBoundingClientRect();
      return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
    });
    return picture(page, clip);
  }
  // Enough of the picture has to change for a person to see it: 1.5 to 1 on 30 points.
  const looksDifferent = async (one, two) => await differing(one, two, 1.5) >= 30;

  /** Another window comes in between. The session is checked, and the page is empty meanwhile. */
  async function switchWindows(page, what) {
    const during = await page.evaluate(() => {
      window.dispatchEvent(new Event("focus"));
      return document.querySelectorAll('main [data-testid^="compare-"]').length;
    });
    assert.equal(during, 0, what + ": the page stays while the session is checked");
  }

  /** What the keyboard is on: the nearest test id, else the id. "out" is outside the page. */
  const where = page => page.evaluate(() => {
    const node = document.activeElement;
    if (!node || node === document.body) return "out";
    return node.closest("[data-testid]")?.dataset.testid ?? (node.id || node.outerHTML.slice(0, 80));
  });
  /** The control with the keyboard is on the screen, nothing covers it, and a person can see that the keyboard is there.
   * That is measured in the picture itself, so it does not matter how the page draws it. */
  async function focusSeen(page, what) {
    await expect(async () => {
      const wrong = await page.evaluate(() => {
        const node = document.activeElement;
        if (!node || node === document.body) return ["the keyboard is nowhere"];
        const seen = node.matches("[type=checkbox]") ? node.closest("label") ?? node : node;
        const { left, right, top, bottom } = seen.getBoundingClientRect();
        const name = node.outerHTML.slice(0, 120);
        const middle = [(left + right) / 2, (top + bottom) / 2];
        const covered = [middle, [left + 3, middle[1]], [right - 3, middle[1]], [middle[0], top + 3], [middle[0], bottom - 3]].some(([x, y]) => {
          const hit = document.elementFromPoint(x, y);
          return hit && !seen.contains(hit) && !hit.contains(seen);
        });
        return [...(top >= -1 && bottom <= innerHeight + 1 ? [] : ["off the screen: " + name]), ...(covered ? ["covered: " + name] : [])];
      });
      assert.deepEqual(wrong, [], what);
    }).toPass({ timeout: 3_000 });
    const clip = await page.evaluate(() => {
      const node = document.activeElement;
      const { left, right, top, bottom } = (node.matches("[type=checkbox]") ? node.closest("label") ?? node : node).getBoundingClientRect();
      const [x, y] = [Math.max(0, Math.floor(left) - 8), Math.max(0, Math.floor(top) - 8)];
      return { x, y, width: Math.min(document.documentElement.clientWidth, Math.ceil(right) + 8) - x, height: Math.min(innerHeight, Math.ceil(bottom) + 8) - y };
    });
    const focused = await picture(page, clip);
    const node = await page.evaluateHandle(() => {
      const held = document.activeElement;
      held.blur();
      return held;
    });
    const without = await picture(page, clip);
    await node.evaluate(held => held.focus({ preventScroll: true }));
    await node.dispose();
    // 3 to 1 is what WCAG asks. A thin ring around the small tick mark alone has more than 100 points.
    assert.ok(await differing(focused, without, 3) >= 100, `${what}: nobody sees that the keyboard is on ${await where(page)}`);
  }
  /** Presses the key until the keyboard is on a stop that `ends` accepts, or outside the page. Every stop has to be seen. */
  async function walk(page, key, ends, what) {
    const stops = [];
    for (let n = 0; n < 80; n++) {
      await page.keyboard.press(key);
      const stop = await where(page);
      stops.push(stop);
      if (stop === "out") return stops;
      await focusSeen(page, what);
      if (ends(stop)) return stops;
    }
    assert.fail(what + ": the keyboard never gets there");
  }
  async function go(page, key, id, what) {
    const stops = await walk(page, key, stop => stop === id, what);
    assert.equal(stops.at(-1), id, `${what}: the keyboard leaves the page before ${id}`);
  }
  /** Space on the tick box that has the keyboard. The keyboard stays there, and stays visible. */
  async function space(page, supplier, after, listed, what) {
    await page.keyboard.press("Space");
    await chosen(page, after, listed, what);
    await expect(box(page, supplier), what + ": the keyboard stays on the box").toBeFocused();
    await focusSeen(page, what);
  }

  async function fits(page, what) {
    const { width } = page.viewportSize();
    const layout = await page.evaluate(limit => {
      const controls = [...document.querySelectorAll("main :is(a, button, select, textarea, summary, [role=button]), main input:not([type=hidden])")]
        .filter(node => node.checkVisibility());
      const html = node => node.outerHTML.slice(0, 120);
      // The finger needs 44 px. With a mouse 24 px is what WCAG asks. Counted is what a press really lands on: the control,
      // or a label of it, wherever that label stands.
      const least = limit <= 760 ? 44 : 24;
      const top = scrollY;
      const small = controls.filter(node => {
        const parts = [node, ...(node.labels ?? [])];
        return !parts.some(part => {
          part.scrollIntoView({ block: "center", behavior: "instant" });
          const box = part.getBoundingClientRect();
          const [x, y, reach] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2, least / 2 - 1];
          return box.width >= least - 0.5 && box.height >= least - 0.5
            && [[0, 0], [reach, 0], [-reach, 0], [0, reach], [0, -reach]].every(([dx, dy]) => {
              const hit = document.elementFromPoint(x + dx, y + dy);
              return parts.some(item => item.contains(hit));
            });
        });
      }).map(html);
      scrollTo({ top, behavior: "instant" });
      // Text that does not fit its own box, or is cut there. What is there for a screen reader only is one pixel wide.
      const cut = [...document.querySelectorAll("main :is(h1, h2, p, th, td, li, a, button, label, span)")].filter(node => {
        const { display, overflowX, overflowY, textOverflow, webkitLineClamp } = getComputedStyle(node);
        // On a phone a long name in the bar may end in "…". named() looks after that.
        if (limit <= 760 && node.closest('[data-testid="compare-bar"]') && (textOverflow === "ellipsis" || webkitLineClamp !== "none")) return false;
        // The products in a card end after three lines on purpose. vendor-suppliers.mjs looks after that.
        const preview = webkitLineClamp === "3" && node.matches('[data-testid^="supplier-"] > p');
        return node.checkVisibility() && display !== "inline" && node.clientWidth > 1 && (node.scrollWidth > node.clientWidth + 1
          || (!preview && (overflowX !== "visible" || overflowY !== "visible") && node.scrollHeight > node.clientHeight + 1));
      }).map(html);
      // The name of a row breaks only where there is no room for it, never inside a word.
      const broken = [...document.querySelectorAll('[data-testid="compare-result"] tbody th')].filter(node => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getClientRects().length > node.textContent.trim().split(/\s+/).length;
      }).map(node => node.textContent);
      return {
        cut, broken, small, wide: document.documentElement.scrollWidth > limit,
        outside: controls.filter(node => node.getBoundingClientRect().left < 0 || node.getBoundingClientRect().right > limit).map(html),
      };
    }, width);
    assert.deepEqual(layout, { cut: [], broken: [], small: [], wide: false, outside: [] }, what);
  }
  /** The choice and "View products" share a line of the card and do not overlap. */
  async function beside(page, supplier, what) {
    const [one, two] = await Promise.all([choice(page, supplier), view(page, supplier)].map(item => item.boundingBox()));
    assert.ok(Math.min(one.y + one.height, two.y + two.height) - Math.max(one.y, two.y) > Math.min(one.height, two.height) / 2, `${what}: ${supplier.id} has them on two lines`);
    assert.ok(one.x + one.width <= two.x + 1 || two.x + two.width <= one.x + 1, `${what}: ${supplier.id} has them on top of each other`);
  }

  async function together(...journeys) {
    const failures = (await Promise.allSettled(journeys)).filter(({ status }) => status === "rejected").map(({ reason }) => reason);
    if (failures.length) throw failures.length === 1 ? failures[0] : new AggregateError(failures, "Several journeys failed");
  }

  const part = process.env.SOUQAK_PART;
  assert.ok([undefined, "1", "2"].includes(part), "SOUQAK_PART is 1, 2 or not set");
  try {
    // Everyone signs in first, so that nothing but looking happens between the two readings of the records.
    const arabic = await visitor("ar", phoneSize);
    const english = await visitor("en", computerSize);
    const wrong = await visitor("en", phoneSize);
    const back = await visitor("ar", computerSize);
    if (part !== "2") await signedOut(arabic);
    await together(...[...(part === "2" ? [arabic] : []), english, wrong, back].map(async ({ page }) => {
      await open(page, listAddress("test-one"));
      await signIn(page, chooser);
      await lists(page, four, "after signing in");
    }));

    if (part !== "2") {
      const before = await records();
      await together(
        values(arabic).then(() => controls(arabic)).then(() => taps(arabic)).then(() => filters(arabic, phoneSize)).then(() => filters(arabic, computerSize)),
        values(english).then(() => controls(english)).then(() => filters(english, phoneSize)).then(() => filters(english, computerSize)).then(() => byKeyboard(english)),
        wrongChoices(wrong).then(() => windows(wrong)).then(() => taps(wrong)),
        chooseAndReturn(back).then(() => byKeyboard(back)),
      );
      assert.deepEqual(changed(before, await records()), [], "comparing changed a record");
      // The same reading does see a change, so the line above means something.
      await unlist(quartz);
      assert.deepEqual(changed(before, await records()), ["directory.profiles"], "the records show an unlisting");
      await list(quartz);
      step("no record outside the sign-in tables changed while suppliers were chosen, compared and refused");
    }

    if (part !== "1") {
      await together(fromTheAddress("ar", phoneSize), fromTheAddress("en", computerSize));
      await unlistedMeanwhile(back);
      await emptyDirectory(back, wrong);
      for (const supplier of long) await list(supplier);
      await together(longNames(arabic), longNames(english));
      for (const supplier of long) await unlist(supplier);
      await together(withoutRights(), ofAnotherStore());
    }
    for (const { page, problems } of people.values()) {
      await heardNoMore(page, "at the end");
      assert.deepEqual(problems, []);
    }
  } finally {
    await browser.close();
  }

  async function signedOut({ page }) {
    const path = compareAddress([amber.id, slate.id]);
    assert.deepEqual(holds(await sent(page, path), [...secrets, ...all.flatMap(words)]), [], "a signed-out answer names a supplier");
    await open(page, path);
    await expect(page).toHaveURL(url => {
      const next = new URL(url.searchParams.get("next") ?? "/", origin);
      return url.pathname === "/sign-in" && next.pathname === "/vendor/home" && next.searchParams.get("store") === "test-one"
        && next.searchParams.getAll("compare").join() === [amber.id, slate.id].join();
    });
    await signIn(page, chooser);
    assert.deepEqual(asked(page.url()), [amber.id, slate.id]);
    await compares(page, [amber, slate], "ar", "after signing in");
    step("signed out, the address asks for sign-in and then opens the same comparison");
  }

  /** A browser that has never seen this app gets the address of a list. So nothing but the address can hold the choice. */
  async function fromTheAddress(lang, screen) {
    const { page } = await visitor(lang, screen);
    const what = lang + ", in a new browser";
    // Leaves slate out, although it is chosen.
    const filter = [["min", "900"], ["max", "1300"]];
    const path = chooseAddress([amber, slate], filter);
    assert.deepEqual(holds(await sent(page, path), [...secrets, ...all.flatMap(words)]), [], what + ": a signed-out answer names a supplier");
    await open(page, path);
    await expect(page, what).toHaveURL(url => {
      const next = new URL(url.searchParams.get("next") ?? "/", origin);
      return url.pathname === "/sign-in" && next.pathname === "/vendor/home" && filter.every(([name, value]) => next.searchParams.get(name) === value)
        && next.searchParams.getAll(chosenKey).sort().join() === [amber.id, slate.id].join();
    });
    await signIn(page, newcomer);
    await lists(page, [quartz, amber], what);
    await chosen(page, [amber, slate], [quartz, amber], what);
    await holdsNoMore(page, what);
    await opener(page).click();
    await compares(page, [amber, slate], lang, what);
    // Without a store the page finds the only one of this person, and goes there.
    await open(page, `/vendor/home?tab=suppliers&${chosenKey}=${amber.id}&${chosenKey}=${slate.id}`);
    await expect(page).toHaveURL(url => url.searchParams.get("store") === "test-one");
    await lists(page, four, what + ", without a store");
    await chosen(page, [amber, slate], four, what + ", without a store");
    // An address without a choice has none, whatever was chosen before.
    await open(page, listAddress("test-one"));
    await lists(page, four, what + ", without a choice");
    await chosen(page, [], four, what + ", without a choice");
    await holdsNoMore(page, what);
    step(`${what}: the address alone brings back the filter and the choice, also through signing in`);
  }

  async function values({ page, lang, size }) {
    for (const screen of [size, size === phoneSize ? computerSize : phoneSize]) {
      await page.setViewportSize(screen);
      const read = new Map();
      for (const pair of [[amber, slate], [slate, amber], [linen, amber], [amber, quartz]]) {
        const names = pair.map(({ id }) => id).join(" and ");
        const what = `${lang} ${screen.width}: ${names}`;
        await open(page, compareAddress(pair.map(({ id }) => id)));
        await expect(page.locator(`main > [lang=${lang}]`)).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
        const columns = await compares(page, pair, lang, what);
        await fits(page, what);
        await readAsTable(page, columns, lang, what);
        read.set(names, columns);
        if (pair.includes(amber) && pair.includes(slate)) await shot(page, `compare-${lang}-${screen.width}-${pair[0].id}-first`);
      }
      // Swapped, the values change places and the look of the places does not. A look that moves with a supplier ranks it.
      const dress = columns => columns.map(column => column.map(({ look, lines }) => ({ look, lines })));
      assert.deepEqual(dress(read.get(`${slate.id} and ${amber.id}`)), dress(read.get(`${amber.id} and ${slate.id}`)), `${lang} ${screen.width}: the look follows a supplier`);
      step(`${lang} at ${screen.width}: every value stands in the column of its own supplier, also with the two swapped, and neither stands out`);
    }
    await page.setViewportSize(size);
  }

  async function wrongChoices({ page, lang }) {
    const readings = new Map();
    for (const [what, ids] of [
      ["one supplier", [amber.id]],
      ["three suppliers", [amber.id, slate.id, linen.id]],
      ["the same supplier twice", [amber.id, amber.id]],
      ["the same supplier twice and another", [amber.id, amber.id, slate.id]],
      ["an unlisted supplier", [amber.id, unlisted.id]],
      ["an unlisted supplier first", [unlisted.id, amber.id]],
      ["a supplier with a closed store", [amber.id, closed.id]],
      ["an unknown supplier", [amber.id, unknownId]],
      ["two suppliers that nobody may see", [unlisted.id, closed.id]],
      ["the store behind a supplier", [amber.id, storeOf(slate)]],
      ["nothing", [""]],
      ["one supplier and nothing", [amber.id, ""]],
      ["capital letters", [amber.id, slate.id.toUpperCase()]],
      ["two in one value", [`${amber.id},${slate.id}`]],
      ["a path", [amber.id, "../" + slate.id]],
      ["a property of every object", [amber.id, "constructor"]],
      ["markup", [amber.id, '"><i id="ven028-injected"></i>']],
      ["a very long value", [amber.id, "a".repeat(2_000)]],
    ]) {
      await open(page, compareAddress(ids));
      const { message, whole } = await rejects(page, what);
      readings.set(what, { message, whole: ids.filter(Boolean).reduce((rest, id) => rest.replaceAll(id, "ID"), whole) });
      await expect(page.locator("#ven028-injected")).toHaveCount(0);
      if (what === "an unlisted supplier") {
        await fits(page, what);
        await shot(page, "compare-unlisted");
      }
    }
    assert.equal(new Set([...readings.values()].map(({ message }) => message)).size, 1, "every refusal says the same");
    // Otherwise the page tells that a supplier exists although it is not listed.
    for (const what of ["an unlisted supplier", "a supplier with a closed store"])
      assert.equal(readings.get(what).whole, readings.get("an unknown supplier").whole, `${what} reads like an unknown one`);
    await open(page, compareAddress([amber.id, slate.id]));
    await compares(page, [amber, slate], lang, "after the wrong choices");
    step("one, three, twice the same, unlisted, unknown and malformed choices get one and the same message");

    // The same kind of values as the choice of a list. What nobody may see is not counted and takes no place.
    for (const [what, ids, left] of [
      ["the same one twice", [amber.id, amber.id], [amber]],
      ["an unlisted one", [unlisted.id, amber.id], [amber]],
      ["an unlisted one before two", [unlisted.id, amber.id, slate.id], [amber, slate]],
      ["a closed one and an unknown one", [closed.id, unknownId], []],
      ["markup", ['"><i id="ven028-injected"></i>', amber.id], [amber]],
    ]) {
      await open(page, listAddress("test-one", ids.map(id => [chosenKey, id])));
      await lists(page, four, "a list with " + what);
      await ticked(page, left, four, "a list with " + what);
      await expect(page.locator("#ven028-injected")).toHaveCount(0);
      await holdsNoMore(page, "a list with " + what);
    }
    // Which two of three stay is not decided. More than two may not.
    await open(page, chooseAddress([amber, slate, linen]));
    await lists(page, four, "a list with three chosen");
    const kept = [];
    for (const supplier of four) if (await box(page, supplier).isChecked()) kept.push(supplier);
    assert.ok(kept.length <= 2, "a list with three chosen: at most two stay");
    await ticked(page, kept, four, "a list with three chosen");
    step("a list with a repeated, unlisted, unknown or malformed choice counts only what this person may choose, and never more than two");
  }

  async function chooseAndReturn({ page }) {
    // Leaves linen out, and the order differs from the first order of the list.
    const filter = [["min", "800"], ["max", "1300"], ["sort", "minimum"]];
    const kept = [slate, quartz, amber];
    const filtered = async (pair, what) => {
      await expect(page).toHaveURL(url => url.searchParams.get("tab") === "suppliers" && !url.searchParams.has("supplier")
        && url.searchParams.get("store") === "test-one" && filter.every(([name, value]) => url.searchParams.get(name) === value));
      for (const [name, value] of filter) await expect(page.locator("#supplier-" + name)).toHaveValue(value);
      await lists(page, kept, what);
      if (pair) await chosen(page, pair, kept, what);
      await holdsNoMore(page, what);
    };
    await open(page, listAddress("test-one", filter));
    await filtered([], "the filtered list");
    await choose(page, amber);
    await chosen(page, [amber], kept, "one chosen");
    await choose(page, slate);
    await fits(page, "the list with two chosen");
    await shot(page, "compare-chosen");
    await filtered([amber, slate], "two chosen");
    await page.reload();
    await filtered([amber, slate], "two chosen, loaded again");
    await opener(page).click();
    await compares(page, [amber, slate], "ar", "the two chosen in the list");
    await page.getByTestId("compare-back").click();
    await filtered([amber, slate], "back by the page's own link");
    await page.goBack();
    await compares(page, [amber, slate], "ar", "the browser's Back to the comparison");
    await page.goBack();
    await filtered([amber, slate], "the browser's Back to the list");
    step("two chosen in a filtered list are compared, and a reload and both ways back keep the filter, the order and the choice");

    // List, comparison, one of the two suppliers, and the same way back.
    await opener(page).click();
    await compares(page, [amber, slate], "ar", "before one of them is opened");
    await page.getByTestId(`compare-${slate.id}-name`).locator("xpath=descendant-or-self::a | ancestor::a").click();
    await expect(page.getByTestId("profile")).toContainText(slate.name.ar);
    await page.getByTestId("back").click();
    await compares(page, [amber, slate], "ar", "back from one of them");
    await page.getByTestId("compare-back").click();
    await filtered([amber, slate], "the list after one of them was opened");
    step("a supplier opened from the comparison leads back to it, and from there to the list with the choice");

    // Quartz cannot be chosen now, but its products can still be seen.
    for (const back of [() => page.getByTestId("back").click(), () => page.goBack()]) {
      await expect(view(page, quartz)).toHaveAccessibleName(new RegExp(quartz.name.ar));
      await view(page, quartz).click();
      await expect(page.getByTestId("profile")).toContainText(quartz.name.ar);
      await holdsNoMore(page, "a third supplier");
      await back();
      await filtered([amber, slate], "back from a third supplier");
    }
    step("with two chosen a third supplier still opens, and both ways back keep the filter and the choice");

    await open(page, compareAddress([amber.id, unlisted.id], "test-one", filter));
    await rejects(page, "refused with a filter");
    await page.getByTestId("compare-back").click();
    await filtered(null, "back from a refused choice");

    // One alone: the button is not there or off, or the page says what is wrong. Three cannot be chosen: see controls().
    await open(page, chooseAddress([amber], filter));
    await filtered([amber], "one chosen in the list");
    if (await opener(page).isVisible() && await opener(page).isEnabled()) {
      await opener(page).click();
      await rejects(page, "one chosen in the list");
    }
    step("one chosen in the list is not compared");
  }

  /** The list of an address that carries no choice. */
  async function freshList(page, listed, what) {
    await open(page, listAddress("test-one"));
    await lists(page, listed, what);
    await chosen(page, [], listed, what);
  }

  /** With the pointer, on the visitor's own screen. */
  async function controls({ page, lang, size }) {
    const what = `${lang} at ${size.width}`;
    await freshList(page, four, what);
    for (const supplier of four) {
      // The boxes are told apart by the supplier, as the links beside them are. Whoever speaks to the page says what stands there.
      await expect(box(page, supplier), what).toHaveAccessibleName(new RegExp(supplier.name[lang]));
      await expect(box(page, supplier), what).toHaveAccessibleName(new RegExp((await choice(page, supplier).innerText()).trim()));
      await beside(page, supplier, what);
    }
    const empty = await looks(page, amber);
    await choose(page, amber);
    await chosen(page, [amber], four, what + ", one chosen");
    assert.ok(await looksDifferent(empty, await looks(page, amber)), what + ": a chosen supplier looks as before");
    const usable = new Map();
    for (const supplier of [linen, quartz]) usable.set(supplier, await looks(page, supplier));
    await choose(page, slate);
    await chosen(page, [amber, slate], four, what + ", two chosen");
    for (const supplier of [linen, quartz]) {
      assert.ok(await looksDifferent(usable.get(supplier), await looks(page, supplier)), `${what}: ${supplier.id} looks as if it could be chosen`);
      for (const side of sides) await page.mouse.click(...await point(choice(page, supplier), side, what));
      await chosen(page, [amber, slate], four, `${what}, ${supplier.id} was pressed although it is off`);
      await beside(page, supplier, what);
    }
    await fits(page, what + ", two chosen");
    await shot(page, `compare-controls-${lang}-${size.width}`);
    // Each of the two in turn is taken back, and another one takes its place.
    for (const [gone, stays, next] of [[amber, slate, linen], [slate, amber, quartz]]) {
      await choice(page, gone).click();
      await chosen(page, [stays], four, `${what}, ${gone.id} taken back`);
      // The first pictures were taken with amber alone, as now.
      if (stays === amber) for (const supplier of [linen, quartz])
        assert.ok(!await looksDifferent(usable.get(supplier), await looks(page, supplier)), `${what}: ${supplier.id} does not look usable again`);
      await choose(page, next);
      await chosen(page, [stays, next], four, `${what}, ${next.id} in its place`);
      await choice(page, next).click();
      await choose(page, gone);
      await chosen(page, [amber, slate], four, `${what}, ${gone.id} again`);
    }
    await clearer(page).click();
    await chosen(page, [], four, what + ", cleared");
    await holdsNoMore(page, what);
    step(`${what}: with two chosen every other box is off and looks it, and taking back either one makes them usable again`);
  }

  /** Real touches, near the edge of each target, also while the bar is held at the top of the screen. */
  async function taps({ page, lang }) {
    const what = lang + ", by touch";
    await page.setViewportSize(phoneSize);
    await freshList(page, four, what);
    for (const [n, side] of sides.entries()) {
      await tap(page, choice(page, amber), side, what);
      await chosen(page, n % 2 ? [] : [amber], four, `${what}, on the ${side} of the choice`);
    }
    await tap(page, choice(page, slate), "right", what);
    await chosen(page, [amber, slate], four, what + ", two chosen");
    for (const side of sides) await tap(page, choice(page, linen), side, what);
    await chosen(page, [amber, slate], four, what + ", on a box that is off");
    // The neighbour of that box still works.
    await tap(page, view(page, linen), lang === "ar" ? "right" : "left", what);
    await expect(page.getByTestId("profile")).toContainText(linen.name[lang]);
    await tap(page, page.getByTestId("back"), "bottom", what);
    await lists(page, four, what + ", back from a supplier");
    await chosen(page, [amber, slate], four, what + ", back from a supplier");
    const held = async () => {
      await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
      const [top, first] = await Promise.all([bar(page), card(page, four[0])].map(item => item.evaluate(node => node.getBoundingClientRect().top)));
      assert.ok(top >= 0 && first < top, what + ": the bar stays at the top while the list scrolls");
    };
    await held();
    await tap(page, opener(page), "bottom", what);
    await compares(page, [amber, slate], lang, what);
    await tap(page, page.getByTestId("compare-back"), "top", what);
    await lists(page, four, what + ", back from the comparison");
    await chosen(page, [amber, slate], four, what + ", back from the comparison");
    await held();
    await tap(page, clearer(page), "top", what);
    await chosen(page, [], four, what + ", cleared");
    step(`${what}: the whole of every target answers, also in the bar at the top of the screen, and a box that is off does not`);
  }

  /** A filter that hides what was chosen does not take it out of the choice, and nobody is stuck with it. */
  async function filters({ page, lang }, screen) {
    const what = `${lang} at ${screen.width}, filtered`;
    await page.setViewportSize(screen);
    await freshList(page, four, what);
    await choose(page, amber);
    await choose(page, slate);
    await filterBy(page, "990", "1000", what);
    for (const again of [false, true]) {
      if (again) await page.reload();
      await lists(page, [quartz], what + ", both hidden");
      await chosen(page, [amber, slate], [quartz], what + ", both hidden");
      await holdsNoMore(page, what + ", both hidden");
    }
    await fits(page, what + ", both hidden");
    await shot(page, `compare-hidden-${lang}-${screen.width}`);
    await opener(page).click();
    await compares(page, [amber, slate], lang, what + ", both hidden");
    await page.getByTestId("compare-back").click();
    await lists(page, [quartz], what + ", back");
    await chosen(page, [amber, slate], [quartz], what + ", back");

    // An amount that is no number shows no result either.
    for (const [min, max] of [["abc", ""], ["2000", "3000"]]) {
      await filterBy(page, min, max, what);
      await lists(page, [], `${what}, from "${min}"`);
      await chosen(page, [amber, slate], [], `${what}, from "${min}"`);
      await holdsNoMore(page, `${what}, from "${min}"`);
    }
    await expect(page.getByTestId("supplier-empty")).toBeVisible();
    await fits(page, what + ", no result");
    await shot(page, `compare-no-result-${lang}-${screen.width}`);
    await opener(page).click();
    await compares(page, [amber, slate], lang, what + ", no result");
    await page.getByTestId("compare-back").click();
    await lists(page, [], what + ", back to no result");
    await chosen(page, [amber, slate], [], what + ", back to no result");
    // Two controls clear something here. Their names say which.
    await expect(clearer(page)).toHaveAccessibleName(/\S/);
    await expect(clearer(page)).not.toHaveAccessibleName((await page.getByTestId("clear-filters").innerText()).trim());
    await page.reload();
    await lists(page, [], what + ", no result, loaded again");
    await go(page, "Tab", "compare-clear", what);
    await page.keyboard.press("Enter");
    await chosen(page, [], [], what + ", cleared by keyboard");
    // The bar goes and takes the button along. The keyboard may not be lost with it.
    await focusSeen(page, what + ", cleared by keyboard");
    await expect(page, what + ": clearing the choice keeps the filter").toHaveURL(url => url.searchParams.get("min") === "2000" && url.searchParams.get("max") === "3000");
    await expect(page.locator("#supplier-min")).toHaveValue("2000");
    await lists(page, [], what + ", cleared by keyboard");

    // One is hidden, one place is free.
    await open(page, chooseAddress([amber]));
    await lists(page, four, what + ", one chosen");
    await filterBy(page, "800", "1000", what);
    await lists(page, [quartz, slate], what + ", one hidden");
    await chosen(page, [amber], [quartz, slate], what + ", one hidden");
    await choose(page, quartz);
    await chosen(page, [amber, quartz], [quartz, slate], what + ", one hidden and one in the list");
    await holdsNoMore(page, what + ", one hidden and one in the list");
    await page.getByTestId("clear-filters").click();
    await expect(page).toHaveURL(url => !url.searchParams.get("min") && !url.searchParams.get("max"));
    await lists(page, four, what + ", without the filter");
    await chosen(page, [amber, quartz], four, what + ", without the filter");
    await holdsNoMore(page, what + ", without the filter");
    step(`${what}: chosen suppliers stay chosen when the filter hides them, can be compared and cleared, also without a result`);
  }

  async function byKeyboard({ page, lang, size }) {
    const isCard = stop => /^(compare-choose|open)-/.test(stop);
    const inBar = ["compare-clear", "compare-open"];
    // In a card the choice comes before the link. A box that is off is passed over.
    const stopsOf = pair => four.flatMap(({ id }) => [...(pair.length < 2 || pair.some(item => item.id === id) ? ["compare-choose-" + id] : []), "open-" + id]);
    const last = "open-" + four.at(-1).id;
    /** With nothing or with two chosen: all cards once forwards and once backwards, from the top of a page that was just opened. */
    async function bothWays(pair, what) {
      await open(page, chooseAddress(pair));
      await lists(page, four, what);
      await chosen(page, pair, four, what);
      const down = await walk(page, "Tab", stop => stop === last, what);
      assert.deepEqual(down.filter(isCard), stopsOf(pair), what + ": forwards");
      assert.deepEqual(down.filter(stop => inBar.includes(stop)).sort(), pair.length ? inBar : [], what + ": the bar comes before the cards");
      const wanted = stopsOf(pair).reverse().slice(1);
      const up = await walk(page, "Shift+Tab", stop => pair.length ? inBar.includes(stop) : stop === wanted.at(-1), what);
      assert.deepEqual(up.filter(isCard), wanted, what + ": backwards");
      if (pair.length) assert.equal(up.length, wanted.length + 1, what + ": the bar comes right before the cards");
    }
    for (const screen of [size, size === phoneSize ? computerSize : phoneSize]) {
      await page.setViewportSize(screen);
      const what = `${lang} at ${screen.width}, keyboard`;
      await bothWays([], what + ", nothing chosen");
      await bothWays([amber, slate], what + ", two chosen");

      await freshList(page, four, what);
      await go(page, "Tab", "compare-choose-" + amber.id, what);
      await space(page, amber, [amber], four, what);
      await go(page, "Tab", "compare-choose-" + slate.id, what);
      await space(page, slate, [amber, slate], four, what);
      // Either one can be taken back, and another one takes its place.
      await space(page, slate, [amber], four, what);
      await go(page, "Shift+Tab", "compare-choose-" + quartz.id, what);
      await space(page, quartz, [amber, quartz], four, what);
      await space(page, quartz, [amber], four, what);
      await go(page, "Tab", "compare-choose-" + slate.id, what);
      await space(page, slate, [amber, slate], four, what);
      await go(page, "Shift+Tab", "compare-choose-" + amber.id, what);
      await space(page, amber, [slate], four, what);
      await space(page, amber, [amber, slate], four, what);
      await go(page, "Shift+Tab", "compare-open", what);
      await shot(page, `compare-keyboard-${lang}-${screen.width}`);
      await page.keyboard.press("Enter");
      await compares(page, [amber, slate], lang, what);
      // The browser's Back returns to the control that opened the page: a supplier from the comparison, the comparison
      // from the bar, and a supplier from its card.
      const returned = async (control, where) => {
        await expect(control, `${what}, Back to ${where}`).toBeFocused({ timeout: 20_000 });
        await focusSeen(page, `${what}, Back to ${where}`);
        assert.equal(await page.evaluate(() => history.state?.souqakPlace), undefined, "only a notice keeps its place");
      };
      const name = page.getByTestId(`compare-${slate.id}-name`).locator("a");
      await go(page, "Tab", `compare-${slate.id}-name`, what);
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("profile")).toContainText(slate.name[lang]);
      await page.goBack();
      await returned(name, "the comparison");
      await compares(page, [amber, slate], lang, what + ", Back from a supplier");
      await page.goBack();
      await returned(opener(page), "the bar");
      await chosen(page, [amber, slate], four, what + ", Back from the comparison");
      await go(page, "Tab", "open-" + quartz.id, what);
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("profile")).toContainText(quartz.name[lang]);
      await page.goBack();
      await returned(view(page, quartz), "the card");
      await chosen(page, [amber, slate], four, what + ", Back from a card");
      await go(page, "Shift+Tab", "compare-open", what);
      await page.keyboard.press("Enter");
      await compares(page, [amber, slate], lang, what);
      // Where the keyboard starts on a new page is not decided. It gets everywhere, and is seen.
      await go(page, "Tab", "compare-back", what);
      await page.keyboard.press("Enter");
      await lists(page, four, what + ", back");
      await chosen(page, [amber, slate], four, what + ", back");
      await go(page, "Tab", "compare-clear", what);
      await page.keyboard.press("Enter");
      await chosen(page, [], four, what + ", cleared");
      await focusSeen(page, what + ", cleared");
      step(`${what}: every control in its order both ways, choose, take back, compare, return, Back and clear, and the focus is always seen`);
    }
    await page.setViewportSize(size);
  }

  /** The keyboard goes backwards to something that lies behind the bar. The browser counts that as on the screen, so
   * without room for the bar it does not scroll. */
  async function behindTheBar(page, listed, pair, what) {
    await open(page, chooseAddress(pair));
    await lists(page, listed, what);
    await chosen(page, pair, listed, what);
    // Room to scroll, as with more suppliers.
    await page.evaluate(() => { document.body.style.paddingBottom = "1500px"; });
    for (const [from, to] of [["compare-choose-" + longTwo.id, "open-" + linen.id], ["open-" + longTwo.id, "compare-choose-" + longTwo.id], ["open-" + amber.id, "open-" + quartz.id]]) {
      await go(page, "Tab", from, what);
      const behind = await page.getByTestId(to).evaluate(node => {
        const bar = document.querySelector('[data-testid="compare-bar"]');
        const middle = item => { const { top, bottom } = item.getBoundingClientRect(); return (top + bottom) / 2; };
        // Twice, because the bar moves until it is held.
        for (let n = 0; n < 2; n++) scrollBy({ top: middle(node) - middle(bar), behavior: "instant" });
        const { left, right } = node.getBoundingClientRect();
        return bar.contains(document.elementFromPoint((left + right) / 2, middle(node)));
      });
      assert.ok(behind, `${what}: the bar does not stay at the top over ${to}`);
      await page.keyboard.press("Shift+Tab");
      assert.equal(await where(page), to, what);
      await focusSeen(page, `${what}, backwards behind the bar`);
    }
  }

  async function windows({ page, lang }) {
    await freshList(page, four, "before another window");
    await choose(page, amber);
    await switchWindows(page, "one chosen");
    await chosen(page, [amber], four, "one chosen, after another window");
    await choose(page, slate);
    await switchWindows(page, "two chosen");
    await chosen(page, [amber, slate], four, "two chosen, after another window");
    await expect(box(page, slate), "the keyboard is where it was").toBeFocused();
    await choice(page, amber).click();
    await switchWindows(page, "one taken back");
    await chosen(page, [slate], four, "one taken back, after another window");
    await choose(page, amber);
    await opener(page).click();
    await compares(page, [amber, slate], lang, "chosen across windows");
    await switchWindows(page, "the comparison");
    await compares(page, [amber, slate], lang, "the comparison after another window");
    step("the choice and the comparison survive switching to another window");
  }

  async function longNames({ page, lang }) {
    const listed = [longOne, linen, longTwo, quartz, amber, slate];
    const sizes = async (what, look) => {
      for (const width of widths) {
        await page.setViewportSize({ width, height: width < 761 ? 844 : 900 });
        const label = `${what}, ${lang} at ${width}`;
        await look(label);
        await fits(page, label);
        if (![390, 1366].includes(width)) continue;
        await accessible(page, label);
        await shot(page, `compare-long-${what}-${lang}-${width}`);
      }
    };
    await freshList(page, listed, "long names");
    for (const supplier of long) await choose(page, supplier);
    await sizes("list", async label => {
      for (const supplier of long) await expect(card(page, supplier).locator("h2"), label).toHaveText(supplier.name[lang]);
      await chosen(page, long, listed, label);
    });
    await opener(page).click();
    await sizes("comparison", async label => readAsTable(page, await compares(page, long, lang, label), lang, label));
    await open(page, chooseAddress(long, [["min", "2000"], ["max", "3000"]]));
    await sizes("no-result", async label => {
      await lists(page, [], label);
      await chosen(page, long, [], label);
    });
    // A long name beside a short one, either way round, in the list and with both hidden.
    for (const [n, pair] of [[longOne, linen], [linen, longTwo]].entries()) for (const [more, shown] of [[[], listed], [[["min", "2000"], ["max", "3000"]], []]]) {
      await open(page, chooseAddress(pair, more));
      await sizes(`beside-short-${n + 1}-${shown.length ? "list" : "no-result"}`, async label => {
        await lists(page, shown, label);
        await chosen(page, pair, shown, label);
      });
    }
    await open(page, compareAddress([longOne.id, unlisted.id]));
    await sizes("refusal", label => rejects(page, label));
    step(`${lang}: long names fit the card, the bar and the comparison from 390 to 1366, and axe finds nothing`);
    for (const screen of [phoneSize, computerSize]) {
      await page.setViewportSize(screen);
      await behindTheBar(page, listed, long, `${lang} at ${screen.width}`);
    }
    await holdsNoMore(page, lang + ", long names");
    step(`${lang}: backwards the keyboard never stays behind the bar, on both screens`);
  }

  async function unlistedMeanwhile({ page }) {
    await page.setViewportSize(computerSize);
    await freshList(page, four, "before the unlisting");
    await choose(page, quartz);
    await choose(page, slate);
    await holdsNoMore(page, "before the unlisting");
    await unlist(quartz);
    await opener(page).click();
    await rejects(page, "unlisted between choosing and comparing");
    // It may not take one of the two places, now that nobody can untick it.
    const left = [linen, amber, slate];
    await page.getByTestId("compare-back").click();
    await lists(page, left, "back from the refusal");
    await ticked(page, [slate], left, "back from the refusal");
    await holdsNoMore(page, "back from the refusal");
    await open(page, chooseAddress([quartz, slate]));
    await lists(page, left, "the list without it");
    await ticked(page, [slate], left, "the list without it");
    await holdsNoMore(page, "the list without it");
    await choose(page, amber);
    await chosen(page, [amber, slate], left, "two others after the unlisting");
    await opener(page).click();
    await compares(page, [amber, slate], "ar", "two others after the unlisting");

    await list(quartz);
    await open(page, compareAddress([quartz.id, slate.id]));
    await compares(page, [quartz, slate], "ar", "listed again");
    await unlist(quartz);
    await page.reload();
    await rejects(page, "unlisted while it was compared");
    await list(quartz);
    step("a supplier unlisted between choosing and comparing, or during it, is refused, no longer named, and blocks no choice");
  }

  /** Nobody is listed any more. A comparison is refused in the same words as ever. */
  async function emptyDirectory(...visitors) {
    const usual = new Map();
    for (const { page } of visitors) {
      await open(page, compareAddress([amber.id, unknownId]));
      usual.set(page, await rejects(page, "before the directory is empty"));
    }
    for (const supplier of four) await unlist(supplier);
    for (const { page, lang } of visitors) {
      await open(page, compareAddress([amber.id, slate.id]));
      assert.deepEqual(await rejects(page, "an empty directory"), usual.get(page), lang + ": an empty directory gets other words");
      await fits(page, lang + ", an empty directory");
      await open(page, chooseAddress([amber, slate]));
      await expect(page.locator("main h1")).toBeVisible();
      await expect(page.locator("main p").first()).toBeVisible();
      await expect(bar(page), lang + ": nobody can be chosen in an empty directory").toHaveCount(0);
      await holdsNoMore(page, "the list of an empty directory");
    }
    for (const supplier of four) await list(supplier);
    step("with an empty directory a comparison is refused in the same words, and the list counts nobody as chosen");
  }

  async function withoutRights() {
    const person = await visitor("ar", phoneSize);
    const { page } = person;
    const { accountId } = homeOnly;
    /** Loads the page while this person may see no supplier. */
    async function turnedAway(what, reason) {
      await heardNoMore(page, "before: " + what);
      person.closed = true;
      await page.reload();
      await refused(page, what, reason);
      person.closed = false;
    }
    person.closed = true;
    await open(page, compareAddress([amber.id, slate.id]));
    await signIn(page, homeOnly);
    await refused(page, "the home rights alone", noDirectory);
    await shot(page, "compare-without-directory");
    // The list has its own way through the page, with the choice in its address.
    await open(page, chooseAddress([amber, slate]));
    await refused(page, "the home rights alone, the list", noDirectory);
    person.closed = false;
    await allow(homeOnly, "test-one");
    await open(page, compareAddress([amber.id, slate.id]));
    await compares(page, [amber, slate], "ar", "with the directory right");
    step("the home rights without the directory right name no supplier");

    await as(null, "DELETE FROM dashboard.entitlements WHERE user_id=$1 AND merchant_id='test-one'", [accountId]);
    await turnedAway("without the vendor home", noDirectory);
    await as(null, "INSERT INTO dashboard.entitlements VALUES ($1,'test-one','vendor','home')", [accountId]);
    const holding = names => as(null, "UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1 AND merchant_id='test-one'", [accountId, names]);
    for (const missing of rights) {
      await holding(rights.filter(name => name !== missing));
      await turnedAway("without " + missing, denied);
      await holding(rights);
      await page.reload();
      await compares(page, [amber, slate], "ar", `with ${missing} again`);
    }
    await as(null, "UPDATE souqak.memberships SET active=false WHERE user_id=$1 AND merchant_id='test-one'", [accountId]);
    await turnedAway("with an inactive membership", denied);
    step("the directory right without any one of the home rights, or without the membership, names no supplier");
  }

  async function ofAnotherStore() {
    const person = await visitor("ar", phoneSize);
    const { page } = person;
    await open(page, compareAddress([amber.id, slate.id], "test-two"));
    await signIn(page, outsider);
    await compares(page, [amber, slate], "ar", "in the person's own store");
    person.closed = true;
    for (const path of [compareAddress([amber.id, slate.id]), chooseAddress([amber, slate])]) {
      await open(page, path);
      await refused(page, "a member of another store", denied);
    }
    step("a person with every right in another store is refused in this one");
  }
}
