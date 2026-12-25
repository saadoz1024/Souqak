// Registering a business in a real browser: the choice (V002), the activity, the store and the address (V005 to V007), "sent" (V009).
//   node tools/app-local.mjs 3150 tools/checks/vendor-register.mjs          (after a build)
// SOUQAK_TEST_UPLOADS=1 also sends a logo. SOUQAK_SHOTS=<folder> keeps pictures. SOUQAK_STEPS=<pattern> runs only such cases.
// The page of the account (V003, V004) belongs to tools/checks/register.mjs. Here only its address is waited for.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { saveApplication, startApplication } from "../../lib/server/applications.ts";
import { png } from "../../tests/file-samples.ts";
import { launch, settle } from "../frames/gallery.mjs";
import { smallPresses } from "./supplier-browser.mjs";

const out = process.env.SOUQAK_SHOTS, wanted = new RegExp(process.env.SOUQAK_STEPS ?? "");
const at = step => "/vendor/register" + (step && "/" + step), signIn = step => "/sign-in?next=" + encodeURIComponent(at(step));
const words = {
  next: ["التالي", "Next"], back: ["السابق", "Back"], go: ["استمرار", "Continue"],
  activities: ["اختر نشاطًا واحدًا على الأقل.", "Choose at least one activity."], name: ["اكتب اسم متجرك.", "Enter your store name."],
  taken: ["هذا الرابط مستخدم. اختر رابطًا آخر.", "This link is taken. Choose another one."], building: ["اختر نوع المبنى.", "Choose the building type."],
  unknown: ["ليست في القائمة. نحفظها كما كتبتها.", "Not in the list. We save it as you wrote it."],
  lost: ["انقطع الاتصال.", "The connection broke."], stale: ["تغيّر طلبك في نافذة أخرى.", "Your application was changed in another window."],
  ended: ["انتهت جلستك.", "Your session has ended."], noUploads: ["رفع الشعار وصورة الغلاف غير متاح بعد.", "Uploading a logo and a cover is not available yet."],
  type: ["اختر صورة JPG أو PNG أو GIF.", "Choose a JPG, PNG or GIF picture."], change: ["تغيير نوع الحساب", "Change your kind of account"],
};
const titles = {
  "": ["ابدأ رحلتك مع التجارة الإلكترونية", "Start your e-commerce journey"], activity: ["اختر نشاطك", "Choose your business activity"],
  store: ["إعداد المتجر", "Set up your store"], address: ["حدد وجهة التسليم", "Set your delivery address"], sent: ["تم إرسال طلبك", "Your request has been sent"],
};
/** Who opens a page, and where they have to end. Null is a guest. */
const ways = [
  [null, "activity", signIn("activity")], [null, "store", signIn("store")], [null, "address", signIn("address")], [null, "sent", signIn("sent")],
  ["shopper", "activity", at("")], ["shopper", "address", at("")], ["shopper", "sent", "/vendor/start"],
  ["applicantNew", "", at("account") + "?kind=vendor"], ["applicantNew", "address", at("account") + "?kind=vendor"],
  ["applicantDraft", "", "/vendor/documents"], ["applicantDraft", "sent", "/vendor/start"],
  ["applicantChecking", "", "/vendor/start"], ["applicantChecking", "store", "/vendor/start"],
  ["applicantRefused", "", "/vendor/documents"], ["applicantRefused", "activity", "/vendor/start"], ["applicantApproved", "address", "/vendor/start"],
];

