import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { after, test } from "node:test";
import { runInNewContext, Script } from "node:vm";
import { forReviewers, TAGGED } from "../tools/demo/notes.mjs";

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

// Each file is read once: Windows checks every first read of a new file, and most tests go over all of them.
const kept = new Map();
const read = (name) => {
  if (!kept.has(name)) kept.set(name, readFileSync(join(out, name), "utf8"));
  return kept.get(name);
};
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

// flow.js with just enough of a browser to ask it about a sentence.
const isNote = (() => {
  const window = { SOUQAK_DEMO_FRAMES: {} };
  const document = { querySelector: () => null };
  runInNewContext(readFileSync(join(import.meta.dirname, "../tools/demo/flow.js"), "utf8"), { window, document, location: new URL("http://demo/"), URL, URLSearchParams });
  return window.SouqakDemo.isNote;
})();

// Said once, in the guide and on both start pages.
const SAFETY = [
  "بيانات تجريبية فقط، ولا يُرسل أي شيء. لا تكتب كلمة مرور حقيقية ولا رقم بطاقة حقيقيًا.",
  "Sample data only. Nothing is sent. Do not type a real password or card number.",
];
test("the safety line stands in the guide and on both start pages", () => {
  for (const [at, line] of SAFETY.entries()) {
    assert.ok(read("_flow/flow.js").includes(line), `guide: ${line}`);
    assert.ok(read(["start-ar.html", "start-en.html"][at]).includes(`<p>${line}</p>`), `start page: ${line}`);
  }
});

test("no built page says inside a sentence that it is a sample", () => {
  for (const name of files.filter((item) => /\.(html|js)$/.test(item))) {
    const text = read(name);
    assert.doesNotMatch(text, / \((مثال|تجريبية?|sample|example)\)["'`<]/, name);
    for (const [before] of TAGGED) assert.ok(!text.includes(before), `${name}: ${before}`);
  }
});

test("the demo hides the gallery's notes for reviewers and nothing else", () => {
  for (const note of [
    "معاينة: الأزرار والروابط غير المتاحة لا تنفّذ شيئًا.", "Preview: unavailable buttons and links do nothing.",
    "معاينة للتصميم فقط: الإجراءات والتنقل غير متاحة.", "Examples: balances and amounts are fictional",
    "التعديل معطّل: لا توجد خدمة شحن أو صلاحية موصولة.", "Saving is off: local review, no server or permission.",
    "خيارات التخصيص غير متاحة: لم يُعتمد تصميمها بعد.", "Customization options are off: not designed or approved yet.",
    "أزرار المتاجر والتنقل غير متاحة في المعاينة.", "Uploads are unavailable in this preview.", "Download is unavailable here.",
    "بيانات تجريبية. لا يُرسل أي شيء.", "Sample data. Nothing is sent.", "عرض تجريبي ببيانات تجريبية. لا يُرسل أي شيء.", "Demo with sample data. Nothing is sent.",
    "عرض تجريبي: تبقى التغييرات في هذا المتصفح.", "Demo: changes stay in this browser.", "اختر نوع الحساب. بيانات تجريبية.", "Choose an account type. Sample data.",
    "عرض ببيانات تجريبية.", "نسبة تجريبية، لا تُنشر.", "Sample share. Nothing is offered.", "عروض العينة بالريال السعودي فقط.", "Sample quotes are in Saudi riyals only.",
    "لا تُدخل أي أرقام بطاقات في هذا العرض.", "No card numbers are entered in this demo.", "منحنى توضيحي بلا قيم مالية فعلية.", "Illustrative trend with no actual financial values.",
    "Use sample details. The address stays in this demo until you close the tab.", "نص تجريبي: لا توجد مواصفات مفصلة في هذا العرض.",
  ]) assert.ok(isNote(note), note);
  for (const own of [
    "معاينة", "معاينة المنتج", "معاينة الموقع", "Preview", "Product preview", "Site preview", "المراجعات", "Reviews", "قيد المراجعة", "In review",
    "FaceTime غير متاح في جميع البلدان أو المناطق :", "FaceTime is not available in all countries or regions:", "الدفع عند الاستلام: غير متاح",
    "الرصيد المتاح", "Available balance", "Offline store", "عميل تجريبي 1", "Sample customer 1", "متجر تجريبي", "Sample store", "عرض السعر", "عروض الأسعار",
    ...SAFETY, "Review your transfer settings", "أضف المستندات المطلوبة لإتمام مراجعة طلبك",
  ]) assert.ok(!isNote(own), own);
});

// A new page of the gallery may bring a note in new words. It must be hidden (NOTES in flow.js) or be allowed (notes.mjs, or here).
test("no sentence of the gallery that is only for reviewers stays in the demo", () => {
  const unseen = [
    /^V\d{3} (synthetic|\|)|— (local review|مراجعة محلية)$|\((review sample|نموذج مراجعة)\)$/, // tab titles, which the demo replaces
    /Fixture$|^Fixture Readex|^(link-hint review-note|muted fixture-note|upload-rules unavailable|impact unavailable|card preview)$/, // names in the code
    /^(Basket confirmation preview|Preview block confirmation|معاينة تأكيد .*|Block confirmation preview .*)$/, // names of dialogs and buttons for screen readers
    /^(Original logo unavailable|الشعار الأصلي غير متاح|غير متاح)$/, // names of pictures, and V037's comparison for screen readers
    /^(Fixture view switch|تبديل العرض التجريبي|Comparison view|عرض المقارنة)$|^V02[2-5] · /, // the two switches that flow.css hides
    /needs JavaScript\.$/, // noscript
  ];
  const left = new Set();
  for (const name of list(gallery).filter((item) => item.includes("/") && /\.(html|js)$/.test(item) && !/framework|main-|polyfills|webpack/.test(item))) {
    const code = readFileSync(join(gallery, name), "utf8");
    for (const [, tag, double, single] of code.matchAll(/>([^<>{}]{3,400})<|"((?:[^"\\\n]|\\.){3,400})"|'((?:[^'\\\n]|\\.){3,400})'/g)) {
      const text = (tag ?? double ?? single).replace(/\\u([0-9a-f]{4})/gi, (_, code) => String.fromCharCode(parseInt(code, 16))).replace(/\s+/g, " ").trim();
      if (/[<>{}=;\[\]\\]|https?:/.test(text) || !/[\u0600-\u06ff]|[a-z] [a-z]/i.test(text)) continue;
      if (forReviewers(text) && !isNote(text) && !unseen.some((item) => item.test(text))) left.add(`${name}: ${text}`);
    }
  }
  assert.deepEqual([...left], []);
});

