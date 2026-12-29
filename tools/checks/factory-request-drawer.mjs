// F003: the open Factory request over its dimmed list, with only what the server has.
// After a build or with --dev, run through tools/app-local.mjs on an unused loopback port.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

const label = (ar, en) => ({ ar, en });
const product = label("هودي تجريبي", "Sample hoodie");
const trader = { id: "sample-trader", name: label("تاجر تجريبي", "Sample merchant"), city: label("نجران", "Najran"),
  category: label("ملابس", "Clothing"), rating: 4.4 };
const read = ["factory.request.read", "factory.request.quote"];
const withFiles = [...read, "factory.attachment.read"];
// In the order they are recorded. The page shows the newest first.
const steps = [["send", "2026-12-08T08:20:00Z"], ["review", "2026-12-08T11:05:00Z"], ["ready", "2026-12-09T05:30:00Z"]];

export default async function check({ origin, as, addPerson }) {
  async function request(requester, factory, files) {
    const [{ id }] = await as(null, `INSERT INTO manufacturing.requests (merchant_id, status, sent_at, factories, category,
        product_type, sku, quantity, sizes, color, fabric, print, notes, speed, packaging, requester)
      VALUES ('test-three','sent',now(),ARRAY['test-one'],$1,$1,'sample-987654',24500,'S/M/L/XL',$2,$3,$4,$5,'normal','custom',$6)
      RETURNING id`, [product, label("كحلي", "Navy"), label("قطن ثقيل", "Heavy cotton"), label("سلك سكرين", "Screen print"),
      "Synthetic note, line one\nline two", requester]);
    const [offer] = await as(null, `INSERT INTO manufacturing.offers (request_id, factory_id, factory, status, sent_at)
      VALUES ($1,'test-one',$2,'ready','2026-12-08T08:20:00Z') RETURNING id`, [id, factory]);
    for (const [action, at] of steps) await as(null, `INSERT INTO manufacturing.events
      (request_id, offer_id, merchant_id, side, actor, action, at) VALUES ($1,$2,'test-one','factory','fixture-maker',$3,$4)`,
    [id, offer.id, action, at]);
    for (const [position, [name, bytes]] of files.entries()) await as(null, `INSERT INTO souqak.files (id, merchant_id, purpose,
        parent_id, position, name, media_type, bytes, sha256, storage_key, scan, uploaded_by, upload_key)
      VALUES ($1,'test-three','manufacturing-attachment',$2,$3,$4,'application/pdf',$5,$6,$7,'clean','fixture',$8)`,
    [`f-${randomUUID()}`, id, position + 1, name, bytes, "a".repeat(64), randomUUID(), randomUUID()]);
    return offer.id;
  }
  const full = await request(trader, { minimumUnits: 200 }, [["pattern-sample.pdf", 3_355_443], ["print-sample.pdf", 20_480]]);
  const bare = await request(null, {}, []);
  const home = "/factory/home?view=protected&tab=requests&store=test-one";
  const browser = await chromium.launch();
  const shots = process.env.SOUQAK_SHOTS;
  if (shots) await mkdir(shots, { recursive: true });

  async function run(lang, width) {
    const person = await addPerson(`factoryDrawer${lang}${width}`);
    await as(null, "INSERT INTO souqak.memberships VALUES ($1,'test-one',true,$2)", [person.accountId, withFiles]);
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
    const reject = panel.getByRole("button", { name: t("رفض الطلب", "Reject request"), exact: true });

    await page.goto(`${origin}${home}&request=${full}`);
    await page.locator("#email").fill(person.email);
    await page.locator("#password").fill(person.password);
    await page.locator("#password").press("Enter");
    await expect(start).toBeVisible({ timeout: 30_000 });

    // What the server has.
    for (const text of [trader.name[lang], trader.category[lang], trader.city[lang], "4.4"]) await expect(merchant).toContainText(text);
    for (const text of ["24,500", "200", "Synthetic note, line one"]) await expect(panel).toContainText(text);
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
    await expect(reject).toBeDisabled();
    await expect(reject).toHaveAccessibleDescription(/\S/);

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
        .evaluateAll(all => {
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
        });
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
    assert.deepEqual(await panel.locator("a, button").evaluateAll(all => all
      .filter(one => one.getBoundingClientRect().height < 44 || one.getBoundingClientRect().width < 44).map(one => one.textContent)), []);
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
    await as(null, "ALTER FUNCTION souqak.open_file(text) RENAME TO open_file_off");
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
      await as(null, "ALTER FUNCTION souqak.open_file_off(text) RENAME TO open_file");
    }
    // They could be loaded again now, but a recheck by itself must not discard the draft.
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(total).toHaveValue("78.25");
    await retry.press("Enter");
    await expect(files.getByRole("listitem")).toHaveCount(2);
    await expect(says).toHaveCount(0);
    await expect(total).toHaveValue("78.25");
    await expect(files.getByRole("heading")).toBeFocused();

    // Nothing is made up for what the server does not have.
    await page.goto(`${origin}${home}&request=${bare}#factory-linked-request`);
    await expect(files).toContainText(t("لا توجد ملفات مرفقة.", "No files attached."));
    await expect(merchant).toHaveCount(0);
    await expect(panel).not.toContainText(t("الحد الأدنى للكمية", "Minimum quantity"));
    await expect(panel).not.toContainText(t("التقييم", "Rating"));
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
    for (const lang of ["ar", "en"]) for (const width of [1366, 390]) await run(lang, width);
  } finally {
    await browser.close();
  }
}