export default async function check({ origin, people, addPerson, applicants, uploads }) {
  if (out) mkdirSync(out, { recursive: true });
  await Promise.all([...Object.keys(titles).map(at), "/sign-in", "/vendor/start", "/api/account/sign-in", "/api/applications/none"].map(path => fetch(origin + path, { redirect: "manual" }).then(answer => answer.text())));
  const browser = await launch(), sessions = new Map(), failures = [], cases = [];
  let passed = 0;
  const lands = (page, wantedPath) => page.waitForURL(url => url.pathname + (wantedPath.includes("?") ? url.search : "") === wantedPath, { timeout: 60_000, waitUntil: "commit" });

  async function enter(name) {
    const context = await browser.newContext(), page = await context.newPage();
    await page.goto(origin + "/sign-in?next=%2Fvendor%2Fstart");
    await settle(page);
    await page.fill("#email", people[name].email);
    await page.fill("#password", people[name].password);
    await page.press("#password", "Enter");
    await page.waitForURL(url => url.pathname !== "/sign-in", { timeout: 60_000 });
    const cookies = await context.cookies();
    await context.close();
    return cookies;
  }
  /** Sign in once for each person: five tries a minute are allowed. */
  const session = name => { if (!sessions.has(name)) sessions.set(name, enter(name)); return sessions.get(name); };

  async function open(name, lang, width, step) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([...(name ? await session(name) : []).filter(one => one.name !== "souqak-lang"), { name: "souqak-lang", value: lang, url: origin }]);
    const page = await context.newPage(), errors = [], sent = [], n = lang === "ar" ? 0 : 1, main = page.locator("main");
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", entry => entry.type() === "error" && errors.push(entry.text()));
    page.on("request", request => request.method() === "POST" && request.url().includes("/api/applications/") && sent.push(request.postDataJSON()?.step));
    await page.goto(origin + at(step));
    return { context, page, errors, sent, main, n, next: main.getByRole("button", { name: words.next[n], exact: true }), says: key => main.getByText(words[key][n]).first().waitFor(),
      shows: key => main.getByRole("heading", { level: 1, name: titles[key][n], exact: true }).waitFor(), focus: id => page.waitForFunction(id => document.activeElement?.id === id, id),
      holds: (id, value) => page.waitForFunction(([id, value]) => document.getElementById(id)?.value === value, [id, value]) };
  }
  const shot = (page, name) => out && page.screenshot({ path: `${out}/${name}.png`, fullPage: true });

  /** A person of our own who has done the first steps, by the same server functions that the app uses. */
  async function begin(name, steps) {
    const good = result => { if (!result.ok) throw Error("Test application: " + JSON.stringify(result)); return result.value; };
    const person = applicants.reach((await addPerson(name)).accountId);
    let mine = good(await startApplication(person, "vendor"));
    for (const [step, value] of Object.entries({ person: { fullName: "Test Vendor", phone: "+966500000000", language: "ar" }, ...steps })) mine = good(await saveApplication(person, mine.id, mine.revision, step, value));
    return () => applicants.read(person.accountId);
  }

  async function healthy(page, errors, width) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "no sideways scrolling");
    assert.deepEqual(await page.evaluate(() => [...document.images].filter(i => i.complete && !i.naturalWidth).map(i => i.src)), [], "no broken picture");
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main form, main label")].flatMap(box => {
      const edge = box.getBoundingClientRect();
      return [...box.querySelectorAll("*")].filter(e => e.checkVisibility() && !e.closest("[class*=spoken], input") && (e.getBoundingClientRect().left < edge.left - 1 || e.getBoundingClientRect().right > edge.right + 1)).map(e => e.textContent || e.tagName);
    })), [], "nothing reaches out of its box");
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("main *")].filter(e => e.childElementCount === 0 && e.textContent.trim() && !e.closest("[class*=spoken],[aria-hidden=true]") && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "visible").map(e => e.textContent)), [], "no cut words");
    if (width < 1100) assert.deepEqual(await page.evaluate(smallPresses, "main"), [], "a press lands on at least 44 x 44 px");
    assert.deepEqual((await new AxeBuilder({ page }).include("main").analyze()).violations.map(v => v.id + ": " + v.nodes[0].html.slice(0, 140)), []);
    assert.deepEqual(errors, []);
  }
  /** The cards of the choice (V002): none stands half empty, no title touches its round choice, and above the phone three stand beside each other. */
  async function filled(page, width) {
    const rows = await page.evaluate(() => Object.values(Object.groupBy(document.querySelectorAll("main label:has(input[type=radio])"), card => Math.round(card.getBoundingClientRect().top))).map(row => row.length));
    if (width > 760) assert.deepEqual(rows, [3, 2], "three cards, then two");
    for (const [value, band, below, beside] of await page.evaluate(() => [...document.querySelectorAll("main label:has(input[type=radio])")].map(card => {
      const words = node => { const range = document.createRange(); range.selectNodeContents(node); return range.getBoundingClientRect(); };
      const edge = card.getBoundingClientRect(), round = card.querySelector("input").getBoundingClientRect(), [title, text] = [...card.querySelectorAll("span")].map(words);
      const parts = [round, card.querySelector("img")?.getBoundingClientRect(), title, text].filter(Boolean).sort((a, b) => a.top - b.top);
      let reached = edge.top, band = 0;
      for (const { top, bottom } of [...parts, { top: edge.bottom, bottom: edge.bottom }]) { band = Math.max(band, top - reached); reached = Math.max(reached, bottom); }
      return [card.querySelector("input").value, band, title.top - round.bottom, Math.max(title.left - round.right, round.left - title.right)].map(one => typeof one === "number" ? Math.round(one) : one);
    }))) {
      assert.ok(band <= 48, `${value}: ${band} px of the card hold nothing`);
      assert.ok(below >= 4 || beside >= 16, `${value}: the title stands ${beside} px beside the round choice`);
    }
  }
  /** The same, and a picture stands on its card's own colour. */
  async function cards(page, width) {
    await filled(page, width);
    for (const input of await page.locator("main label:has(img) input[type=radio]").all()) {
      await input.check();
      const picture = input.locator("xpath=../img");
      await picture.scrollIntoViewIfNeeded();
      const box = await picture.boundingBox(), drawn = await page.screenshot({ clip: { x: Math.floor(box.x) - 4, y: Math.floor(box.y) - 4, width: Math.ceil(box.width) + 8, height: 12 } });
      // Two pixels inside the picture along its top, where none of them has anything drawn, against the card beside it.
      const steps = await page.evaluate(async data => {
        const map = await createImageBitmap(new Blob([Uint8Array.from(atob(data), one => one.charCodeAt(0))])), at = new OffscreenCanvas(map.width, map.height).getContext("2d");
        at.drawImage(map, 0, 0);
        const colour = (x, y) => [...at.getImageData(x, y, 1, 1).data], card = colour(1, 1);
        return Math.max(...Array.from({ length: map.width - 12 }, (_, x) => colour(x + 6, 6)).flatMap(one => one.map((part, i) => Math.abs(part - card[i]))));
      }, drawn.toString("base64"));
      assert.ok(steps <= 2, `${await input.inputValue()}: the picture's ground is ${steps} steps away from the colour of its chosen card`);
    }
    // In forced colours the ground can be black, and multiplied with black a picture is gone.
    await page.emulateMedia({ forcedColors: "active" });
    assert.deepEqual(await page.locator("main label img").evaluateAll(all => all.map(one => getComputedStyle(one).mixBlendMode).filter(one => one !== "normal")), [], "a picture in forced colours");
    await page.emulateMedia({ forcedColors: "none" });
    await page.locator("main input[value=vendor]").check();
  }
  const add = (id, work) => wanted.test(id) && cases.push([id, work]);

  for (const lang of ["ar", "en"]) {
    // From the first width above the phone (761) until a card is as wide as drawn (914) the titles break in other places.
    add(`kinds-between-${lang}`, async () => {
      const { context, page, errors, shows } = await open("shopper", lang, 1440, "");
      await shows("");
      for (const width of [761, 800, 820, 834, 867, 900, 913, 914]) {
        await page.setViewportSize({ width, height: 1024 });
        await settle(page);
        await shot(page, `register-kinds-${lang}-${width}`);
        await filled(page, width);
        await healthy(page, errors, width);
      }
      await context.close();
    });
    for (const width of [1440, 1280, 1024, 768, 390, 360]) for (const step of Object.keys(titles)) add(`page-${step || "kinds"}-${lang}-${width}`, async () => {
      const { context, page, errors, main, n, shows, holds } = await open({ "": "shopper", sent: "applicantChecking" }[step] ?? "applicantMore", lang, width, step);
      await shows(step);
      await settle(page);
      await shot(page, `register-${step || "kinds"}-${lang}-${width}`);
      assert.equal(await page.locator("html").getAttribute("dir"), n ? "ltr" : "rtl");
      // What was saved before stands in the fields. The five choices of the approved page, and the merchant is chosen first.
      if (step === "") assert.deepEqual(await main.getByRole("radio").evaluateAll(all => all.map(one => [one.value, one.checked])), [["investor", false], ["vendor", true], ["customer", false], ["supplier", false], ["factory", false]]);
      if (step === "") await cards(page, width);
      if (step === "activity") assert.deepEqual(await main.locator("input:checked").evaluateAll(all => all.map(one => one.value)), ["home"]);
      if (step === "store") for (const pair of [["name", "بيت الخشب"], ["link", "wood-ask"], ["description", "متجر تجريبي"]]) await holds(...pair);
      if (step === "address") for (const pair of [["postalCode", "12345"], ["city", "Riyadh"], ["buildingType", "office"], ["fullAddress", "Example street 1"]]) await holds(...pair);
      if (step === "store" && !uploads) assert.equal(await main.getByText(words.noUploads[n]).count(), 1, "it says that a logo cannot be sent yet");
      await healthy(page, errors, width);
      await context.close();
    });

    add(`ways-${lang}`, async () => {
      for (const [name, step, end] of ways) {
        const { context, page } = await open(name, lang, 1440, step);
        await lands(page, end).catch(() => assert.fail(`${name ?? "guest"} on ${at(step)}: ${page.url()} instead of ${end}`));
        await context.close();
      }
    });
    add(`choice-${lang}`, async () => {
      for (const [press, end] of [[null, at("account") + "?kind=vendor"], ["ArrowDown", "/register"]]) {
        const { context, page, main, n, shows } = await open(null, lang, 390, "");
        await shows("");
        await settle(page);
        // With the keyboard only.
        await main.locator("input:checked").focus();
        if (press) await page.keyboard.press(press);
        await main.getByRole("button", { name: words.go[n], exact: true }).press("Enter");
        await lands(page, end);
        await context.close();
      }
    });
    // Whoever chose the wrong kind: from the activity back to the choice, where their own kind is marked. Nothing changes before the page of the account.
    for (const width of [1440, 390]) add(`again-${lang}-${width}`, async () => {
      const me = `again-${lang}-${width}`, read = await begin(me, {}), { context, page, errors, main, n, shows } = await open(me, lang, width, "activity");
      await shows("activity");
      await settle(page);
      await shot(page, `register-activity-draft-${lang}-${width}`);
      await healthy(page, errors, width);
      await main.getByRole("link", { name: words.change[n], exact: true }).click();
      await lands(page, at("") + "?again=1");
      await shows("");
      await settle(page);
      assert.deepEqual(await main.locator("input:checked").evaluateAll(all => all.map(one => one.value)), ["vendor"]);
      assert.equal(await main.getByText(["أنت تسجّل كتاجر.", "You are registering as a merchant."][n]).count(), 1, "the page says what they are now");
      await shot(page, `register-again-${lang}-${width}`);
      await healthy(page, errors, width);
      const go = main.getByRole("button", { name: words.go[n], exact: true });
      await go.click();
      await lands(page, at("activity"));
      await page.goto(origin + at("") + "?again=1");
      await settle(page);
      await main.locator("input[value=supplier]").check();
      await go.click();
      await lands(page, at("account") + "?kind=supplier");
      assert.equal((await read()).kind, "vendor");
      await context.clearCookies({ name: /session/ });
      await page.goto(origin + at("") + "?again=1");
      await lands(page, "/sign-in?next=" + encodeURIComponent(at("") + "?again=1"));
      await context.close();
    });
    // A finished draft always lands on its documents, so the way back stands there too.
    for (const width of [1440, 390]) add(`again-documents-${lang}-${width}`, async () => {
      const { context, page, errors, main, n, shows } = await open("applicantDraft", lang, width, "");
      await lands(page, "/vendor/documents");
      const change = main.getByRole("link", { name: words.change[n], exact: true });
      await change.waitFor();
      await settle(page);
      assert.equal(await main.getByText(["أنت تسجّل كتاجر.", "You are registering as a merchant."][n]).count(), 1, "the page says what they are now");
      await shot(page, `register-documents-draft-${lang}-${width}`);
      const invites = ["قم بإسقاط ملفاتك هنا، أو انقر للتصفح", "Drop your files here, or click to browse"][n], closed = ["رفع الملفات غير متاح بعد", "Uploading files is not available yet"][n];
      assert.deepEqual([await main.getByText(invites, { exact: true }).count(), await main.getByText(closed, { exact: true }).count()], uploads ? [1, 0] : [0, 1], "the box asks for files only while it takes them");
      await healthy(page, errors, width);
      await change.click();
      await lands(page, at("") + "?again=1");
      await shows("");
      await context.close();
    });
    add(`keyboard-${lang}`, async () => {
      for (const step of ["activity", "store", "address"]) {
        const { context, page, shows } = await open("applicantMore", lang, 390, step);
        await shows(step);
        await settle(page);
        const all = await page.evaluate(() => [...document.querySelectorAll("main a, main button, main input, main select, main textarea")].filter(e => e.checkVisibility() && !e.disabled).map((e, i) => (e.dataset.stop = i, e.id || e.value || e.textContent.trim())));
        const seen = [];
        for (let press = 0; press < 60 && seen.length < all.length; press++) {
          await page.keyboard.press("Tab");
          const here = await page.evaluate(() => {
            const e = document.activeElement, b = e.getBoundingClientRect(), ring = one => one && (getComputedStyle(one).outlineStyle !== "none" && parseFloat(getComputedStyle(one).outlineWidth) > 0 || getComputedStyle(one).boxShadow !== "none");
            return e.dataset.stop === undefined ? null : { stop: +e.dataset.stop, ring: [e, e.parentElement, e.closest("label")].some(ring), inView: b.bottom > 0 && b.top < innerHeight };
          });
          if (here) { assert.ok(here.ring, "a visible ring on " + all[here.stop]); assert.ok(here.inView, "in view: " + all[here.stop]); seen.push(here.stop); }
        }
        assert.deepEqual(seen, all.map((_, i) => i), step + ": every stop once, in page order");
        await context.close();
      }
    });

    for (const width of [1440, 390]) add(`journey-${lang}-${width}`, async () => {
      const me = `registers-${lang}-${width}`, link = `shop-${lang}-${width}`, read = await begin(me, {});
      const { context, page, errors, sent, main, n, next, says, shows, focus, holds } = await open(me, lang, width, "");
      await lands(page, at("activity"));
      await shows("activity");
      await settle(page);
      await next.click();
      await says("activities");
      await focus("activities");
      assert.deepEqual(sent, [], "nothing is sent without a choice");
      await main.locator("input[value=toys]").check();
      await main.locator("input[value=home]").check();
      await next.dblclick();
      await lands(page, at("store"));
      assert.deepEqual(sent, ["activities"], "two quick presses save once");

      await shows("store");
      await settle(page);
      await next.click();
      await says("name");
      await focus("name");
      assert.deepEqual(await main.locator("[aria-invalid=true]").evaluateAll(all => all.map(one => one.id)), ["name", "link", "description"]);
      await shot(page, `register-store-wrong-${lang}-${width}`);
      await page.fill("#name", "متجر النور");
      await page.fill("#link", `Shop ${lang} ${width}`);
      await holds("link", link);
      assert.ok((await main.locator("#link-note").innerText()).includes("/stores/" + link), "the whole address is shown");
      await page.fill("#link", "wood-approve");
      await page.fill("#description", "هدايا وألعاب");
      // A reload loses nothing that was typed.
      await page.reload();
      await holds("name", "متجر النور");
      await holds("link", "wood-approve");
      await settle(page);
      await next.click();
      await says("taken");
      await focus("link");
      errors.length = 0;
      await page.fill("#link", link);
      assert.equal(await main.getByText(words.taken[n]).count(), 0, "the message goes once the link is changed");
      await next.click();
      await lands(page, at("address"));

      await shows("address");
      await settle(page);
      await next.click();
      await says("building");
      await focus("postalCode");
      assert.deepEqual(await main.locator("[aria-invalid=true]").evaluateAll(all => all.map(one => one.id)), ["postalCode", "city", "buildingType", "fullAddress"]);
      await page.fill("#postalCode", "١٢٣٤٥");
      await holds("postalCode", "12345");
      const city = page.locator("#city"), list = main.getByRole("listbox");
      await city.pressSequentially("qqq");
      await says("unknown");
      await city.press("Escape");
      assert.equal(await city.getAttribute("aria-expanded"), "false", "Escape closes the list");
      await city.fill("");
      await city.pressSequentially(["ريا", "riy"][n]);
      await list.getByRole("option").first().waitFor();
      await shot(page, `register-city-${lang}-${width}`);
      await city.press("ArrowDown");
      await city.press("Enter");
      await holds("city", ["الرياض", "Riyadh"][n]);
      assert.equal(await list.count(), 0);
      await page.selectOption("#buildingType", "office");
      await page.fill("#fullAddress", "شارع المثال 1");
      // Back and forward again: the store is as it was saved, and this page as it was typed.
      await main.getByRole("link", { name: words.back[n], exact: true }).click();
      await lands(page, at("store"));
      await holds("name", "متجر النور");
      await page.goto(origin + at("address"));
      await holds("fullAddress", "شارع المثال 1");
      await settle(page);
      await healthy(page, errors, width);
      // The answer gets lost on its way back. The same press again is safe.
      await page.route("**/api/applications/*", async route => { await route.fetch(); await route.abort(); }, { times: 1 });
      await next.click();
      await says("lost");
      await next.click();
      await lands(page, "/vendor/documents");
      const { steps, status } = await read();
      assert.deepEqual([status, [...steps.activities].sort(), steps.store.name, steps.store.link, steps.store.description], ["draft", ["home", "toys"], "متجر النور", link, "هدايا وألعاب"]);
      assert.deepEqual([steps.address.country, steps.address.postalCode, steps.address.city, steps.address.buildingType, steps.address.fullAddress], ["sa", "12345", ["الرياض", "Riyadh"][n], "office", "شارع المثال 1"]);
      await context.close();
    });

    add(`windows-${lang}`, async () => {
      const me = "windows-" + lang, read = await begin(me, {}), first = await open(me, lang, 1440, "activity"), second = await open(me, lang, 390, "activity");
      for (const { page, shows } of [first, second]) { await shows("activity"); await settle(page); }
      await first.main.locator("input[value=home]").check();
      await first.next.click();
      await lands(first.page, at("store"));
      await second.main.locator("input[value=toys]").check();
      await second.next.click();
      await second.says("stale");
      assert.deepEqual((await read()).steps.activities, ["home"], "the older window does not write over the newer one");
      await second.context.clearCookies({ name: /session/ });
      await second.next.click();
      await second.says("ended");
      assert.equal(await second.main.getByRole("alert").getByRole("link").getAttribute("href"), signIn("activity"));
      assert.ok(await second.main.locator("input[value=toys]").isChecked(), "what was chosen stays");
      await first.context.close();
      await second.context.close();
    });
    if (uploads) add(`pictures-${lang}`, async () => {
      const me = "pictures-" + lang, read = await begin(me, { activities: ["home"] }), { context, page, errors, main, n, next, says, shows } = await open(me, lang, 390, "store");
      // The built app has no storage, on purpose, so its page hides the two fields. Only this page is told that uploads are open.
      await context.route(url => url.pathname === at("store"), async route => {
        const response = await route.fetch(), body = await response.text();
        await route.fulfill({ response, body: body.replace(/(uploadsOpen\\*":)false/g, "$1true") });
      });
      await page.reload();
      await shows("store");
      await settle(page);
      await page.setInputFiles("#coverId", { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("text") });
      await says("type");
      errors.length = 0;
      await page.setInputFiles("#logoId", { name: "logo.png", mimeType: "image/png", buffer: png(700, 700) });
      await main.getByText("logo.png", { exact: true }).waitFor();
      await shot(page, `register-logo-${lang}`);
      await page.fill("#name", "متجر الصور");
      await page.fill("#link", "pictures-" + lang);
      await page.fill("#description", "صور");
      await next.click();
      await lands(page, at("address"));
      assert.ok((await read()).steps.store.logoId, "the logo belongs to the application: " + ["شعار", "logo"][n]);
      await context.close();
    });
  }
  assert.ok(cases.length, "no case has such a name");

  try {
    await Promise.all([1, 2, 3].map(async () => {
      for (let one; (one = cases.shift());) {
        const [id, work] = one;
        try { await work(); passed++; console.log("ok   " + id); } catch (error) { failures.push(id); console.log("FAIL " + id + "\n     " + error.message.split("\n").slice(0, 9).join("\n     ") + "\n     " + error.stack.match(/vendor-register\.mjs:\d+/g)?.[0]); }
      }
    }));
  } finally { await browser.close(); }
  console.log(`${passed} of ${passed + failures.length} passed`);
  assert.deepEqual(failures, []);
}
