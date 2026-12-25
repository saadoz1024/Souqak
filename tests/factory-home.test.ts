// F001, the factory's home. The whole page is drawn without Next: the real server functions ask a stand-in for the database, and only the
// session is made up. So a wrong question to the server turns a case red here too.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { text } from "node:stream/consumers";
import test, { after, beforeEach } from "node:test";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { prerenderToNodeStream } from "react-dom/static";
import "./fixtures/draw.ts";
import { homeAddress, part } from "../lib/factory-home.ts";

type Lang = "ar" | "en";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const everyRight = ["factory.request.read", "factory.request.quote", "factory.report.read"];
const state = { lang: "ar" as Lang, rights: everyRight, name: { ar: "مصنع البرعم", en: "Sprout Factory" }, doors: [] as string[], questions: [] as [string, unknown][], answers: {} as Record<string, object | null> };
Object.assign(globalThis, { factoryHomeTest: state, factoryHomeDoor: door });

/** The session: as openFactory answers. `null` in place of an answer is a database that fails. */
function door(asked: string, right: string) {
  state.doors.push(right);
  if (!state.rights.includes(right)) return { kind: "denied" };
  return { kind: "open", business: { id: "fab-one", name: state.name, permissions: state.rights }, member: { accountId: id(1), merchantId: "fab-one",
    memberships: [{ userId: id(1), merchantId: "fab-one", active: true, permissions: state.rights }],
    async query(sql: string, values: unknown[]) {
      const name = /SELECT \w+\.(\w+)\(/.exec(sql)![1]!, wanted = values.map(value => typeof value === "string" && value.startsWith("{") ? JSON.parse(value) : value);
      state.questions.push([name, wanted]);
      const answer = state.answers[name === "list_offers" ? "list_" + wanted[1].status : name];
      if (!answer) throw Object.assign(Error("no answer"), { code: "57P01" });
      return { rows: [{ answer: { outcome: "ok", ...answer } }] };
    } } };
}

const stand = (code: string) => ({ shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(code) });
const browserFile = (url: string) => /\/components\/.*\.tsx$/.test(url) && /^\s*"use client"/.test(readFileSync(fileURLToPath(url), "utf8"));
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "next/headers") return stand("export const cookies = async () => ({ get: () => ({ value: factoryHomeTest.lang }), getAll: () => [] }), headers = async () => new Headers()");
    if (specifier === "next/navigation") return stand("export const redirect = to => { throw Error('to ' + to) }, useRouter = () => ({ push() {}, refresh() {} })");
    if (specifier.endsWith("/server/factory-page")) return stand("export const openFactory = async (_, asked, right) => factoryHomeDoor(asked, right), "
      + "factoryHeader = async (_, kind, here) => ({ products: null, categories: [], visitor: 'in', owner: null, first: null, here })");
    const file = context.parentURL?.includes("/app/") && specifier.startsWith(".")
      && [".tsx", ".ts"].map(end => new URL(specifier + end, context.parentURL)).find(url => existsSync(url));
    // As Next runs a page: out of a "use client" file the server gets only a reference to each name.
    if (file && context.parentURL!.endsWith("?tab") && browserFile(file.href)) return { shortCircuit: true, url: file.href + "?reference" };
    return file ? { shortCircuit: true, url: file.href } : next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith("?tab")) return next(url.slice(0, -4), context);
    if (!url.endsWith("?reference")) return next(url, context);
    const names = [...readFileSync(fileURLToPath(url.slice(0, -10)), "utf8").matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map(([, name]) => name);
    return { format: "module", shortCircuit: true, source: names.map(name => `export const ${name} = () => {};`).join("\n") };
  },
});
after(() => hooks.deregister());
const pageFile = new URL("../app/(store)/factory/home/page.tsx", import.meta.url).href;
const { default: HomePage } = await import(pageFile);

const row = (n: number, more: object = {}) => ({ id: id(n), number: String(1000 + n), status: "new", sentAt: "2026-12-20T09:00:00Z", quantity: 80, minimumUnits: 50, sku: null, sizes: "S, M", picture: null,
  productType: { ar: "حقيبة قماش", en: "Canvas tote" }, color: { ar: "أبيض", en: "White" }, trader: { name: { ar: "ركن الورق", en: "Paper Corner" }, city: { ar: "جدة", en: "Jeddah" } }, ...more });
const list = (total: number, items: object[], counts: object = {}) => ({ page: 1, pageSize: 20, total, averageDays: null, skus: [], items,
  counts: { new: 7, review: 2, ready: 3, progress: 14, completed: 21, cancelled: 4, ...counts } });
const product = (n: number, more: object = {}) => ({ productType: { ar: `منتج ${n}`, en: `Product ${n}` }, category: { ar: `فئة ${n}`, en: `Category ${n}` }, requests: 20 - n, units: 480 - n, ...more });
const notice = (n: number, more: object = {}) => ({ id: id(100 + n), kind: "factory.request.new", topic: "production", important: false, titleAr: `عنوان ${n}`, titleEn: `Title ${n}`, textAr: `نص ${n}`, textEn: `Text ${n}`, at: "2026-12-21T21:30:00Z", read: false, ...more });
const figures = (mostRequested: object[]) => ({ figures: { from: "2026-11-26", to: "2026-12-25", total: 900, states: { new: 901, production: 902, completed: 903 }, mostRequested } });
const none = { new: 0, review: 0, ready: 0, progress: 0, completed: 0, cancelled: 0 };