test("both start pages list every screen by its name in a closed list, and the way home", () => {
  for (const [name, lang] of [["start-ar.html", "ar"], ["start-en.html", "en"]]) {
    const html = read(name).replaceAll("&#38;", "&").replaceAll("&amp;", "&");
    const screens = html.slice(html.indexOf("<details>"), html.indexOf("</details>"));
    for (const [frame, item] of Object.entries(frames)) assert.ok(screens.includes(`demo=${frame}">${lang === "ar" ? item.titleAr : item.title}</a>`), `${name} ${frame}`);
    assert.doesNotMatch(screens.replace(/<[^>]*>/g, ""), /\d/, `${name} shows a code or a count`);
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

test("every page loads the flow script once, and hears an early tap first", () => {
  assert.ok(pages.includes("start-ar.html") && pages.includes("start-en.html"));
  /* The two addresses of the demo only lead on to the home page. */
  for (const name of pages.filter((item) => !["index.html", "en.html"].includes(item))) {
    assert.equal(read(name).split('<script src="/demo-app/_flow/flow.js" defer></script>').length, 2, name);
    /* It hears a tap that comes before anything of the page is loaded, so nothing may stand before it. */
    const early = read(name).split("<script>(() => {\n  \"use strict\";\n  const read = (key)");
    assert.equal(early.length, 2, `${name}: early.js once`);
    assert.ok(!/<(script|link|style|body|title|meta)\b/i.test(early[0].replace(/<!--[^]*?-->/g, "")), `${name}: early.js first`);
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
    const source = sourcePages.has(name) && !["index.html", "en.html", "start-ar.html", "start-en.html"].includes(name)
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

test("the demo's address opens the home page in its language, not the list of starts", () => {
  for (const [name, lang] of [["index.html", "ar"], ["en.html", "en"]]) {
    const html = read(name).replaceAll("&#38;", "&");
    assert.ok(html.includes(`http-equiv="refresh" content="0; url=/demo-app/w001/index.html?lang=${lang}&demo=W001"`), name);
    assert.doesNotMatch(html, /start-/, name);
  }
});

test("the short address opens the demo", async () => {
  const { default: config } = await import("../next.config.ts");
  assert.deepEqual(await config.redirects(), [{ source: "/demo-app", destination: "/demo-app/index.html", permanent: false }]);
  assert.ok(files.includes("index.html"));
});
