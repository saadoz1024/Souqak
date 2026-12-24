// Every screen of the ledger on the started app (A1 and A2 of the plan): with data, empty, without the right and signed
// out, in Arabic and English, at 1440 and 390. The screens stand in all-screens.list.mjs, one line each.
//
//   npm run build && node tools/checks/all-screens.mjs            what exists must be right, nothing has to exist
//   node tools/checks/all-screens.mjs --until=2                   the screens of checkpoints 0 to 2 must exist and be right
//   node tools/checks/all-screens.mjs --dev --only='W03|V056'     without a build, only these screens
//   node tools/checks/all-screens.mjs --ledger                    prints the rows for the ledger, opens nothing
//
// It fails on: a fixed sample value shown as real, a control without a working handler that the list does not name, a
// console error, an axe finding, a dead link, data of a foreign store, and a private page that opens for a guest.
//
// How a fixed value is found. Each run puts one new random word behind the name of every product, brand and store in the
// database. Then (1) no known sample name may stand on a page without that word, (2) no text may lack it in a place where
// the others have it, (3) a page with data must show it, and (4) an empty page shows no figure but 0.
// Not found: a fixed text without a figure, in a place of its own, that is no known sample. Pictures are not judged.
//
// How a control is judged. React keeps the handlers on the element, so a button without one is known without a press.
// Then each different button is pressed once with the mouse, and something must happen. Everything that would write is
// answered 503 while pressing. What happens is not judged: that is the work of the screen's own check.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import screens, { frames } from "./all-screens.list.mjs";

const self = fileURLToPath(import.meta.url), root = join(self, "../../..");
const byId = new Map(screens.map(screen => [screen.id, screen]));
const base = screen => screen.page?.same ? base(byId.get(screen.page.same)) : screen;
const isOld = screen => !!base(screen).page?.old;
const deadOf = page => [...(page.dead ?? []), ...(page.frame ?? []).flatMap(name => frames[name])];

/** The list itself: all 140 drawn screens and the seven without a number, each once. */
function wholeList() {
  const wanted = Object.entries({ W: 51, V: 62, S: 18, F: 3, I: 6, N: 7 })
    .flatMap(([letter, last]) => Array.from({ length: last }, (_, n) => letter + String(n + 1).padStart(3, "0")));
  assert.deepEqual(screens.map(({ id }) => id).sort(), wanted.sort(), "every screen stands in the list once");
  for (const { id, checkpoint, kind, left, address, page } of screens) {
    assert.ok(Number.isInteger(checkpoint) && checkpoint >= 0 && checkpoint <= 5, id + ": a checkpoint from 0 to 5");
    assert.equal(!!page, kind.startsWith("works"), id + ": exactly the screens that work have a page to open");
    assert.equal(address === null, kind === "missing", id + ": exactly the missing ones have no address");
    if (kind !== "works") assert.ok(left, id + ": what is left out, and why");
    if (page?.same) assert.ok(byId.get(page.same)?.page, id + ": the screen it belongs to has a page");
  }
}

function ledger() {
  const cell = text => text.replaceAll("|", "\\|");
  console.log("| Number | Screen | Checkpoint | Address | State | Left out, and why | Check that proves it |\n|---|---|---|---|---|---|---|");
  for (const screen of screens) {
    const { id, checkpoint, name, kind, left, address, page } = screen;
    const words = [left, ...(page?.dead ?? []).map(([, why]) => why + "."), ...(page?.known ?? []).map(([, why]) => "Open fault: " + why + ".")].filter(Boolean).join(" ");
    const proof = !page ? "" : isOld(screen) && page.same ? `all-screens.mjs opens only its page (${page.same})` : ["all-screens.mjs", base(screen).page.proof].filter(Boolean).join(", ");
    console.log(`| ${[id, name, checkpoint, address ?? "none yet", kind, words, proof].map(value => cell(String(value))).join(" | ")} |`);
  }
  console.log("\nWithout a function on every page with this frame, and not repeated above:");
  for (const [frame, words] of Object.entries(frames)) for (const [, why] of words) console.log(`- ${frame}: ${why}.`);
}

