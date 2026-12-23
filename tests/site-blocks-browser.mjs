// All blocks of the website editor, the keyboard, moving, and English, in Chrome on the real app with an embedded database.
//   node tools/app-local.mjs 3162 --dev tests/site-blocks-browser.mjs     SOUQAK_SHOTS=<folder> keeps pictures there.
// Three people work side by side, each in a store of their own, so no part waits for another one.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { blocks } from "../lib/site-blocks.ts";
import { blockWords } from "../lib/site-words.ts";

const shots = process.env.SOUQAK_SHOTS;
const both = (ar, en) => ({ ar, en });
const b = (type, props = {}) => ({ type, props: { id: "x-" + type, ...props } });
const rows = many => Array.from({ length: many }, (_, at) => ({ title: both(`عنوان ${at + 1}`, `Title ${at + 1}`), text: both("شرح قصير هنا", "A short text here") }));
const banner = tone => ({ title: both("راحة تبدأ من بيتك", "Comfort starts at home"), accent: both("كل يوم", "every day"), text: both("اكتب عرضك هنا", "Write your offer here"), button: both("تسوق الآن", "Shop now"), tone });
const links = [{ title: both("الرئيسية", "Home"), to: { kind: "home" } }, { title: both("السلة", "Basket"), to: { kind: "basket" } }];
const newest = { title: both("أحدث المنتجات", "Newest products"), pick: "newest", count: 4 };

/** One of everything, in the order of a real page. */
const everything = [
  b("Bar", { text: both("شريط إعلان", "A notice") }), b("SqHeader", { links, search: true, basket: true, follow: true, branches: true }), b("SqBanner", banner("dark")),
  b("SqCats", { title: both("الأقسام", "Categories"), rows: rows(4).map(({ title }) => ({ title })) }), b("SqTwo", { rows: [banner("purple"), banner("soft")] }),
  b("SqDeals", { ...newest, endsAt: new Date(Date.now() + 3 * 86_400_000).toISOString() }), b("SqTiles", { rows: ["dark", "soft", "sand", "purple"].map(banner) }),
  b("MgHero", banner()), b("MgMarquee", { pick: "newest", count: 8, speed: 30 }), b("MgBento", { rows: rows(4).map((row, at) => ({ ...row, wide: at % 3 === 0 })) }),
  b("MgNumbers", { rows: [24, 7, 1200].map((value, at) => ({ value, title: both(`رقم ${at + 1}`, `Number ${at + 1}`) })) }), b("Header", { links, search: true, basket: true }),
  b("Hero", { title: both("واجهة كبيرة", "Large opening"), words: both("اكتب هنا", "Write here"), button: both("تسوق الآن", "Shop now") }),
  b("Columns", { ratio: "wide-first", first: [b("Heading", { value: both("قصتنا", "Our story"), level: "h2" }), b("Words", { value: both("اكتب قصة متجرك هنا", "Write the story of your store here") }), b("Button", { value: both("اعرف أكثر", "Know more"), kind: "line" })],
    second: [b("Picture", { fit: "cover", ratio: "wide" })] }),
  b("Box", { items: [b("List", { rows: rows(3).map(({ title }) => ({ title })) })] }), b("Space", { size: 30 }), b("Line"),
  b("Free", { pieces: [{ kind: "text", text: both("في أي مكان", "Anywhere"), x: 8, y: 14, w: 50, size: 50 }, { kind: "text", text: both("قطعة ثانية", "A second piece"), x: 50, y: 60, w: 40, size: 24 }] }),
  b("Products", { ...newest, row: 4, price: true, badge: both("جديد", "New"), button: both("أضف", "Add") }), b("Categories", { title: both("تصنيفات", "Categories"), rows: rows(4).map(({ title }) => ({ title })) }),
  b("Offer", { title: both("عرض خاص", "Special offer"), text: both("اكتب هنا", "Write here"), code: "CODE" }), b("Trust", { rows: rows(3) }), b("Slides", { rows: rows(3) }), b("Questions", { rows: rows(2) }),
  b("Marquee", { text: both("نص يتحرك", "Text that moves") }), b("Numbers", { rows: rows(3) }), b("Footer", { text: both("نص", "Text"), links }), b("SqFooter", { cols: [{ title: both("المتجر", "Store"), links }], note: both("السطر الأخير", "Last line") }),
];

