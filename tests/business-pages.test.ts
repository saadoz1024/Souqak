// The pages of T4.7 as Next runs them on the server: out of a browser file ("use client") it gets only a reference to each name.
// A reference can be drawn. Called it throws, and what is read from it is undefined: that is how a tab came to say "Souqak | undefined".
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import "./fixtures/draw.ts";

const app = new URL("../app/(store)/", import.meta.url), stand = (code: string) => "data:text/javascript," + encodeURIComponent(code);
const visitor = globalThis as unknown as { lang: string };
const forBrowser = (source: string) => /^\s*["']use client["']/.test(source);
/** The file behind `from "../x"`, which our pages write without its ending. */
const fileOf = (from: string, parent: string | URL) => ["", ".tsx", ".ts"].map(end => new URL(from + end, parent)).find(url => /\.\w+$/.test(url.pathname) && existsSync(url));

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "next/headers") return { shortCircuit: true, url: stand(
      "export const cookies = async () => ({ get: name => name === 'souqak-lang' ? { value: globalThis.lang } : undefined, getAll: () => [] }), headers = async () => new Headers()") };
    if (specifier === "next/navigation") return { shortCircuit: true, url: stand("const stop = to => { throw Error('went to ' + to) }; export { stop as redirect, stop as notFound, stop as useRouter, stop as usePathname, stop as useSearchParams }") };
    const file = specifier.startsWith(".") && context.parentURL?.includes("/app/") ? fileOf(specifier, context.parentURL) : undefined;
    return file ? { shortCircuit: true, url: file.href } : next(specifier, context);
  },
  load(url, context, next) {
    const source = /\/components\/.*\.tsx$/.test(url) ? readFileSync(fileURLToPath(url), "utf8") : "";
    if (!forBrowser(source)) return next(url, context);
    const names = [...source.matchAll(/^export (?:async )?(?:function|const|class) (\w+)/gm)].map(([, name]) => name);
    return { format: "module", shortCircuit: true, source: names.map(name => `export const ${name} = () => { throw Error("${name} was called on the server") };`).join("\n") };
  },
});

const tabs = {
  "supplier/start": ["سوقك | طلبك كمورّد", "Souqak | Your supplier application"],
  "factory/start": ["سوقك | طلبك كمصنع", "Souqak | Your factory application"],
  "investor/start": ["سوقك | طلبك كمستثمر", "Souqak | Your investor application"],
  "factory/settings": ["سوقك | إعدادات المصنع", "Souqak | Factory settings"],
  "investor/settings": ["سوقك | الإعدادات", "Souqak | Settings"],
};

for (const [page, words] of Object.entries(tabs)) test(`the tab of /${page} has the name of the page, in both languages`, async () => {
  const { generateMetadata } = await import(new URL(page + "/page.tsx", app).href);
  for (const [i, lang] of ["ar", "en"].entries()) {
    visitor.lang = lang;
    assert.deepEqual(await generateMetadata(), { title: words[i] });
  }
});

test("what these pages take out of a browser file is only ever drawn, never called and never read", () => {
  const seen: string[] = [];
  for (const name of [...Object.keys(tabs).map(page => page + "/page.tsx"), "open-business-start.tsx", "open-business-settings.tsx"]) {
    const url = new URL(name, app), source = readFileSync(url, "utf8"), code = source.replace(/^import [^;]*;$/gm, "").replace(/\/\*[^]*?\*\/|\/\/.*$/gm, "");
    assert.ok(!forBrowser(source), name + " runs on the server");
    for (const [, taken, from] of source.matchAll(/^import \{([^}]*)\} from "(\.[^"]+)";$/gm)) {
      const file = fileOf(from, url);
      assert.ok(file, `${name}: ${from} is not there`);
      if (!forBrowser(readFileSync(file, "utf8"))) continue;
      for (const part of taken.split(",").map(part => part.trim()).filter(part => part && !part.startsWith("type "))) {
        const times = (pattern: string) => code.match(new RegExp(pattern + "\\b", "g"))?.length ?? 0;
        assert.equal(times("(?<!</?)\\b" + part), 0, `${name}: ${part} is used as a value`);
        assert.ok(times("<" + part) > 0, `${name}: ${part} is drawn`);
        seen.push(part);
      }
    }
  }
  assert.ok(seen.length >= 10, "the browser files were found: " + seen);
});
