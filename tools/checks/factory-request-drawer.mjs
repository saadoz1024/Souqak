// F003: the open Factory request over its dimmed list, with only what the server has.
// After a build or with --dev, run through tools/app-local.mjs on an unused loopback port.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { within } from "./cases.mjs";

const label = (ar, en) => ({ ar, en });
const product = label("هودي تجريبي", "Sample hoodie");
const trader = { id: "sample-trader", name: label("تاجر تجريبي", "Sample merchant"), city: label("نجران", "Najran"),
  category: label("ملابس", "Clothing"), rating: 4.4 };
const read = ["factory.request.read", "factory.request.quote"];
const withFiles = [...read, "factory.attachment.read"];
// In the order they are recorded. The page shows the newest first.
const steps = [["send", "2026-12-08T08:20:00Z"], ["review", "2026-12-08T11:05:00Z"], ["ready", "2026-12-09T05:30:00Z"]];

/** Runs in the page: how readable the text of these elements is under the dimming. */
const readContrasts = all => {
  const numbers = color => color.match(/[\d.]+/g).map(Number);
  const [r, g, b, alpha] = numbers(getComputedStyle(document.getElementById("factory-request-panel").parentElement, "::before").backgroundColor);
  const light = color => [0, 1, 2].map(at => (color[at] * (1 - alpha) + [r, g, b][at] * alpha) / 255)
    .map(part => part <= .04045 ? part / 12.92 : ((part + .055) / 1.055) ** 2.4)
    .reduce((sum, part, at) => sum + part * [.2126, .7152, .0722][at], 0);
  return all.filter(one => !one.closest("#factory-request-panel")).map(one => {
    let under = one;
    while (under && numbers(getComputedStyle(under).backgroundColor)[3] === 0) under = under.parentElement;
    const pair = [light(numbers(getComputedStyle(one).color)), light(under ? numbers(getComputedStyle(under).backgroundColor) : [255, 255, 255])];
    return { text: one.textContent.slice(0, 30), alpha, ratio: (Math.max(...pair) + .05) / (Math.min(...pair) + .05) };
  });
};

const purple = "rgb(116, 68, 164)", white = "rgb(255, 255, 255)";

/** The fonts that really drew the text of the page, not the ones its styles ask for. */
async function drawnFonts(page) {
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("DOM.enable");
  await devtools.send("CSS.enable");
  const { root } = await devtools.send("DOM.getDocument");
  const { nodeIds } = await devtools.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector: "main, main *" });
  const found = await Promise.all(nodeIds.map(nodeId => devtools.send("CSS.getPlatformFontsForNode", { nodeId })));
  await devtools.detach();
  return [...new Set(found.flatMap(({ fonts }) => fonts.map(font => `${font.familyName}, ${font.isCustomFont ? "ours" : "of the system"}`)))].sort();
}

/** Runs in the page: the Readex faces it loaded, the fonts it asks for, and its purple. */
const readLook = () => {
  const all = [...document.querySelectorAll("main, main *")], styles = all.map(one => getComputedStyle(one));
  return {
    faces: [...document.fonts].filter(face => face.status === "loaded" && face.family.includes("Readex")).map(face => face.unicodeRange === "U+0-10FFFF" ? "Latin" : "Arabic"),
    families: [...new Set(styles.map(style => style.fontFamily.split(",")[0].replaceAll('"', "")))].sort(),
    fields: [...new Set([...document.querySelectorAll("main :is(input:not([type=hidden]), select, textarea)")]
      .map(field => getComputedStyle(field).fontFamily.split(",")[0].replaceAll('"', "")))],
    purple: getComputedStyle(document.querySelector("main")).getPropertyValue("--purple"),
    oldPurple: styles.filter(style => [style.color, style.backgroundColor, style.borderTopColor, style.fill, style.stroke].includes("rgb(103, 64, 150)")).length,
  };
};