export default async function check({ origin, people, as }) {
  const browser = await chromium.launch({ channel: "chrome" }), problems = [], pages = [];
  const step = name => console.log("ok", name);
  const shot = async (page, name, more) => { if (shots) await page.screenshot({ path: join(shots, name + ".png"), ...more }); };
  const stored = async store => (await as(null, "SELECT revision::text, data FROM appearance_private.site_drafts WHERE merchant_id=$1", [store]))[0];
  const order = async store => (await stored(store)).data.content.map(({ props }) => props.id);

  async function enter({ email, password, accountId }, lang = "ar", more = {}) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", ...more });
    context.setDefaultTimeout(30_000);
    assert.ok((await context.request.post(origin + "/api/account/sign-in", { headers: { origin }, data: { email, password }, timeout: 90_000 })).ok(), "sign in");
    if (lang === "en") await context.addCookies([{ name: "souqak-lang", value: "en", url: origin }]);
    const page = await context.newPage();
    pages.push(page);
    page.on("console", message => { if (message.type() === "error") problems.push(message.text().slice(0, 400)); });
    page.on("pageerror", error => problems.push(String(error).slice(0, 400)));
    page.on("request", request => { if (!request.url().startsWith(origin) && /^https?:/.test(request.url())) problems.push("outside address: " + request.url()); });
    const put = async (store, content, revision = "0") => {
      const answer = await context.request.post(`${origin}/api/vendor/site/${store}/home`, { headers: { origin, "x-souqak-account": accountId }, timeout: 60_000,
        data: { action: "save", revision, data: { root: { props: { accent: "#1f6f54" } }, content } } });
      assert.ok(answer.ok(), "the server takes the page: " + await answer.text());
    };
    return { page, context, put };
  }
  const open = async (page, store) => {
    await page.goto(`${origin}/vendor/site/edit?store=${store}`, { timeout: 90_000 });
    const shop = page.frameLocator("#preview-frame");
    await shop.locator(".shop").waitFor({ timeout: 60_000 });
    return shop;
  };

  async function all() {
    const { page, context, put } = await enter(people.vendor), names = Object.keys(blocks);
    const used = []; const walk = list => list.forEach(({ type, props }) => { used.push(type); for (const one of [props.first, props.second, props.items]) if (one) walk(one); });
    walk(everything);
    assert.deepEqual([...used].sort(), [...names].sort(), "the test page has one of every block");
    await put("test-one", everything);
    const shop = await open(page, "test-one");
    const look = async (on, frame, label, phone) => {
      await frame.locator('[data-puck-component="x-SqFooter"]').waitFor();
      const seen = await frame.locator("body").evaluate((body, all) => ({
        missing: all.filter(name => { const one = body.querySelector(`[data-puck-component="x-${name}"]`); return !one || one.getBoundingClientRect().height < (name === "Line" ? 1 : 10); }),
        wide: body.ownerDocument.documentElement.scrollWidth - body.ownerDocument.defaultView.innerWidth,
      }), names);
      assert.deepEqual(seen.missing, [], label + ": every block is drawn");
      assert.ok(seen.wide <= 0, `${label}: the page is ${seen.wide} too wide`);
      if (shots) {
        // The store as a shopper of that width sees it, from top to bottom.
        const html = await frame.locator("html").evaluate(node => { const copy = node.cloneNode(true); copy.querySelectorAll("[data-puck-overlay]").forEach(one => one.remove()); return copy.outerHTML; });
        const plain = await context.newPage();
        await plain.setViewportSize({ width: phone ? 390 : 1280, height: 900 });
        await plain.goto(origin + "/sign-in");
        await plain.setContent(html.replace("<head>", `<head><base href="${origin}/">`), { waitUntil: "load" });
        await shot(plain, "all-blocks-" + label, { fullPage: true });
        await plain.close();
      }
      await shot(on, "editor-" + label);
    };
    await look(page, shop, "ar-1440");
    await page.getByRole("button", { name: "English", exact: true }).click();
    await shop.locator('.shop[dir="ltr"]').waitFor();
    await look(page, shop, "store-in-english-1440");
    step(`all ${names.length} blocks are drawn, in Arabic and English`);

    const english = await enter(people.vendor, "en");
    const frame = await open(english.page, "test-one");
    await english.page.getByRole("button", { name: "English", exact: true }).click();
    await look(english.page, frame, "en-1440");
    await english.page.setViewportSize({ width: 390, height: 844 });
    await english.page.reload();
    await english.page.frameLocator("#preview-frame").locator(".shop").waitFor();
    await english.page.getByRole("button", { name: "English", exact: true }).click();
    await look(english.page, english.page.frameLocator("#preview-frame"), "en-390", true);
    const arabic = await english.page.locator("body").evaluate(body => { const out = [], walk = body.ownerDocument.createTreeWalker(body, 4); while (walk.nextNode()) if (/[\u0600-\u06ff]/.test(walk.currentNode.data) && !walk.currentNode.parentElement.closest("script, style, [lang='ar'], bdi")) out.push(walk.currentNode.data); return out; });
    assert.deepEqual(arabic, [], "no Arabic words left in the English editor");
    assert.ok(await english.page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scroll at 390");
    step("the editor in English at 1440 and 390");
  }

  async function keys() {
    const { page, put } = await enter(people.twoStores), store = "test-two";
    const line = id => ({ type: "Heading", props: { id, value: both("عنوان " + id, "Heading " + id), level: "h2" } });
    await page.goto(`${origin}/vendor/site/edit?store=${store}`, { timeout: 90_000 });
    await page.getByRole("button", { name: /سوقك/ }).waitFor();
    await page.waitForTimeout(500);
    await shot(page, "ready-pages-1440");
    await put(store, [line("one"), line("two"), { type: "Columns", props: { id: "cols", first: [], second: [] } }, line("three")]);
    const shop = await open(page, store), press = key => page.keyboard.press(key);
    const save = async () => { const before = (await stored(store)).revision; await page.getByRole("button", { name: "حفظ", exact: true }).click(); await page.getByText(/^حُفظ/).waitFor(); assert.notEqual((await stored(store)).revision, before); };
    const focused = () => page.evaluate(() => `${document.activeElement.closest("[data-row]")?.dataset.row}:${document.activeElement.dataset.do}`);
    const tab = page.getByRole("button", { name: "الأقسام", exact: true });
    await tab.focus();
    await press("Enter");
    assert.equal(await tab.getAttribute("aria-pressed"), "true");
    const row = id => page.locator(`[data-row="${id}"]`), button = (id, what) => row(id).locator(`[data-do="${what}"]`).first();

    await button("one", "choose").focus();
    await press("Enter");
    assert.equal(await button("one", "choose").getAttribute("aria-pressed"), "true");
    await button("one", "down").focus();
    await press("Enter");
    await page.waitForTimeout(400);
    assert.equal(await focused(), "one:down", "the keyboard stays with the moved section");
    assert.equal(await page.locator("[data-told]").innerText(), "عنوان: المكان 2 من 4");
    await press("Space");
    await page.waitForTimeout(400);
    await save();
    assert.deepEqual(await order(store), ["two", "cols", "one", "three"]);
    await button("three", "choose").focus();
    await press("Enter");
    await button("three", "remove").focus();
    await press("Enter");
    await page.waitForTimeout(400);
    assert.equal(await focused(), "one:choose", "after removing, the next section has the keyboard");
    await save();
    assert.deepEqual(await order(store), ["two", "cols", "one"]);
    step("choosing, moving and removing with the keyboard, in the list");

    await row("one").locator("select").selectOption("cols:first");
    await page.waitForTimeout(300);
    await row("cols").locator('[data-add="cols:second"]').focus();
    await press("Enter");
    const item = page.locator('[data-puck-drawer-item]:has([data-block="Words"])').first();
    await item.waitFor();
    await item.focus();
    assert.ok(await item.evaluate(one => one === document.activeElement), "a block to add takes the keyboard");
    await press("Enter");
    await page.waitForTimeout(400);
    await save();
    if (process.env.SOUQAK_TALK) console.log(JSON.stringify((await stored(store)).data.content));
    const cols = (await stored(store)).data.content.find(({ props }) => props.id === "cols").props;
    assert.deepEqual([cols.first.map(({ props }) => props.id), cols.second.map(({ type }) => type)], [["one"], ["Words"]]);
    step("moving into a column and adding there, with the keyboard");

    const first = shop.locator('[data-puck-component="two"]');
    await first.focus();
    assert.equal(await first.getAttribute("aria-label"), "عنوان: عنوان two");
    await press("Enter");
    await press("Alt+ArrowDown");
    await page.waitForTimeout(400);
    await save();
    assert.deepEqual(await order(store), ["cols", "two"]);
    await page.getByRole("button", { name: "تراجع" }).click();
    await page.waitForTimeout(400);
    await save();
    assert.deepEqual(await order(store), ["two", "cols"]);
    step("choosing and moving on the page itself, and undo");
  }

  async function dragging() {
    // With movement, because that is what this part looks at.
    const { page, put } = await enter(people.vendor, "ar", { reducedMotion: "no-preference" }), store = "test-moving";
    // One more store, so that this part shares no draft with the others.
    await as(null, "INSERT INTO souqak.stores VALUES ($1,true)", [store]);
    await as(null, "INSERT INTO souqak.memberships SELECT user_id, $1, true, permissions FROM souqak.memberships WHERE merchant_id='test-one'", [store]);
    await put(store, [b("SqHeader", { links, search: true, basket: true }), b("SqBanner", banner("dark")), b("Trust", { rows: rows(3) }), b("Offer", { title: both("عرض خاص", "Offer") }), b("Free", { pieces: [{ kind: "text", text: both("قطعة", "Piece"), x: 10, y: 10, w: 40, size: 40 }] })]);
    const shop = await open(page, store);
    const save = async () => { await page.getByRole("button", { name: "حفظ", exact: true }).click(); await page.getByText(/^حُفظ/).waitFor(); };
    await page.getByRole("button", { name: "الأقسام", exact: true }).click();
    const grip = await page.locator('[data-row="x-SqBanner"] span[class*="grip"]').boundingBox(), target = await page.locator('[data-row="x-Offer"]').boundingBox();
    await page.mouse.move(grip.x + 10, grip.y + 20);
    await page.mouse.down();
    await page.mouse.move(grip.x + 10, target.y + target.height / 2, { steps: 20 });
    await page.waitForTimeout(400);
    const lifted = await page.locator('[data-row="x-SqBanner"]').evaluate(one => getComputedStyle(one).transform);
    assert.match(lifted, /matrix\(1\.\d+, -0\.01/, "the row is lifted and tilted: " + lifted);
    assert.equal(await page.locator('[class*="gap"][aria-hidden="true"]').count(), 1, "a dashed place shows where it lands");
    await shot(page, "moving-in-the-list-1440");
    await page.mouse.up();
    await page.waitForTimeout(500);
    await save();
    assert.deepEqual((await order(store)).slice(0, 4), ["x-SqHeader", "x-Trust", "x-Offer", "x-SqBanner"]);

    const from = await shop.locator('[data-puck-component="x-Trust"]').boundingBox(), to = await shop.locator('[data-puck-component="x-Offer"]').boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2 + 12, { steps: 5 });
    await page.mouse.move(from.x + from.width / 2 + 12, to.y + to.height * 0.8, { steps: 25 });
    await page.waitForTimeout(500);
    const held = await shop.locator("[data-dnd-dragging][data-puck-component]").evaluate(one => getComputedStyle(one).rotate);
    assert.equal(held, "-1deg", "the section on the page tilts");
    assert.match(await shop.locator("[data-dnd-placeholder]").first().evaluate(one => getComputedStyle(one).outlineStyle), /dashed/);
    await shot(page, "moving-on-the-page-1440");
    await page.mouse.up();
    await page.waitForTimeout(700);
    await save();
    assert.deepEqual((await order(store)).slice(0, 4), ["x-SqHeader", "x-Offer", "x-Trust", "x-SqBanner"]);
    step("moving with the mouse, in the list and on the page: it lifts, tilts and shows a dashed place");

    await page.locator('[data-row="x-Free"] [data-do="choose"]').first().click();
    const piece = page.locator('[class*="board"] button[aria-pressed]').first();
    await piece.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Shift+ArrowDown");
    const box = await piece.boundingBox();
    await page.mouse.move(box.x + 10, box.y + 10);
    await page.mouse.down();
    await page.mouse.move(box.x + 60, box.y + 10, { steps: 6 });
    await page.mouse.up();
    await shot(page, "free-board-1440");
    await save();
    const { x, y } = (await stored(store)).data.content.find(({ type }) => type === "Free").props.pieces[0];
    assert.ok(x > 11 && y === 20, `the piece moved to ${x}, ${y}`);
    step("the free board, with the arrow keys and the mouse");
  }

  async function early() {
    for (const [lang, words] of [["ar", "شاهد خطوتك التالية"], ["en", "See your next step"]]) {
      const { page } = await enter(people.closedStore, lang);
      await page.goto(origin + "/vendor/site/edit", { timeout: 90_000 });
      assert.equal(new URL(page.url()).pathname, "/vendor/site", "no editor before Souqak has approved the store");
      assert.equal(await page.getByRole("link", { name: words }).getAttribute("href"), "/vendor/start");
      await shot(page, `not-approved-${lang}-1440`);
      await page.setViewportSize({ width: 390, height: 844 });
      await shot(page, `not-approved-${lang}-390`);
    }
    step("the page before approval");
  }

  try {
    const names = Object.values(blockWords);
    assert.equal(names.length, 33);
    // The first page is built once, so that the four do not all wait for the same work.
    const warm = await enter(people.closedStore);
    await warm.page.goto(origin + "/vendor/site", { timeout: 90_000 });
    const parts = { all, keys, dragging, early }, only = process.env.SOUQAK_PART?.split(",");
    const done = await Promise.allSettled(Object.entries(parts).filter(([name]) => !only || only.includes(name)).map(async ([name, part]) => { try { await part(); } catch (error) { console.log("FAILED", name, String(error?.stack ?? error).slice(0, 1500)); throw error; } }));
    if (shots) for (const [n, page] of pages.entries()) if (done.some(({ status }) => status === "rejected")) await shot(page, "failed-" + n).catch(() => {});
    console.log("problems:", [...new Set(problems)].slice(0, 10));
    assert.ok(done.every(({ status }) => status === "fulfilled"), "a part failed");
    assert.deepEqual(problems, [], "no errors in the browser, and nothing from an outside address");
  } finally {
    await browser.close();
  }
}
