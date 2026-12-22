import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { after, test } from "node:test";
import { Script } from "node:vm";

const gallery = join(import.meta.dirname, "../public/review-gallery");
const manifest = JSON.parse(readFileSync(join(gallery, "manifest.json"), "utf8"));
const list = (root) =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
    .toSorted();
const digests = (root) =>
  list(root).map((name) => [name, createHash("sha256").update(readFileSync(join(root, name))).digest("hex")]);

const before = digests(gallery);
const work = mkdtempSync(join(tmpdir(), "souqak-demo-"));
const out = join(work, "demo-app");
execFileSync(process.execPath, [join(import.meta.dirname, "../tools/demo/build.mjs"), out], { stdio: "pipe" });
after(() => rmSync(work, { recursive: true, force: true }));

const read = (name) => readFileSync(join(out, name), "utf8");
const files = list(out);
const pages = files.filter((name) => name.endsWith(".html"));
const first = read("_flow/flow.js").split("\n")[0];
const frames = JSON.parse(first.slice(first.indexOf("=") + 2, -1));
const target = (href) => new URL(href, "http://demo").pathname.slice("/demo-app/".length);

test("the demo's script has no typing mistake", () => {
  // All route files are joined into this one script, so a mistake in one of them would stop the whole demo.
  assert.ok(new Script(read("_flow/flow.js"), { filename: "flow.js" }));
});

test("every frame of the manifest is in the demo in both languages", () => {
  const wanted = manifest.screens.flatMap((screen) => screen.frames);
  assert.deepEqual(Object.keys(frames).toSorted(), wanted.toSorted());
  const oneLanguage = [];
  for (const screen of manifest.screens) {
    for (const frame of screen.frames) {
      for (const lang of ["ar", "en"]) {
        const href = frames[frame][lang];
        assert.ok(href.startsWith("/demo-app/"), `${frame} ${lang}`);
        assert.ok(existsSync(join(out, target(href))), `${frame} ${lang} ${href}`);
        const own = screen.pages.filter((page) => page.lang === lang)
          .map((page) => page.href.replace("/review-gallery/", "/demo-app/"));
        if (own.length) assert.ok(own.includes(href), `${frame} ${lang} opens ${href}`);
        else oneLanguage.push(frame);
      }
    }
  }
  assert.deepEqual(oneLanguage, []);
});

test("every frame has its own short name in both languages", () => {
  for (const key of ["title", "titleAr"]) {
    const seen = new Map();
    for (const [frame, item] of Object.entries(frames)) {
      const name = item[key];
      const same = `${item.area} ${name}`;
      assert.ok(name && name.length <= 45, `${frame} ${key}: ${name}`);
      assert.doesNotMatch(name, /[A-Z]\d{3}|duplicate|\bstate\b|sample|مكررة|نسخة|حالة/i, `${frame} ${key}`);
      assert.match(name, key === "title" ? /^[A-Z][\x20-\x7e]+$/ : /^[\u0600-\u06ff: ]+$/, `${frame} ${key}`);
      assert.ok(!seen.has(same), `${seen.get(same)} and ${frame} are both called ${name}`);
      seen.set(same, frame);
    }
  }
});

test("both start pages list every screen and the way home", () => {
  for (const [name, lang] of [["index.html", "ar"], ["en.html", "en"]]) {
    const html = read(name).replaceAll("&#38;", "&").replaceAll("&amp;", "&");
    for (const frame of Object.keys(frames)) assert.ok(html.includes(`demo=${frame}">${frame} `), `${name} ${frame}`);
    assert.ok(html.includes(`class="home" href="/demo-app/w001/index.html?lang=${lang}&demo=W001"`), name);
  }
});

test("no policy blocks the demo's own tab icon", () => {
  for (const name of pages) {
    const html = read(name);
    const value = html.match(/http-equiv="Content-Security-Policy"[^>]*?content="([^"]*)"/i)?.[1];
    if (value && html.includes("_flow/icon.svg")) assert.match(value, /img-src [^;]*'self'/, name);
  }
});

test("every page loads the flow script once", () => {
  assert.ok(pages.includes("index.html") && pages.includes("en.html"));
  for (const name of pages) {
    assert.equal(read(name).split('<script src="/demo-app/_flow/flow.js" defer></script>').length, 2, name);
  }
});

test("no file keeps a link into the review gallery", () => {
  for (const name of files.filter((item) => /\.(html|css|js|json|txt|svg)$/.test(item))) {
    assert.ok(!read(name).includes("/review-gallery/"), name);
  }
});

test("every policy still forbids outside sources and still allows its inline code", () => {
  const allowed = /^('none'|'self'|'unsafe-inline'|'sha256-[A-Za-z0-9+/]{43}='|data:|file:)$/;
  const hash = (text) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;
  const sourcePages = new Set(list(gallery).filter((name) => name.endsWith(".html")));
  let checked = 0;
  for (const name of pages) {
    const value = read(name).match(/http-equiv="Content-Security-Policy"[^>]*?content="([^"]*)"/i)?.[1];
    const source = sourcePages.has(name) && !["index.html", "en.html"].includes(name)
      ? readFileSync(join(gallery, name), "utf8") : "";
    // A page may not lose the policy it had in the gallery.
    if (/http-equiv="Content-Security-Policy"/i.test(source)) assert.ok(value, name);
    if (!value) continue;
    checked++;
    const rules = Object.fromEntries(value.split(";").map((rule) => rule.trim().split(/\s+/))
      .filter((parts) => parts[0]).map(([key, ...sources]) => [key, sources]));
    // Some gallery pages start from 'self' (v039); none may reach outside.
    assert.ok(["'none'", "'self'"].includes(rules["default-src"]?.join(" ")), name);
    for (const [key, sources] of Object.entries(rules)) {
      for (const item of sources) assert.match(item, allowed, `${name} ${key}`);
    }
    // The browser blocks the demo's own files on a page whose policy does not name them.
    for (const tag of ["script", "style"]) {
      assert.ok((rules[`${tag}-src-elem`] ?? rules[`${tag}-src`])?.includes("'self'"), `${name} ${tag} of the demo`);
    }
    for (const tag of ["script", "style"]) {
      const sources = rules[`${tag}-src`] ?? [];
      if (!sources.some((item) => item.startsWith("'sha256-"))) continue;
      const bodies = read(name).matchAll(new RegExp(`<${tag}(?![^>]*\\ssrc=)[^>]*>([\\s\\S]*?)</${tag}>`, "gi"));
      for (const [, body] of bodies) assert.ok(sources.includes(hash(body)), `${name} inline ${tag}`);
    }
  }
  assert.ok(checked > 0);
});

test("a build leaves the review gallery as it was", () => {
  assert.deepEqual(digests(gallery), before);
});

test("the short address opens the start page", async () => {
  const { default: config } = await import("../next.config.ts");
  assert.deepEqual(await config.redirects(), [{ source: "/demo-app", destination: "/demo-app/index.html", permanent: false }]);
  assert.ok(files.includes("index.html"));
});
