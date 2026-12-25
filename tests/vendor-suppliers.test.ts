import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import "./fixtures/draw.ts";
import { heartWords, listAddress, money, pageNumbers, productLine, readAddress, setHeart, shown, supplierAddress } from "../lib/vendor-suppliers.ts";

const read = (search: string) => readAddress(new URLSearchParams(search));
const label = (ar: string, en: string) => ({ ar, en });

test("the tab has the name of the page, in both languages", async () => {
  // As Next runs the page: out of a "use client" file the server gets only a reference to each name, and what is read from that is undefined.
  const stand = (code: string) => ({ shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(code) });
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "next/headers") return stand("export const cookies = async () => ({ get: () => ({ value: globalThis.lang }) }), headers = async () => new Headers()");
      if (specifier === "next/navigation") return stand("const stop = () => { throw Error('not in this test') }; export { stop as redirect, stop as notFound, stop as useRouter }");
      const file = context.parentURL?.includes("/app/") && specifier.startsWith(".")
        && [".tsx", ".ts"].map(end => new URL(specifier + end, context.parentURL)).find(url => existsSync(url));
      return file ? { shortCircuit: true, url: file.href } : next(specifier, context);
    },
    load(url, context, next) {
      const source = /\/components\/.*\.tsx$/.test(url) ? readFileSync(fileURLToPath(url), "utf8") : "";
      if (!/^\s*"use client"/.test(source)) return next(url, context);
      const names = [...source.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map(([, name]) => name);
      return { format: "module", shortCircuit: true, source: names.map(name => `export const ${name} = () => {};`).join("\n") };
    },
  });
  try {
    const { generateMetadata } = await import(new URL("../app/(store)/vendor/suppliers/page.tsx", import.meta.url).href);
    const tab = async (lang: string) => { Object.assign(globalThis, { lang }); return (await generateMetadata()).title; };
    assert.deepEqual([await tab("ar"), await tab("en")], ["سوقك | الموردين", "Souqak | Suppliers"]);
  } finally {
    hooks.deregister();
  }
});

test("the address: only what the server takes", () => {
  assert.deepEqual(read(""), { search: "", page: "1", size: "10" });
  assert.deepEqual(read("search=%20 oud%0A&page=0&size=100"), { search: "oud", page: "1", size: "10" });
  assert.deepEqual(read("search=عود&page=12&size=50"), { search: "عود", page: "12", size: "50" });
  // 99 letters and an emoji of two units: the half that is left over goes too.
  assert.equal(read("search=" + "a".repeat(99) + encodeURIComponent("😀")).search, "a".repeat(99));
});

test("the address: a change starts again at page 1, a page number does not", () => {
  const now = read("search=oud&page=4&size=20");
  assert.equal(listAddress("s-one", now, { search: "" }), "/vendor/suppliers?store=s-one&size=20");
  assert.equal(listAddress("s-one", now, { page: "5" }), "/vendor/suppliers?store=s-one&search=oud&page=5&size=20");
  assert.equal(supplierAddress("s-one", "apple"), "/vendor/suppliers/apple?store=s-one");
  assert.equal(supplierAddress("s-one", "a/b", true), "/vendor/suppliers/a%2Fb/quote?store=s-one");
});

test("words: one language is enough", () => {
  assert.equal(shown(label("متجر", "Shop"), "en"), "Shop");
  assert.equal(shown(label("متجر", " "), "en"), "متجر");
  assert.equal(shown(label("", "Shop"), "ar"), "Shop");
  assert.equal(shown(undefined, "ar"), "");
  const goods = [label("عود", "Oud"), label("", ""), label("مسك", ""), label("عنبر", "Amber"), label("ورد", "Rose")];
  assert.deepEqual(productLine(goods, "en"), { names: ["Oud", "مسك", "Amber"], more: 1 });
  assert.deepEqual([money(50000), money(1_250_050), money(0)], ["500", "12,500.50", "0"]);
});

test("the page numbers as drawn", () => {
  assert.deepEqual(pageNumbers(1, 1), [1]);
  assert.deepEqual(pageNumbers(6, 200), [1, 0, 5, 6, 7, 0, 200]);
  // A gap of one number shows the number.
  assert.deepEqual(pageNumbers(4, 7), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(pageNumbers(1, 3), [1, 2, 3]);
});

/** Answers one after the other, and keeps what was asked. */
function server(...answers: (Response | Error)[]) {
  const asked: { address: string; body: unknown }[] = [];
  return { asked, send: async (address: string, init: RequestInit) => {
    asked.push({ address, body: JSON.parse(String(init.body)) });
    const answer = answers.shift()!;
    if (answer instanceof Error) throw answer;
    return answer;
  } };
}
const ok = () => Response.json({ result: {} });
const no = (error: string, status = 409) => Response.json({ error }, { status });

test("the heart: one request that names the wanted state", async () => {
  const { asked, send } = server(ok());
  assert.equal((await setHeart("a-one", "s-one", "apple", false, send)).ok, true);
  assert.deepEqual(asked, [{ address: "/api/vendor/favorite-suppliers/s-one", body: { supplier: "apple", favorite: false } }]);
});

test("the heart: a lost answer is asked again once, a refusal is not", async () => {
  const lost = server(new TypeError("network"), ok());
  assert.equal((await setHeart("a-one", "s-one", "apple", true, lost.send)).ok, true);
  assert.deepEqual(lost.asked[0], lost.asked[1]);
  const twice = server(new TypeError("network"), new TypeError("network"));
  const answer = await setHeart("a-one", "s-one", "apple", true, twice.send);
  assert.deepEqual([answer.ok, twice.asked.length], [false, 2]);
  const refused = server(no("denied", 403));
  const second = await setHeart("a-one", "s-one", "apple", true, refused.send);
  assert.deepEqual([!second.ok && second.code, refused.asked.length], ["denied", 1]);
});

test("the heart: words for every refusal in both languages", () => {
  for (const code of ["signed_out", "denied", "missing", "unconfirmed", "something_new"])
    assert.notEqual(heartWords(code, "ar"), heartWords(code, "en"));
  assert.match(heartWords("something_new", "en"), /not saved/);
});