/** Runs in the page: text, background, edge, and the contrast of the first two. */
const readColors = one => {
  const { color, backgroundColor, borderTopColor } = getComputedStyle(one);
  const [text, under] = [color, backgroundColor].map(value => value.match(/[\d.]+/g).slice(0, 3).map(part => part / 255)
    .map(part => part <= .04045 ? part / 12.92 : ((part + .055) / 1.055) ** 2.4).reduce((sum, part, at) => sum + part * [.2126, .7152, .0722][at], 0));
  return { colors: [color, backgroundColor, borderTopColor], ratio: (Math.max(text, under) + .05) / (Math.min(text, under) + .05) };
};

export default async function check({ origin, as, addPerson }) {
  async function request(requester, factory, files, status = "ready") {
    const [{ id }] = await as(null, `INSERT INTO manufacturing.requests (merchant_id, status, sent_at, factories, category,
        product_type, sku, quantity, sizes, color, fabric, print, notes, speed, packaging, requester)
      VALUES ('test-three','sent',now(),ARRAY['test-one'],$1,$1,'sample-987654',24500,'S/M/L/XL',$2,$3,$4,$5,'normal','custom',$6)
      RETURNING id`, [product, label("كحلي", "Navy"), label("قطن ثقيل", "Heavy cotton"), label("سلك سكرين", "Screen print"),
      "Synthetic note, line one\nline two", requester]);
    const [offer] = await as(null, `INSERT INTO manufacturing.offers (request_id, factory_id, factory, status, sent_at)
      VALUES ($1,'test-one',$2,$3,'2026-12-08T08:20:00Z') RETURNING id`, [id, factory, status]);
    for (const [action, at] of steps) await as(null, `INSERT INTO manufacturing.events
      (request_id, offer_id, merchant_id, side, actor, action, at) VALUES ($1,$2,'test-one','factory','fixture-maker',$3,$4)`,
    [id, offer.id, action, at]);
    for (const [position, [name, bytes]] of files.entries()) await attach(id, position + 1, name, bytes);
    return offer.id;
  }
  const attach = (parent, position, name, bytes) => as(null, `INSERT INTO souqak.files (id, merchant_id, purpose,
        parent_id, position, name, media_type, bytes, sha256, storage_key, scan, uploaded_by, upload_key)
      VALUES ($1,'test-three','manufacturing-attachment',$2,$3,$4,'application/pdf',$5,$6,$7,'clean','fixture',$8)`,
    [`f-${randomUUID()}`, parent, position, name, bytes, "a".repeat(64), randomUUID(), randomUUID()]);
  const full = await request(trader, { minimumUnits: 200 }, [["pattern-sample.pdf", 3_355_443], ["print-sample.pdf", 20_480]]);
  const bare = await request(null, {}, [], "new");
  // Three pages of requests, in a store of their own so that the other checks keep their short list.
  await as(null, `WITH made AS (INSERT INTO manufacturing.requests
      (merchant_id, status, sent_at, factories, category, product_type, quantity, speed, packaging)
      SELECT 'test-three','sent',now(),ARRAY['test-two'],$1::jsonb,$1::jsonb,12,'normal','basic' FROM generate_series(1, 45) RETURNING id)
    INSERT INTO manufacturing.offers (request_id, factory_id, factory, status, sent_at)
    SELECT id, 'test-two', '{}', 'ready', timestamptz '2026-12-08T08:20:00Z' - row_number() OVER () * interval '1 hour' FROM made`, [product]);
  const [{ id: middle }] = await as(null, "SELECT id FROM manufacturing.offers WHERE factory_id='test-two' ORDER BY sent_at DESC OFFSET 25 LIMIT 1");
  const home = "/factory/home?view=protected&tab=requests&store=test-one";
  const browser = await chromium.launch();
  const shots = process.env.SOUQAK_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });

  async function run(lang, width) {
    const person = await addPerson(`factoryDrawer${lang}${width}`);
    for (const store of ["test-one", "test-two"])
      await as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [person.accountId, store, withFiles]);
    const may = permissions => as(null, "UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [person.accountId, permissions]);
    const context = await browser.newContext({
      viewport: { width, height: width === 390 ? 844 : 900 }, isMobile: width === 390, hasTouch: width === 390,
    });
    await context.addCookies([{ url: origin, name: "souqak-lang", value: lang }]);
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    const t = (ar, en) => lang === "ar" ? ar : en;
    const shoot = name => shots && page.screenshot({ caret: "initial", path: `${shots}/${name}-${lang}-${width}.png` });
    const panel = page.locator("#factory-request-panel");
    const part = (ar, en) => panel.getByRole("region", { name: t(ar, en) });
    const files = part("الملفات المرفقة", "Attached files");
    const history = part("سجل الطلب", "Request timeline");
    const merchant = panel.getByRole("region", { name: t("التاجر", "Merchant"), exact: true });
    const start = page.getByTestId("factory-quote-start");
    const message = panel.getByRole("button", { name: t("مراسلة التاجر", "Message merchant"), exact: true });
    const reject = panel.getByRole("button", { name: t("رفض الطلب", "Reject request"), exact: true });

    await page.goto(`${origin}${home}&request=${full}`);
    await page.locator("#email").fill(person.email);
    await page.locator("#password").fill(person.password);
    await page.locator("#password").press("Enter");
    await expect(start).toBeVisible({ timeout: 30_000 });

    // What the server has.
    for (const text of [trader.name[lang], trader.category[lang], trader.city[lang], "4.4"]) await expect(merchant).toContainText(text);
    const minimum = t("الحد الأدنى (MOQ)", "Minimum (MOQ)");
    for (const text of [minimum, "24,500", "200", "Synthetic note, line one"]) await expect(panel).toContainText(text);
    await expect(files.getByRole("listitem")).toHaveText([/pattern-sample\.pdf\s*3\.2/, /print-sample\.pdf\s*20/]);
    // No storage, so nothing that looks like a download.
    await expect(files.locator("a, button")).toHaveCount(0);
    await expect(history.locator("time")).toHaveCount(steps.length);
    assert.deepEqual(await history.locator("time").evaluateAll(all => all.map(time => Date.parse(time.dateTime))),
      steps.map(([, at]) => Date.parse(at)).reverse());
    await expect(history).toContainText(t("9 ديسمبر 2026، 08:30", "9 Dec 2026, 08:30"));
    await expect(history).not.toContainText("fixture-maker");
    // The actions stay at the foot of the screen until the end of the request comes up to them.
    await expect(reject).toBeInViewport({ ratio: 1 });
    await expect(start).toBeInViewport({ ratio: 1 });
    assert.equal(await panel.evaluate(part => {
      const { x, width, bottom } = part.getBoundingClientRect();
      const lowest = document.elementFromPoint(x + width / 2, Math.min(bottom, innerHeight) - 3);
      return Boolean(lowest?.closest("section[aria-labelledby^=factory-request-], dl, ul, ol"));
    }), false, "The request shows below its foot");
    await history.evaluate(part => part.scrollIntoView({ block: "center" }));
    await panel.evaluate(part => part.scrollTo(0, part.scrollHeight));
    if (width === 390) await panel.evaluate(part => part.scrollIntoView({ block: "end" }));
    const tops = [];
    for (const place of [files, history, start, reject]) tops.push((await place.boundingBox()).y);
    assert.deepEqual(tops, [...tops].sort((a, b) => a - b), "History is under the files and above the actions");
    for (const control of [message, reject]) {
      await expect(control).toBeDisabled();
      await expect(control).toHaveAccessibleDescription(t("المراسلة ورفض الطلب غير متاحين هنا بعد.", "Messaging and rejecting aren’t available here yet."));
    }

    const starts = await panel.locator("h2").evaluate((title, end) => [title, title.querySelector("bdi")]
      .map(one => Math.round(one.getBoundingClientRect()[end])), lang === "ar" ? "right" : "left");
    assert.equal(starts[0], starts[1], "The number starts under the title");

    // The list stays in use while the request is open: nothing lies on a control, for the pointer or the keyboard.
    const apply = page.getByRole("button", { name: t("تطبيق الفلاتر", "Apply filters"), exact: true });
    const controls = {
      overview: page.getByRole("link", { name: t("العودة إلى لوحة المصنع", "Back to factory overview"), exact: true }),
      notifications: page.getByRole("link", { name: t("الإشعارات", "Notifications"), exact: true }),
      status: page.locator("select[name=status]"),
      month: page.locator("input[type=month]"),
      apply,
      row: page.locator(`#factory-request-row-${full}`),
      otherRow: page.locator(`#factory-request-row-${bare}`),
    };
    const box = await panel.boundingBox();
    const clear = other => lang === "ar" ? other.x >= box.x + box.width : other.x + other.width <= box.x;
    for (const [name, control] of Object.entries(controls)) {
      await control.click({ trial: true });
      if (width === 1366) assert.ok(clear(await control.boundingBox()), `The panel covers: ${name}`);
    }
    if (width === 1366) {
      assert.equal(Math.round(lang === "ar" ? box.x : box.x + box.width), lang === "ar" ? 0 : width);
      assert.equal(Math.round(box.height), 900);
      // The list runs on under the drawer, as drawn, but none of its text does.
      const table = await page.locator("main table").boundingBox();
      assert.ok(lang === "ar" ? table.x < box.width : table.x + table.width > box.x, "The list ends beside the drawer");
      const texts = await page.locator("main table").evaluate(table => {
        const range = document.createRange(), walk = document.createTreeWalker(table, NodeFilter.SHOW_TEXT), found = [];
        while (walk.nextNode()) {
          range.selectNodeContents(walk.currentNode);
          const { x, width } = range.getBoundingClientRect();
          if (width) found.push({ x, width });
        }
        return found;
      });
      assert.ok(texts.length && texts.every(clear), "The panel covers text of the list");
      // Dimmed, and still readable.
      const contrasts = await page.locator("main select, main input[type=month], main form button, main label, main th, main td, main a")
        .evaluateAll(readContrasts);
      assert.ok(contrasts.length > 8 && contrasts[0].alpha > 0, "The list is not dimmed");
      assert.deepEqual(contrasts.filter(({ ratio }) => ratio < 4.5), [], "Dimmed text is hard to read");
    }
    // By keyboard, from the last control of the request through the whole list.
    await start.focus();
    const reached = new Set();
    for (let press = 0; press < 25 && reached.size < Object.keys(controls).length; press++) {
      await page.keyboard.press("Tab");
      for (const [name, control] of Object.entries(controls)) {
        if (reached.has(name) || !await control.evaluate(one => one === document.activeElement)) continue;
        reached.add(name);
        const seen = await control.evaluate(one => {
          const { x, y, width, height } = one.getBoundingClientRect(), { outlineStyle, outlineWidth } = getComputedStyle(one);
          return { hit: one.contains(document.elementFromPoint(x + width / 2, y + height / 2)), outlineStyle, outlineWidth };
        });
        assert.deepEqual(seen, { hit: true, outlineStyle: "solid", outlineWidth: "3px" }, `Keyboard focus is hidden on: ${name}`);
      }
    }
    assert.deepEqual([...reached].sort(), Object.keys(controls).sort(), "The keyboard does not reach the whole list");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    // Large enough to tap. Beside the list the three actions are 40px high, as drawn.
    const sizes = await panel.locator("a, button").evaluateAll(all => all.map(one => {
      const { width, height } = one.getBoundingClientRect();
      return { name: one.textContent.trim(), width, height };
    }));
    const drawn = width === 1366 ? await Promise.all([start, message, reject].map(async one => (await one.textContent()).trim())) : [];
    assert.deepEqual(sizes.filter(one => one.width < 44 || (drawn.includes(one.name) ? one.height !== 40 : one.height < 44)), []);
    await page.evaluate(() => { scrollTo(0, 0); });
    await shoot("top");
    await history.scrollIntoViewIfNeeded();
    await shoot("actions");

    // A valid return keeps the place, inside the panel too.
    const place = () => page.evaluate(() => [scrollY, document.getElementById("factory-request-panel").scrollTop]);
    const before = await place();
    assert.ok(Math.max(...before) > 0, "Nothing was scrolled");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(start).toBeVisible();
    assert.deepEqual(await place(), before);

    // The right to see files ends while they are on the screen.
    await may(read);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(history).toBeVisible();
    await expect(files).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText("pattern-sample.pdf");
    assert.equal((await page.content()).includes("pattern-sample.pdf"), false);
    await may(withFiles);

    // The files change while they are on the screen and the right to see them stays.
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(files.getByRole("listitem")).toHaveCount(2);
    const fileChange = async (sql, values, count) => {
      await as(null, sql, values);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(files.getByRole("listitem")).toHaveCount(count);
    };
    const [{ parent_id: parent }] = await as(null, "SELECT request_id::text AS parent_id FROM manufacturing.offers WHERE id=$1", [full]);
    const added = `f-${randomUUID()}`;
    await fileChange(`INSERT INTO souqak.files (id, merchant_id, purpose, parent_id, position, name, media_type, bytes, sha256, storage_key, scan, uploaded_by, upload_key)
      VALUES ($1,'test-three','manufacturing-attachment',$2,3,'added-sample.pdf','application/pdf',2048,$3,$4,'clean','fixture',$5)`,
    [added, parent, "a".repeat(64), randomUUID(), randomUUID()], 3);
    await fileChange("DELETE FROM souqak.files WHERE id=$1", [added], 2);
    assert.equal((await page.content()).includes("added-sample.pdf"), false);

    // The files cannot be loaded: the rest stays, and Retry loads them without losing an open quote draft.
    const total = panel.getByLabel(t("إجمالي العرض (ر.س)", "Total quote amount (SAR)"), { exact: true });
    const retry = files.getByRole("button", { name: t("إعادة المحاولة", "Retry"), exact: true });
    const says = files.getByRole("alert");
    await as(null, "ALTER FUNCTION manufacturing.read_offer_files(text,uuid) RENAME TO read_offer_files_off");
    try {
      await page.goto(`${origin}${home}&request=${full}`);
      await expect(says).toHaveText(t("تعذّر تحميل الملفات. أعد المحاولة لتحميلها.", "Couldn’t load the files. Retry to load them."));
      await expect(history.locator("time")).toHaveCount(steps.length);
      const size = await retry.boundingBox();
      assert.ok(size.height >= 44 && size.width >= 44, "Retry is too small to tap");
      await files.evaluate(part => part.scrollIntoView({ block: "center" }));
      await shoot("files-failed");
      if (shots && width === 1366) {
        await page.setViewportSize({ width: 1440, height: 1472 });
        await page.screenshot({ caret: "initial", path: `${shots}/files-failed-${lang}-1440.png` });
        await page.setViewportSize({ width, height: 900 });
      }
      await start.click();
      await total.fill("78.25");
      const asked = page.waitForResponse(answer => answer.request().method() === "GET" && answer.url().includes("/factory/home"));
      await retry.click();
      await (await asked).finished();
      await expect(retry).toBeVisible();
      await expect(says).toBeVisible();
    } finally {
      await as(null, "ALTER FUNCTION manufacturing.read_offer_files_off(text,uuid) RENAME TO read_offer_files");
    }
    // They could be loaded again now, but a recheck by itself must not discard the draft.
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(total).toHaveValue("78.25");
    await retry.press("Enter");
    await expect(files.getByRole("listitem")).toHaveCount(2);
    await expect(says).toHaveCount(0);
    await expect(total).toHaveValue("78.25");
    await expect(files.getByRole("heading")).toBeFocused();

    // After that Retry the page still notices one file that is removed, and then the right to see the rest that ends.
    await fileChange("DELETE FROM souqak.files WHERE parent_id=$1 AND name='print-sample.pdf'", [parent], 1);
    try {
      await expect(files).toContainText("pattern-sample.pdf");
      await expect(page.locator("main")).not.toContainText("print-sample.pdf");
      await may(read);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(files).toHaveCount(0);
      await expect(page.locator("main")).not.toContainText("pattern-sample.pdf");
      await expect(part("مواصفات الطلب", "Request specifications")).toContainText("24,500");
      await expect(history.locator("time")).toHaveCount(steps.length);
    } finally {
      await may(withFiles);
      await attach(parent, 2, "print-sample.pdf", 20_480);
    }

    // Nothing is made up for what the server does not have.
    await page.goto(`${origin}${home}&request=${bare}#factory-linked-request`);
    await expect(files).toContainText(t("لا توجد ملفات مرفقة.", "No files attached."));
    await expect(merchant).toHaveCount(0);
    await expect(panel).not.toContainText(minimum);
    await expect(panel).not.toContainText(t("التقييم", "Rating"));
    // "New" in its drawn colours, with a darker green so that it can be read. The others keep theirs.
    const badge = await panel.locator("[data-state=new]").evaluate(readColors);
    assert.deepEqual(badge.colors.slice(0, 2), ["rgb(6, 118, 71)", "rgb(236, 253, 243)"]);
    assert.ok(badge.ratio >= 4.5, `Hard to read: New, ${badge.ratio}`);
    await shoot("bare");

    const close = panel.getByRole("link", { name: t("العودة إلى الطلبات", "Back to requests"), exact: true });
    await close.click();
    await expect(panel).toHaveCount(0);
    await expect(page.locator(`#factory-request-row-${bare}`)).toBeFocused();
    await page.goBack();
    await expect(history).toBeVisible();

    // The browser's Back too, however the row was opened, and from a request that was open before.
    const { otherRow, row } = controls;
    for (const [from, opened, open] of [
      ["", otherRow, () => otherRow.click()],
      ["", row, () => row.press("Enter")],
      [`&request=${full}`, otherRow, () => otherRow.click()],
    ]) {
      await page.goto(`${origin}${home}${from}`);
      await open();
      await expect(page).toHaveURL(/#factory-linked-request$/);
      await expect(history).toBeVisible();
      await page.goBack();
      await expect(opened).toBeFocused();
      assert.equal(await page.evaluate(() => history.state?.souqakPlace), undefined, "only a notice keeps its place");
      await expect(panel).toHaveCount(from ? 1 : 0);
    }
    // The title starts where the filters below it start.
    const edges = await page.locator("main h1, main form label:first-of-type").evaluateAll((all, right) => all.map(one => {
      const range = document.createRange();
      range.selectNodeContents(one);
      return Math.round(right ? innerWidth - range.getBoundingClientRect().right : range.getBoundingClientRect().left);
    }), lang === "ar");
    assert.deepEqual(edges, Array(2).fill(width === 390 ? 13 : 18));
    await page.goto(`${origin}${home}&request=${bare}`);
    await expect(history).toBeVisible();

    // Escape closes like the link, but not from a field and not with a quote draft open, which closing discards.
    await controls.status.focus();
    await page.keyboard.press("Escape");
    await start.click();
    await total.fill("78.25");
    await page.keyboard.press("Escape");
    await panel.getByRole("button", { name: t("مراجعة المسودة", "Review draft"), exact: true }).focus();
    await page.keyboard.press("Escape");
    // Long enough for a wrong navigation to show.
    await page.waitForTimeout(500);
    await expect(total).toHaveValue("78.25");
    await panel.getByRole("button", { name: t("إلغاء المسودة", "Cancel draft"), exact: true }).click();
    await expect(start).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(page.locator(`#factory-request-row-${bare}`)).toBeFocused();

    // The approved Readex Pro and purple on every view of this page.
    for (const view of ["home", "requests", "notifications", `requests&request=${full}`]) {
      await page.goto(`${origin}${home.replace("tab=requests", `tab=${view}`)}`);
      await expect(page.locator("main bdi").filter({ hasText: /\S/ }).first()).toBeVisible();
      if (view.includes("request=")) {
        for (const [name, control, colors] of [
          ["start", start, [white, purple, purple]],
          ["neighbour", panel.locator("nav a[rel]").first(), [purple, white, purple]],
          ["message", message, [purple, "rgb(243, 243, 244)", purple]],
          ["reject", reject, ["rgb(216, 31, 19)", "rgb(253, 244, 243)", "rgba(0, 0, 0, 0)"]],
        ]) {
          const look = await control.evaluate(readColors);
          assert.deepEqual(look.colors, colors, `Not the approved colours: ${name}`);
          assert.ok(look.ratio >= 4.5, `Hard to read: ${name}, ${look.ratio}`);
        }
        assert.equal(await apply.evaluate(one => getComputedStyle(one).color), purple);
        assert.deepEqual((await panel.locator("[data-state=ready]").evaluate(readColors)).colors.slice(0, 2), ["rgb(20, 86, 128)", "rgb(238, 248, 255)"]);
        assert.equal(await panel.locator("dd").filter({ hasText: t("قطن ثقيل", "Heavy cotton") }).evaluate(one => getComputedStyle(one).fontWeight), "500");
        await start.click();
        await panel.locator("textarea").fill(t("ملاحظة تجريبية", "Sample note"));
      }
      await page.evaluate(() => document.fonts.ready);
      assert.deepEqual(await drawnFonts(page), ["Readex Pro, ours"], `Another font on ${view}`);
      const { faces, families, fields, ...look } = await page.evaluate(readLook);
      assert.deepEqual(look, { purple: "#7444a4", oldPurple: 0 }, `Another purple on ${view}`);
      assert.ok(faces.includes(t("Arabic", "Latin")), `Readex did not load on ${view}`);
      assert.deepEqual(families, ["Souqak Readex", ...fields.length ? ["Souqak Readex Field"] : []], view);
      assert.deepEqual(fields, view.startsWith("requests") ? ["Souqak Readex Field"] : [], view);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    }
    await shoot("draft");
    // The list of dashboards has the same styles and keeps its own look.
    await page.goto(`${origin}/dashboards`);
    await expect(page.locator("main h1")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const other = await drawnFonts(page), kept = await page.evaluate(readLook);
    assert.ok(other.some(font => font.startsWith(t("Alexandria", "Inter"))) && !other.some(font => font.startsWith("Readex")), `Fonts of the list of dashboards: ${other}`);
    assert.deepEqual([kept.faces, kept.purple], [[], "#674096"]);

    // Over a list with more pages, at both desktop sizes: every control and every text behind the drawer.
    if (width === 1366) for (const [wide, high] of [[1366, 900], [1440, 1472]]) {
      await page.setViewportSize({ width: wide, height: high });
      await page.goto(`${origin}${home.replace("test-one", "test-two")}&page=2&request=${middle}`);
      await expect(start).toBeVisible();
      const behind = await page.evaluate(() => {
        const panel = document.getElementById("factory-request-panel"), edge = panel.getBoundingClientRect();
        const rtl = getComputedStyle(panel).direction === "rtl";
        // Room for the focus ring too, which is 3px wide and 3px away.
        const clear = ({ left, right }, room = 0) => rtl ? left - room >= edge.right && right + room <= innerWidth
          : right + room <= edge.left && left - room >= 0;
        const controls = window.behindDrawer = [...document.body.querySelectorAll("a[href], button, input, select, textarea, summary, [tabindex]")]
          .filter(one => !panel.contains(one) && one.type !== "hidden" && one.getClientRects().length > 0);
        const names = controls.map(one => one.id || one.name || one.textContent.trim());
        const covered = [], unhit = [], coveredText = [], elements = new Set();
        controls.forEach((one, at) => {
          one.scrollIntoView({ block: "center", behavior: "instant" });
          const box = one.getBoundingClientRect();
          if (!clear(box, 6)) covered.push(names[at]);
          if (!one.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))) unhit.push(names[at]);
        });
        scrollTo(0, 0);
        const range = document.createRange(), walk = document.createTreeWalker(document.querySelector("main"), NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) {
          const text = walk.currentNode;
          if (panel.contains(text) || !text.data.trim()) continue;
          range.selectNodeContents(text);
          const boxes = [...range.getClientRects()].filter(({ width }) => width > 0);
          if (!boxes.length) continue;
          elements.add(text.parentElement);
          if (!boxes.every(box => clear(box))) coveredText.push(text.data);
        }
        elements.forEach(one => one.setAttribute("data-behind", ""));
        return { names, covered, unhit, coveredText, texts: elements.size, rows: controls.filter(one => one.id.startsWith("factory-request-row-")).length,
          pages: controls.filter(one => one.closest("nav")).length };
      });
      const at = `at ${wide}`;
      assert.deepEqual([behind.rows, behind.pages], [20, 2], `The list behind the drawer is not paginated ${at}`);
      assert.ok(behind.names.length >= 27 && behind.texts >= 50, `Too little was looked at ${at}: ${behind.names.length}, ${behind.texts}`);
      assert.deepEqual([behind.covered, behind.unhit, behind.coveredText], [[], [], []], `The drawer covers something ${at}`);
      const contrasts = await page.locator("[data-behind]").evaluateAll(readContrasts);
      assert.equal(contrasts.length, behind.texts);
      assert.deepEqual(contrasts.filter(({ alpha, ratio }) => !alpha || ratio < 4.5), [], `Dimmed text is hard to read ${at}`);
      await start.focus();
      const reached = new Map();
      for (let press = 0; press < behind.names.length + 12 && reached.size < behind.names.length; press++) {
        await page.keyboard.press("Tab");
        const [index, focus] = await page.evaluate(() => {
          const one = document.activeElement, { x, y, width, height } = one.getBoundingClientRect(), { outlineStyle, outlineWidth } = getComputedStyle(one);
          return [window.behindDrawer.indexOf(one), `${one.contains(document.elementFromPoint(x + width / 2, y + height / 2))} ${outlineStyle} ${outlineWidth}`];
        });
        // The first stop of each: a month field has more, and its calendar button shows the focus by itself.
        if (index >= 0 && !reached.has(behind.names[index])) reached.set(behind.names[index], focus);
      }
      assert.deepEqual(behind.names.filter(name => reached.get(name) !== "true solid 3px").map(name => `${name}: ${reached.get(name) ?? "not reached"}`), [], `Not reached, or focus is hidden ${at}`);
      await page.evaluate(() => { scrollTo(0, 0); });
      if (shots) await page.screenshot({ caret: "initial", path: `${shots}/paginated-${lang}-${wide}.png` });
      console.log(`Behind the drawer · ${lang} · ${wide}: ${behind.names.length} controls, ${behind.texts} texts`);
    }

    if (shots && width === 1366) {
      // The size of the drawing.
      await page.setViewportSize({ width: 1440, height: 1472 });
      await page.goto(`${origin}${home}&request=${full}`);
      await expect(start).toBeVisible();
      await shoot("f003");
    }
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`Passed Factory request drawer · ${lang} · ${width}`);
  }

  try {
    for (const lang of ["ar", "en"]) for (const width of [1366, 390]) await within(90, `Factory request drawer · ${lang} · ${width}`, run(lang, width));
  } finally {
    await browser.close();
  }
}
