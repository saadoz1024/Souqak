// The invented names of the demo: tools/demo/words.json, put in place by tools/demo/words.mjs.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { after, test } from "node:test";
import { list, words, wordsOf } from "../tools/demo/words.mjs";

const root = join(import.meta.dirname, "..");
// Every page and script of a folder: its path and its text.
const load = (folder, start = "") =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(html|js)$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .map((file) => [start + relative(folder, file).replaceAll("\\", "/"), readFileSync(file, "utf8").replaceAll("\r\n", "\n")]);

const sources = [...load(join(root, "public/review-gallery")).filter(([name]) => name.includes("/")), ...load(join(root, "tools/demo/routes"), "routes/")];
const work = mkdtempSync(join(tmpdir(), "souqak-words-"));
execFileSync(process.execPath, [join(root, "tools/demo/build.mjs"), join(work, "demo-app")], { stdio: "pipe" });
after(() => rmSync(work, { recursive: true, force: true }));
const built = load(join(work, "demo-app"));

const entries = [list.all, ...list.places.map((place) => place.words)].flatMap((group) => Object.entries(group));
// Entries that are only words, not a piece of code.
const plain = ([old, now]) => !/["'`<>{}$=]/.test(old + now) || /^[\w ]+'s \w+$/.test(old);

test("every old word of the list still stands where the list says", () => {
  const missing = Object.keys(list.all).filter((old) => !sources.some(([, text]) => text.includes(old)));
  for (const place of list.places) {
    for (const start of place.in) if (!sources.some(([name]) => name.startsWith(start))) missing.push(`no file ${start}`);
    const own = sources.filter(([name]) => place.in.some((start) => name.startsWith(start)));
    for (const old of Object.keys(place.words)) if (!own.some(([, text]) => text.includes(old))) missing.push(`${place.in.join(" ")}: ${old}`);
  }
  assert.deepEqual(missing, []);
});

test("no sample name is left in a page, a page script or a rule", () => {
  const left = [];
  const thing = "trader|customer|buyer|shopper|store|market|factory|city|country|street|avenue|district|bank(?! details)|wallet|card|cardholder|account holder|recipient|driver|brand|homewares|carrier|branch|pickup point|phone|tablet|browser on|watch|word";
  const patterns = [
    // "Sample store" is a name; "Sample stores." and "a sample store" are honest notes of the demo.
    new RegExp(`\\b(?:Sample|Example|Demo|Trial|Test|Fictional)[ -](?:${thing})\\b`, "g"),
    /(?<![\u0600-\u06ff])(?:تاجر|عميل|متجر|سوق|مصنع|مدينة|دولة|شارع|حي|بنك|مصرف|محفظة|حامل بطاقة|صاحب حساب|مستلم|سائق|علامة|هاتف|شركة الشحن) (?:ال)?(?:تجريبي|نموذجي|مثال|عينة|تجربة|خيالي)ة?(?![\u0600-\u06ff])/g,
    /\bDEMO-[\dDN$]|\bEX-[\d$]|\(\+?00+\)|\b0{4} (?:شارع|Example|Sample)|SA00 \*/g,
  ];
  for (const [name, text] of built) {
    // The manifest's frame names on the first line of flow.js do not come from this list.
    // A new order keeps its inner number, because tools/demo/art finds its picture by it; the page shows another one.
    const own = (name === "_flow/flow.js" ? text.slice(text.indexOf("\n")) : text).replace("`DEMO-${201 + orders.length}`", "").replace('makeOrder("DEMO-200"', "");
    for (const pattern of patterns) for (const [found] of own.matchAll(pattern)) left.push(`${name}: ${found}`);
    for (const old of Object.keys(wordsOf(name))) if (own.includes(old)) left.push(`${name}: ${old}`);
  }
  assert.deepEqual(left, []);
});

test("a rule never looks for a word that its page no longer has", () => {
  const flow = built.find(([name]) => name === "_flow/flow.js")[1];
  const rules = flow.slice(flow.indexOf("\n"));
  const whole = (old) => new RegExp(`(?<![\\w\\u0600-\\u06ff])${old.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w\\u0600-\\u06ff])`);
  assert.deepEqual(entries.filter(plain).map(([old]) => old).filter((old) => /\p{L}/u.test(old) && whole(old).test(rules)), []);
});

test("two different ones never share a name", () => {
  for (const column of [0, 1]) {
    const all = Object.values(list.names).flat().map((row) => row[column]);
    assert.deepEqual(all.filter((name, at) => all.indexOf(name) !== at), []);
    for (const name of all) assert.match(name, column ? /^[A-Za-zé0-9 ,]+$/ : /^[\u0600-\u06ff0-9e ]+$/);
  }
  const same = [];
  for (const [name, text] of sources) {
    const seen = new Map();
    for (const [old, now] of Object.entries(wordsOf(name)).filter(plain).filter(([word]) => text.includes(word))) {
      if (seen.has(now)) same.push(`${name}: "${seen.get(now)}" and "${old}" are both ${now}`);
      seen.set(now, old);
    }
  }
  assert.deepEqual(same, []);
});

test("the longest words win, and a new name is never replaced again", () => {
  assert.equal(words("Sample city 1, Sample city 2", "x/page.js"), "Riyadh, Jeddah");
  assert.equal(words("Sample card ending 0000", "v049/en.html"), "Mastercard ending 4417");
  for (const [name, text] of sources) {
    const once = words(text, name);
    assert.ok(words(once, name) === once, name);
  }
});

test("the list holds no full phone, card or account number and no mail address outside example.com", () => {
  for (const [old, now] of entries) {
    for (const [mail] of now.matchAll(/[\w.+-]+@[\w.-]+/g)) assert.match(mail, /@example\.com$/, old);
    for (const [run] of now.matchAll(/\d[\d ()-]*\d/g)) assert.ok(run.replace(/\D/g, "").length < 9, `${old}: ${run}`);
  }
});