beforeEach(() => Object.assign(state, { lang: "ar", rights: everyRight, name: { ar: "مصنع البرعم", en: "Sprout Factory" }, doors: [], questions: [], answers: {
  list_new: list(7, [row(1), row(2)]), list_production: list(9, [row(50, { status: "production", number: "5050" })]),
  report_factory_figures: figures([product(1), product(2)]), list_notifications: { items: [notice(1), notice(2)], next: null, unread: 2 } } }));

/** The part of the page inside its frame, and its words without the tags. */
async function draw(lang: Lang = "en") {
  state.lang = lang;
  const { prelude } = await prerenderToNodeStream(await HomePage({ searchParams: Promise.resolve({ store: "fab-one" }) }) as ReactNode);
  // React sends the notice "Loading…" in the frame first, and what the page waits for behind it.
  const whole = (await text(prelude)).replace(/<script[\s\S]*?<\/script>/g, ""), late = whole.indexOf('<div hidden id="S:0">'), html = whole.slice(late < 0 ? whole.indexOf("<main") : late);
  assert.doesNotMatch(html, /MISSING-|undefined|\[object|NaN|null/);
  assert.match(whole, /href="\/factory\/home\?store=fab-one" aria-current="page"/);
  return { html, first: whole.slice(whole.indexOf("<main"), late), words: html.replace(/<!--[\s\S]*?-->/g, "").replace(/<\/?bdi>/g, "").replace(/<[^>]+>/g, "|").replace(/&#x27;/g, "'").replace(/\|[\s|]*/g, "|") };
}
const link = (address: string) => `href="/factory/requests?store=fab-one${address && "&amp;status=" + address}"`;

test("the tab has the name of the page, in both languages", async () => {
  const { generateMetadata } = await import(pageFile + "?tab");
  const tab = async (lang: Lang) => { state.lang = lang; return (await generateMetadata()).title; };
  assert.deepEqual([await tab("ar"), await tab("en")], ["سوقك | الرئيسية", "Souqak | Home"]);
  assert.deepEqual([homeAddress(), homeAddress("a&b")], ["/factory/home", "/factory/home?store=a%26b"]);
});

test("the numbers are the server's, and each one leads to the same requests", async () => {
  const { first, html, words } = await draw();
  assert.match(first, /<h1>Home<\/h1>.*aria-busy="true"><p role="status">Loading…</);
  assert.ok(words.includes("|Welcome, Sprout Factory|"), words.slice(0, 200));
  // 7 new, 14 in progress, 21 completed and 4 cancelled. The report's numbers are of 30 days and stand nowhere.
  assert.ok(words.includes("|Total requests|46|Completed requests|21|New requests|7|In production|9|"), words.slice(0, 400));
  assert.doesNotMatch(words, /90[0-3]|5050/);
  const summary = html.slice(html.indexOf("<ul"), html.indexOf("</ul>"));
  assert.deepEqual([...summary.matchAll(/href="[^"]+"/g)].map(String), ["", "completed", "new", "production"].map(link));
  assert.deepEqual(state.questions.sort(([a, b], [c, d]) => (a + JSON.stringify(b)).localeCompare(c + JSON.stringify(d))), [
    ["list_notifications", ["fab-one", null, null, null, null, "4"]], ["list_offers", ["fab-one", { status: "new" }]], ["list_offers", ["fab-one", { status: "production" }]], ["report_factory_figures", [{ days: 30 }]]]);
  // Drawn without anything behind them.
  for (const lang of ["ar", "en"] as const) assert.doesNotMatch((await draw(lang)).words, /revenue|SAR|New request\||Reports|إيراد|ر\.س|طلب جديد\||التقارير/i);
});

test("the lists, in both languages", async () => {
  const { words, html } = await draw("ar");
  assert.ok(words.includes("|أهلاً، مصنع البرعم|"));
  assert.ok(words.includes("|#1001|ركن الورق|جدة|حقيبة قماش|S, M · أبيض|80 قطعة|جديد|20 ديسمبر 2026|"), words);
  assert.ok(words.includes("|منتج 1|فئة 1|19|479 قطعة|منتج 2|"), words);
  // Half past nine in the evening in London is the next day in Riyadh.
  assert.ok(words.includes("|عنوان 1|نص 1|22 ديسمبر 2026|عنوان 2|"), words);
  assert.match(html, new RegExp(`aria-label="عرض تفاصيل الطلب 1001" href="/factory/requests/${id(1)}\\?store=fab-one"`));
  const english = (await draw()).words;
  for (const line of ["|#1001|Paper Corner|Jeddah|Canvas tote|S, M · White|80 pieces|New|20 December 2026|", "|Product 1|Category 1|19|479 pieces|", "|Title 1|Text 1|22 December 2026|"]) assert.ok(english.includes(line), line);
});

test("not more rows than drawn", async () => {
  Object.assign(state.answers, { list_new: list(30, Array.from({ length: 20 }, (_, n) => row(n + 1)), { new: 30 }), report_factory_figures: figures(Array.from({ length: 10 }, (_, n) => product(n + 1))) });
  const { html, words } = await draw();
  assert.equal(html.split('aria-label="View request ').length - 1, 7);
  assert.ok(words.includes("|Product 5|") && !words.includes("|Product 6|"));
});

test("one language is enough for a name", async () => {
  state.name = { ar: "مصنع البرعم", en: "" };
  Object.assign(state.answers, { list_new: list(7, [row(1, { productType: { ar: "حقيبة قماش" }, color: null, sizes: null, trader: { name: { ar: "ركن الورق", en: " " }, city: null } }), row(2, { trader: null })]),
    report_factory_figures: figures([product(1, { productType: { ar: "كيس" }, category: { ar: "", en: "Bags" } })]), list_notifications: { items: [notice(1, { titleEn: "", textEn: "" })], next: null, unread: 1 } });
  const { words } = await draw();
  for (const line of ["|Welcome, مصنع البرعم|", "|#1001|ركن الورق|حقيبة قماش|80 pieces|", "|#1002|No public name|Canvas tote|", "|كيس|Bags|19|", "|عنوان 1|نص 1|"]) assert.ok(words.includes(line), line + words);
  state.name = { ar: "", en: "" };
  assert.ok((await draw()).words.includes("|Welcome|"));
});

test("writing a quote: only with the right, and only when a request is ready for a price", async () => {
  const { html, words } = await draw();
  assert.ok(html.includes(link("ready")) && words.includes("|Create a quote|Ready to price: 3|"), words);
  state.answers.list_new = list(7, [row(1)], { ready: 0 });
  const later = await draw();
  assert.ok(!later.html.includes(link("ready")) && later.words.includes("|Create a quote|No request is ready to price now|"), later.words);
  state.rights = ["factory.request.read", "factory.report.read"];
  const without = (await draw()).words;
  assert.ok(!without.includes("Create a quote") && without.includes("|Manufacturing requests|Everything traders asked your factory for|"), without);
});

test("a part without its right is left out, and either right opens the page", async () => {
  state.rights = ["factory.request.read"];
  const requests = (await draw()).words;
  assert.ok(requests.includes("|Total requests|46|") && !requests.includes("Most requested") && !requests.includes("could not be loaded"), requests);
  assert.deepEqual(state.doors, ["factory.request.read", "factory.request.read"]);
  Object.assign(state, { rights: ["factory.report.read"], doors: [] });
  const report = (await draw()).words;
  assert.ok(report.includes("|Product 1|") && !/Total requests|New requests|Quick actions|could not be loaded/.test(report), report);
  assert.deepEqual(state.doors, ["factory.request.read", "factory.report.read"]);
  Object.assign(state, { rights: ["factory.request.quote"], questions: [] });
  assert.match((await draw()).words, /You do not have the right to open this page/);
  assert.deepEqual(state.questions, []);
});

test("a part that fails is said, and the others stay", async () => {
  state.answers.report_factory_figures = null;
  const some = await draw();
  assert.match(some.words, /A part of this page could not be loaded just now/);
  assert.ok(some.words.includes("|#1001|") && some.words.includes("|Title 1|") && !some.words.includes("Most requested"), some.words);
  state.answers = {};
  const all = (await draw()).words;
  assert.ok(all.includes("This page could not be loaded just now.") && !all.includes("Welcome"), all);
  const told = console.error, lines: unknown[][] = [];
  console.error = (...line) => { lines.push(line); };
  try {
    assert.deepEqual(await part(Promise.reject(Object.assign(Error("secret"), { code: "57P01" }))), { kind: "failed" });
  } finally { console.error = told; }
  assert.deepEqual(lines.map(line => line.at(-1)), ["57P01"]);
});

test("nothing there yet: each list says so, without a number that is not one", async () => {
  Object.assign(state.answers, { list_new: list(0, [], { new: 0 }), report_factory_figures: figures([]), list_notifications: { items: [], next: null, unread: 0 } });
  const quiet = await draw();
  assert.ok(quiet.words.includes("|No new requests right now.|") && quiet.words.includes("|No request reached your factory in the last 30 days.|") && quiet.words.includes("|No notifications yet.|"), quiet.words);
  // Nothing new, so "View all" leads to all of them.
  assert.ok(quiet.html.includes(link("") + ' aria-label="View all requests"') && !quiet.html.includes("View all new"), quiet.html.slice(0, 300));
  Object.assign(state.answers, { list_new: list(0, [], none), list_production: list(0, [], none) });
  const fresh = await draw("ar");
  assert.ok(fresh.words.includes("|إجمالي الطلبات|0|طلبات مكتملة|0|طلبات جديدة|0|طلبات قيد التصنيع|0|") && fresh.words.includes("|لا توجد طلبات بعد. يظهر الطلب هنا عندما يرسله تاجر إلى مصنعك.|"), fresh.words);
  assert.ok(!fresh.words.includes("عرض الكل"));
});