function start() {
  const { values, positionals } = parseArgs({ allowPositionals: true,
    options: { until: { type: "string" }, only: { type: "string" }, ledger: { type: "boolean" }, dev: { type: "boolean" } } });
  wholeList();
  if (values.ledger) return ledger();
  if (values.until !== undefined) assert.match(values.until, /^[0-5]$/, "--until takes a checkpoint from 0 to 5");
  if (values.only) assert.ok(screens.some(({ id }) => new RegExp(values.only).test(id)), "--only fits no screen");
  const { status } = spawnSync(process.execPath, ["tools/app-local.mjs", positionals[0] ?? "3150", ...(values.dev ? ["--dev"] : []), relative(root, self)],
    { cwd: root, stdio: "inherit", env: { ...process.env, SOUQAK_UNTIL: values.until ?? "", SOUQAK_STEPS: values.only ?? "" } });
  process.exitCode = status ?? 1;
}

/** Names that belong to the drawings and samples. Read from their files, as long as these exist. */
function sampleNames() {
  const read = file => existsSync(join(root, file)) ? readFileSync(join(root, file), "utf8") : "";
  const found = [];
  for (const file of readdirSync(join(root, "lib")).filter(name => /^demo-.*\.ts$/.test(name)))
    for (const [, ar, en] of read("lib/" + file).matchAll(/(?:name|title):\s*\{\s*ar:\s*"([^"]+)",\s*en:\s*"([^"]+)"/g)) found.push(ar, en);
  for (const [, ar, en] of read("lib/data.ts").matchAll(/item\(\s*"[^"]+",\s*"([^"]+)",\s*"([^"]+)"/g)) found.push(ar, en);
  for (const [, ar, en] of (read("lib/labels.ts").split("export const stores")[1] ?? "").split("];")[0].matchAll(/label\("[^"]+", "([^"]+)", "([^"]+)"\)/g)) found.push(ar, en);
  const words = read("tools/demo/words.json");
  if (words) found.push(...Object.values(JSON.parse(words).names).flat(2));
  // One word can be a word of the page, and these are titles of pages.
  return [...new Set(found)].filter(name => /\S\s+\S/.test(name) && !/^(Manufacturing requests|طلبات التصنيع)$/.test(name));
}

/** Runs in the page: its texts and its controls. `find` answers the element of that control instead. */
function look({ area, marks, find }) {
  const shown = e => e.checkVisibility({ visibilityProperty: true });
  const own = e => [...e.childNodes].filter(({ nodeType }) => nodeType === 3).map(({ data }) => data).join(" ").replace(/\s+/g, " ").trim();
  const text = e => (e?.textContent ?? "").replace(/\s+/g, " ").trim();
  const marked = words => marks.some(mark => words.includes(mark));
  const place = e => {
    const steps = [];
    for (; e && e !== document.body; e = e.parentElement) {
      const row = e.matches("dl > div") ? [...e.parentElement.children].indexOf(e) : e.matches("td,th") ? e.cellIndex : "";
      steps.unshift(e.tagName.toLowerCase() + "." + [...e.classList].sort().join(".") + row);
    }
    return steps.join(">");
  };
  const whole = area ? document.querySelector(area) : document.body;
  if (!whole) return { gone: true };
  const main = area ? whole : document.querySelector("main") ?? document.body;
  const all = [...whole.querySelectorAll("*")].filter(e => !e.closest("script,style,nextjs-portal,[inert]") && shown(e));

  const texts = all.filter(e => !e.matches("option,svg *") && own(e)).map(e => ({ text: own(e), place: place(e), main: main.contains(e), marked: marked(own(e)) }));

  const props = e => e[Object.keys(e).find(key => key.startsWith("__reactProps$"))] ?? {};
  const has = (e, names) => names.some(name => typeof props(e)[name] === "function");
  const presses = ["onClick", "onPointerDown", "onPointerUp", "onMouseDown", "onMouseUp", "onKeyDown", "onTouchStart", "onTouchEnd"];
  const sends = form => !!form && (has(form, ["onSubmit"]) || form.hasAttribute("action") || form.method === "dialog" || !!props(form).action);
  const up = (e, names, end = null) => { for (; e && e !== end; e = e.parentElement) if (has(e, names)) return true; return false; };
  const nameOf = e => (e.getAttribute("aria-label")
    || (e.getAttribute("aria-labelledby") ?? "").split(" ").map(id => text(document.getElementById(id))).join(" ").trim()
    || (e.matches("input,select,textarea") ? text(e.labels?.[0]) || e.placeholder : text(e)) || e.title || e.name || "").replace(/\s+/g, " ").trim();
  const controls = [], seen = new Set();
  for (const e of all) {
    if (!e.matches("a,button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=switch],[role=option]")) continue;
    if (e.matches("option,select *")) continue;
    const name = nameOf(e), off = e.matches(":disabled"), waits = off || e.getAttribute("aria-disabled") === "true";
    let fault = "", href = null;
    if (e.matches("a[href]")) {
      const raw = e.getAttribute("href");
      if (raw.startsWith("#")) { if (raw.length < 2 || !document.getElementById(decodeURIComponent(raw.slice(1)))) fault = "a link to nothing"; }
      else if (e.origin === location.origin) href = e.pathname + e.search;
    } else if (e.matches("button")) {
      if (!has(e, presses) && !(e.type === "submit" && sends(e.form)) && !e.hasAttribute("popovertarget") && !e.hasAttribute("commandfor")) fault = "no handler";
    } else if (e.matches("input,select,textarea")) {
      if (!up(e, ["onChange", "onInput", "onClick"]) && !((e.name || e.type === "submit") && sends(e.form))) fault = "no handler";
    } else if (!e.matches("summary") && !up(e, presses)) fault = e.matches("a") ? "a link without an address" : "no handler";
    // One of a kind is enough: "Edit: this product", "Edit: that product".
    const key = place(e) + "|" + (marked(name) ? name.split(/[:،,]/)[0].replace(new RegExp(marks.join("|"), "g"), "") : name) + "|" + fault + waits;
    if (seen.has(key)) { if (href) controls.push({ name, href, twin: true }); continue; }
    seen.add(key);
    if (find === key) return e;
    controls.push({ key, name, fault: fault && (off ? "switched off, " : "") + fault, href, frame: !!e.closest("header,nav,footer") && !main.contains(e),
      // What is chosen already has nothing to do.
      press: !fault && !waits && !(e.type === "radio" && e.checked) && ![e.ariaPressed, e.ariaSelected, e.ariaCurrent].includes("true") && e.matches("button,summary,input[type=checkbox],input[type=radio],[role]:not(a[href])") });
  }
  if (find) return null;
  // Words in a menu that lead nowhere look like links.
  const words = all.filter(e => e.closest("header,nav,footer") && own(e) && !up(e.parentElement, presses, e.closest("header,nav,footer")) && !e.closest("a,button,label,select,p,h1,h2,h3,h4,h5,h6,small,address,[aria-current],[aria-hidden=true],[role=status],[role=alert]"))
    .map(e => text(e.closest("li") ?? e));
  return { texts, controls, words: [...new Set(words)], address: location.pathname + location.search };
}

export default async function check({ origin, people, as }) {
  wholeList();
  const { default: AxeBuilder } = await import("@axe-core/playwright"), { calm } = await import("./quick-presses.mjs"), { launch, settle } = await import("../frames/gallery.mjs");
  const until = process.env.SOUQAK_UNTIL ? Number(process.env.SOUQAK_UNTIL) : -1, only = new RegExp(process.env.SOUQAK_STEPS ?? "");
  const letters = first => first + Array.from({ length: 6 }, () => "bcdfghjklmnpqrstvwxz"[Math.floor(Math.random() * 20)]).join("");
  const goods = letters("zq"), house = letters("zs"), samples = sampleNames();
  const plain = store => store.replace(/\W/g, "");

  // The words of this run, a store without anything, and a person who works there.
  await as(null, "UPDATE souqak.products SET name_ar = name_ar || ' ' || $1, name_en = name_en || ' ' || $1, brand = brand || ' ' || $1, description_ar = description_ar || ' ' || $1, description_en = description_en || ' ' || $1", [goods]);
  await as(null, "INSERT INTO souqak.stores (id, active) VALUES ('test-empty', true)");
  await as(null, "INSERT INTO souqak.memberships SELECT $1, 'test-empty', true, permissions FROM souqak.memberships WHERE merchant_id = 'test-one' AND user_id = $2", [people.closedStore.accountId, people.vendor.accountId]);
  for (const { id } of await as(null, "SELECT id FROM souqak.stores")) {
    await as(null, "UPDATE souqak.stores SET label = $2 WHERE id = $1", [id, house + plain(id)]);
    await as(null, "UPDATE souqak.products SET store_label = $2 WHERE merchant_id = $1", [id, house + plain(id)]);
  }
  await as(null, "INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) SELECT id, merchant_id, 50, 1 FROM souqak.products WHERE merchant_id = 'test-two' ON CONFLICT DO NOTHING");

  const chosen = screens.filter(({ id, page }) => page && only.test(id)), opened = [...new Set(chosen.map(base))];
  const browser = await launch(), cookies = new Map(), found = new Map(), met = new Set(), links = new Map(), pressed = new Set();
  let views = 0, presses = 0;
  const began = Date.now(), since = () => Math.round((Date.now() - began) / 1000) + " s";
  /** A fault that the list names, or one of an old page, is told but fails only once the screen is due. */
  const isKnown = ({ id, text }) => {
    const { checkpoint, page } = byId.get(id);
    return checkpoint > until && (page.old || page.known?.some(([pattern]) => pattern.test(text)));
  };
  const say = (id, state, view, text) => {
    const key = `${id} ${state}: ${text}`;
    if (!found.has(key)) found.set(key, { id, text, views: new Set() });
    found.get(key).views.add(view);
  };

  async function device(who, lang, width) {
    const context = await browser.newContext({ viewport: { width, height: width > 500 ? 1024 : 844 }, reducedMotion: "reduce", ...(width < 500 && { isMobile: true, hasTouch: true }) });
    await context.addCookies([...(who ? cookies.get(who) : []), { name: "souqak-lang", value: lang, url: origin }]);
    context.setDefaultTimeout(15000);
    return context;
  }
  const goTo = async (page, address, waitUntil = "networkidle") => {
    const answer = await page.goto(origin + address, { waitUntil, timeout: 90000 });
    await settle(page);
    return answer;
  };
  const press = page => async name => {
    const button = page.getByRole("button", { name }).filter({ visible: true }).first();
    await calm(button);
    await button.click();
  };

  async function signIn(who) {
    const context = await browser.newContext(), page = await context.newPage();
    await goTo(page, "/sign-in?next=%2Fbasket");
    await page.fill("#email", people[who].email);
    await page.fill("#password", people[who].password);
    await page.press("#password", "Enter");
    await page.waitForURL(origin + "/basket", { timeout: 60000 });
    cookies.set(who, (await context.cookies()).filter(({ name }) => name !== "souqak-lang"));
    if (who === "shopper") await page.evaluate(async account => {
      const ask = async (path, body) => {
        const answer = await fetch(path, { headers: { "X-Souqak-Account": account, "Content-Type": "application/json" }, ...(body && { method: "POST", body: JSON.stringify(body) }) });
        if (!answer.ok) throw Error(`${path}: ${answer.status} ${await answer.text()}`);
        return (await answer.json()).result;
      };
      for (const [slug, quantity] of [["chair", 2], ["sweater", 1]])
        await ask("/api/shopper/basket", { revision: (await ask("/api/shopper/basket")).revision, change: { type: "quantity", slug, quantity } });
      await ask("/api/account/addresses", { key: crypto.randomUUID(), address: { country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null, building: null,
        buildingType: "villa", postalCode: "12345", phone: "0500000000", fullAddress: "The first street" } });
    }, people[who].accountId);
    await context.close();
  }

  /** The states of one screen, as [state, address, who, what a finding would be]. */
  function statesOf(page) {
    const at = state => page[state] ?? page.at, states = [["with data", page.at, page.who.data]];
    if (page.empty !== false) states.push(["empty", at("empty"), page.who.empty]);
    if (page.denied !== false) states.push(["without the right", at("denied"), page.who.denied]);
    if (page.guest !== false && page.who.data !== null) states.push(["signed out", page.at, null]);
    return states;
  }

  async function view({ id, page: entry }, [state, address, who], lang, width) {
    const at = `${lang} ${width}`, tell = text => say(id, state, at, text), context = await device(who, lang, width);
    try {
      const page = await context.newPage(), errors = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("console", line => line.type() === "error" && errors.push(line.text() + " " + (line.location().url ?? "").replace(origin, "")));
      const answer = await goTo(page, address);
      views++;
      if (state === "signed out" && entry.guest !== "opens") {
        if (page.url() !== origin + "/sign-in?next=" + encodeURIComponent(address)) tell("a guest lands on " + page.url().replace(origin, "") + ", not on the sign-in page with the way back");
        return;
      }
      if (answer.status() >= 400) return tell("the page answers " + answer.status());
      if (state === "with data") await entry.open?.(page, press(page));
      await settle(page);
      const seen = await page.evaluate(look, { area: entry.area, marks: [goods, house] });
      if (seen.gone) return tell("there is no " + entry.area);

      for (const error of errors) if (!entry.errors?.some(allowed => allowed.test(error))) tell("console error: " + error.split("\n")[0].slice(0, 300));
      const axe = new AxeBuilder({ page }).exclude("nextjs-portal");
      for (const { id: rule, nodes } of (await (entry.area ? axe.include(entry.area) : axe).analyze()).violations) tell(`axe ${rule}: ${nodes[0].target}${nodes.length > 1 ? ` and ${nodes.length - 1} more` : ""}`);

      // Fixed values.
      const fixed = text => entry.fixed?.some(allowed => allowed.test(text));
      const places = new Set(seen.texts.filter(({ marked }) => marked).map(({ place }) => place));
      for (const { text, place, marked } of seen.texts) {
        if (marked) continue;
        const known = samples.find(name => text.includes(name));
        if (known) tell(`the sample name "${known}" is not from the database`);
        else if (places.has(place) && !fixed(text)) tell(`"${text.slice(0, 60)}" stands where names from the database stand, and is none`);
      }
      const inside = seen.texts.filter(({ main }) => main), figure = ({ text }) => /[1-9١-٩]/.test(text) && !fixed(text);
      if (!inside.length) tell("nothing to read on the page");
      if (state === "with data" && entry.names !== false) {
        const wanted = entry.names === "store" ? house : goods;
        if (!inside.some(({ text }) => text.includes(wanted))) tell(`no name of a ${entry.names === "store" ? "store" : "product"} from the database`);
      }
      if (state === "empty" || state === "without the right") {
        for (const one of inside.filter(figure)) if (!one.marked) tell(`a figure although there is nothing: "${one.text.slice(0, 60)}"`);
        for (const { text } of inside) if (text.includes(goods) || state === "without the right" && text.includes(house + plain("test-one"))) tell(`data of a foreign store: "${text.slice(0, 60)}"`);
      }

      // Controls.
      const dead = deadOf(entry), named = name => dead.some(([pattern]) => pattern.test(name));
      for (const { name, fault, twin } of seen.controls) if (!twin && fault && !named(name)) tell(`"${name.slice(0, 60)}": ${fault}`);
      for (const word of seen.words) if (!named(word)) tell(`"${word.slice(0, 60)}" in a menu is no link`);
      for (const [pattern, why] of entry.dead ?? [])
        if ([...seen.words, ...seen.texts.map(({ text }) => text), ...seen.controls.filter(({ fault }) => fault).map(({ name }) => name)].some(name => pattern.test(name))) met.add(`${id}: ${why}`);
      await Promise.all([...new Set(seen.controls.map(({ href }) => href).filter(Boolean))].map(async href => {
        const key = who + " " + href;
        if (!links.has(key)) links.set(key, gate(async () => (await context.request.get(origin + href, { timeout: 90000 })).status()));
        const status = await links.get(key);
        if (status >= 400) tell(`the link to ${href} answers ${status}`);
      }));

      // Each different button once: all at 1440, at 390 only what is new there. The old pages go away, so nobody presses there.
      if (state !== "with data" || lang !== "en" || entry.old) return;
      const keys = [];
      for (const { key, name, frame, press: can } of seen.controls) {
        const once = frame ? key : id + key;
        if (can && !pressed.has(once)) { pressed.add(once); keys.push([key, name]); }
      }
      await pressAll(entry, () => ready(entry, address, who, lang, width), keys, tell);
    } catch (error) {
      tell("could not be looked at: " + error.message.split("\n").slice(0, 3).join(" "));
    } finally { await context.close(); }
  }

  /** The page once more for pressing: nothing that writes gets through, and `asked` tells whether anything was asked. */
  async function ready(entry, address, who, lang, width) {
    const context = await device(who, lang, width), page = await context.newPage(), heard = { asked: false }, mark = () => { heard.asked = true; };
    // Not until the network is quiet: that is half a second each time. The button itself is waited for.
    await goTo(page, address, "load");
    await entry.open?.(page, press(page));
    await page.route("**/*", route => { mark(); return ["GET", "HEAD"].includes(route.request().method()) ? route.continue() : route.fulfill({ status: 503, contentType: "application/json", body: "{}" }); });
    for (const event of ["popup", "filechooser", "framenavigated"]) page.on(event, mark);
    page.on("dialog", dialog => { mark(); void dialog.dismiss(); });
    await page.evaluate(() => {
      window.changes = 0;
      new MutationObserver(list => { if (list.some(({ target, attributeName }) => !(target === document.documentElement && attributeName === "data-hold"))) window.changes++; })
        .observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    });
    return { context, page, heard, start: page.url() };
  }

  /** One button after the other on one page. A fault counts only when a page opened anew shows it too. */
  async function pressAll(entry, open, keys, tell) {
    let now = null;
    const drop = async () => { await now?.context.close(); now = null; };
    try {
      for (const [key, name] of keys) {
        presses++;
        try {
          let fault = now ? await tryPress(now, entry, key, 1) : "new";
          if (fault) { await drop(); now = await open(); fault = await tryPress(now, entry, key, 50); }
          if (fault) tell(`"${name.slice(0, 60)}": ${fault}`);
          // Another page, or a window over this one: the next button starts anew.
          if (fault || now.page.url() !== now.start || await now.page.evaluate(() => window.changes === undefined || !!document.querySelector("dialog[open]"))) await drop();
        } catch (error) { tell(`"${name.slice(0, 60)}": could not be pressed: ${error.message.split("\n")[0]}`); await drop(); }
      }
    } finally { await drop(); }
  }

  /** Answers what is wrong, or nothing. */
  async function tryPress({ page, heard }, entry, key, tries) {
    let button = null;
    for (let n = 0; n < tries && !button; n++) {
      if (n) await page.waitForTimeout(100);
      button = (await page.evaluateHandle(look, { area: entry.area, marks: [goods, house], find: key })).asElement();
    }
    if (!button) return "is not there the second time";
    await page.waitForFunction(() => !("hold" in document.documentElement.dataset));
    await button.scrollIntoViewIfNeeded();
    // A box may be drawn by its label, with the input itself hidden behind it.
    const spot = await button.evaluate(e => {
      const box = [e, ...(e.labels ?? [])].map(one => one.getBoundingClientRect()).find(({ width, height }) => width > 4 && height > 4);
      if (!box) return null;
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2], top = document.elementFromPoint(x, y);
      return { x, y, covered: !(e.contains(top) || top?.closest("label")?.control === e || [...(e.labels ?? [])].some(label => label.contains(top))) };
    });
    // Only for the keyboard or a page without scripts: there is nothing to click.
    if (!spot) return "";
    if (spot.covered) return "lies under something else";
    await page.mouse.move(spot.x, spot.y);
    // What the button before it, or the mouse over this one, has changed must not count as an answer to this press.
    let quiet = false;
    for (let n = 0, before = -1; n < 12 && !quiet; n++) {
      const changes = await page.evaluate(() => window.changes);
      quiet = changes === before;
      before = changes;
      if (!quiet) await page.waitForTimeout(120);
    }
    if (!quiet && tries === 1) return "the page is never still";
    await button.evaluate(e => {
      const state = () => [e.checked, e.open, e.closest("details")?.open].join(), before = state(), changes = window.changes;
      window.answered = () => window.changes !== changes || state() !== before || ![e, document.body, null].includes(document.activeElement) && !e.labels?.length;
    });
    heard.asked = false;
    await page.mouse.down();
    await page.mouse.up();
    for (let n = 0; n < 15; n++) {
      if (heard.asked || await page.evaluate(() => window.answered?.() ?? true).catch(() => true)) return "";
      await page.waitForTimeout(100);
    }
    return "nothing happens when it is pressed";
  }

  /** At most `n` of these at once. */
  const limit = n => { let free = n; const line = []; return async work => {
    if (free) free--; else await new Promise(go => line.push(go));
    try { return await work(); } finally { const next = line.shift(); if (next) next(); else free++; }
  }; };
  const gate = limit(4), tabs = limit(Number(process.env.SOUQAK_TABS ?? 3));

  try {
    const wanted = new Set(opened.flatMap(({ page }) => statesOf(page).map(([, , who]) => who)).filter(Boolean));
    await Promise.all([...wanted].map(who => tabs(() => signIn(who))));
    console.log(`signed in ${wanted.size} people, ${since()}`);
    await Promise.all(opened.map(async screen => {
      const work = statesOf(screen.page).flatMap(state => ["en", "ar"].flatMap(lang => [1440, 390].map(width => [state, lang, width])));
      await Promise.all(work.map(one => tabs(() => view(screen, ...one))));
      console.log(`looked ${screen.id} ${screen.name}, ${since()}`);
    }));
  } finally { await browser.close(); }

  // What counts for each screen, also for those without a page.
  const faults = [...found].filter(([, one]) => !isKnown(one)), bad = new Set(faults.map(([, { id }]) => id)), flawed = new Set([...found.values()].map(({ id }) => id)), rows = screens.filter(({ id }) => only.test(id)), late = [];
  const verdict = screen => {
    const due = screen.checkpoint <= until;
    if (screen.page && bad.has(base(screen).id)) return "FAIL";
    if (due && (!screen.page || isOld(screen))) { late.push(`${screen.id} ${screen.name}: due at checkpoint ${screen.checkpoint}, but ${screen.page ? "still in the old look" : screen.kind === "missing" ? "not built" : "shows sample data"}`); return "FAIL"; }
    if (screen.page) return isOld(screen) ? "old look" : flawed.has(base(screen).id) ? "with known faults" : "right";
    return screen.kind === "missing" ? "not built" : "sample data";
  };
  const kinds = ["right", "with known faults", "old look", "FAIL", "sample data", "not built"], sums = Array.from({ length: 6 }, () => Object.fromEntries(kinds.map(kind => [kind, 0])));
  for (const row of rows) sums[row.checkpoint][verdict(row)]++;
  for (const [key, one] of [...found].sort()) console.log(`${isKnown(one) ? "known" : "FAIL"} ${key}  [${[...one.views].sort().join(", ")}]`);
  for (const { id, page } of opened) for (const [pattern, why] of page.known ?? [])
    if (![...found.values()].some(one => one.id === id && pattern.test(one.text))) console.log(`note  named as an open fault, but not seen: ${id}: ${why}`);
  for (const line of late) console.log("FAIL " + line);
  for (const line of opened.flatMap(({ id, page }) => (page.dead ?? []).map(([, why]) => `${id}: ${why}`)).filter(line => !met.has(line))) console.log("note  named as without a function, but not seen: " + line);
  sums.forEach((sum, n) => { if (Object.values(sum).some(Boolean)) console.log(`checkpoint ${n}: ` + kinds.map(kind => `${sum[kind]} ${kind}`).join(", ")); });
  console.log(`${rows.length} screens, ${rows.filter(({ page }) => page).length} with a real page, ${opened.length} pages opened in ${views} views, ${presses} buttons pressed, ${links.size} links followed`);
  if (faults.length || late.length) throw Error(`${faults.length + late.length} findings`);
  if (found.size) console.log(`${found.size} known faults, each fails once its screen is due`);
  console.log("all right");
}

if (process.argv[1] && resolve(process.argv[1]) === self) start();
