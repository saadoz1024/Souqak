// Builds the clickable demo from the review gallery: node tools/demo/build.mjs [out dir] [art dir]
// The art dir (or DEMO_ART) holds the design's pictures, which are never in Git. Without it the boxes stay grey.
// The gallery stays untouched. Every page is copied, gets the flow script, and its links stay inside the demo.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chrome, chromeFiles } from "./chrome.mjs";
import { withoutTags } from "./notes.mjs";
import { words } from "./words.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const gallery = resolve(here, "../../public/review-gallery");
const out = resolve(process.argv[2] ?? join(here, "../../public/demo-app"));
if (!out.endsWith("demo-app")) throw Error("The output folder must be called demo-app");
const manifest = JSON.parse(readFileSync(join(gallery, "manifest.json"), "utf8"));
const base = "/demo-app/";
const artFolder = process.argv[3] ?? process.env.DEMO_ART;
if (artFolder && !existsSync(artFolder)) throw Error(`The art folder is missing: ${artFolder}`);
// Windows writes the drive letter in either case.
const plain = (folder) => `${resolve(folder)}/`.replaceAll("\\", "/").toLowerCase();
if (artFolder && plain(artFolder).startsWith(plain(join(here, "../..")))) throw Error("The art folder must be outside the repository");

// Frames whose gallery address does not name them.
const special = {
  V022: "view=categories", V023: "view=attributes", V024: "view=brands", V025: "view=tags",
  V033: "v033-v034/index.html?lang=", V034: "frame=detail",
  W043: "w043-w044/index.html?lang=", W044: "view=receipt",
  // The gallery is giving these two their own address; until then they share one.
  W040: "view=address", W042: "view=promo",
  W046: "-all.html", W047: "-detail.html", W048: "-completed.html",
};
// The name of each frame in the browser tab, the guide and the start pages: [English, Arabic]. The manifest's own page
// labels are used as they are ("W011 Sign in" gives "Sign in"). These are the ones it lacks, repeats, or writes for reviewers.
const names = {
  S003: ["Quote: choose a vendor", "عرض سعر: اختيار البائع"],
  V001: ["Start registration", "بدء التسجيل"],
  V003: ["Vendor account details", "بيانات حساب البائع"],
  V007: ["Delivery address", "عنوان التسليم"],
  V015: ["Block customer", "حظر العميل"],
  V019: ["Withdraw balance", "سحب الرصيد"],
  V020: ["Wallet after a withdrawal", "المحفظة بعد السحب"],
  V025: ["Tags", "الوسوم"],
  V029: ["Create a new tag", "إنشاء وسم جديد"],
  V030: ["Suppliers", "الموردون"],
  V033: ["Investment requests", "طلبات الاستثمار"],
  V034: ["Investment request details", "تفاصيل طلب الاستثمار"],
  V045: ["Appearance", "المظهر"],
  V047: ["Appearance preview", "معاينة المظهر الجديد"],
  V052: ["Investment profile", "الملف الاستثماري"],
  V053: ["Store dashboard: orders", "لوحة تحكم المتجر: الطلبات"],
  W005: ["Search", "البحث"],
  W006: ["Search suggestions", "اقتراحات البحث"],
  W008: ["Empty basket menu", "قائمة السلة الفارغة"],
  W019: ["Registration: delivery address", "التسجيل: عنوان التسليم"],
  W028: ["Added to basket", "أضيف إلى السلة"],
  W031: ["Search results", "نتائج البحث"],
  W032: ["No search results", "لا توجد نتائج بحث"],
  W034: ["Store products", "منتجات المتجر"],
  W035: ["Store locations", "فروع المتجر"],
  W036: ["Basket", "السلة"],
  W038: ["Remove an item from the basket", "إزالة منتج من السلة"],
  W039: ["Checkout: shipping", "إتمام الطلب: الشحن"],
  W041: ["Checkout: payment", "إتمام الطلب: الدفع"],
  W043: ["Payment processing", "معالجة الدفع"],
  W044: ["Order summary", "ملخص الطلب"],
  W049: ["Payment methods", "طرق الدفع"],
  W050: ["My addresses", "عناويني"],
  W051: ["Help and support", "المساعدة والدعم"],
};
const label = (screen, frame, key) =>
  screen.pages.find((page) => page[key]?.startsWith(`${frame} `))?.[key].slice(frame.length + 1);
const frames = {};
for (const screen of manifest.screens) {
  for (const frame of screen.frames) {
    const key = special[frame] ?? `=${frame.toLowerCase()}`;
    const [title, titleAr] = names[frame] ?? [label(screen, frame, "label") ?? screen.title, label(screen, frame, "labelAr") ?? screen.titleAr];
    const entry = { area: screen.area, title, titleAr };
    for (const lang of ["ar", "en"]) {
      const pages = screen.pages.filter((page) => page.lang === lang);
      // A frame without its own address takes the shared one, never another frame's.
      const others = screen.frames.filter((other) => other !== frame && special[other]).map((other) => special[other]);
      const page = pages.find((item) => item.href.includes(key))
        ?? pages.find((item) => !others.some((other) => item.href.includes(other))) ?? pages[0];
      if (page) entry[lang] = page.href.replace("/review-gallery/", base);
    }
    entry.ar ??= entry.en;
    entry.en ??= entry.ar;
    frames[frame] = entry;
  }
}
for (const frame of Object.keys(names)) if (!frames[frame]) throw Error(`A name for an unknown frame: ${frame}`);

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "_flow"), { recursive: true });

const hash = (text) => `sha256-${createHash("sha256").update(text).digest("base64")}`;
const inline = (html, tag) =>
  [...html.matchAll(new RegExp(`<${tag}(?![^>]*\\ssrc=)[^>]*>([\\s\\S]*?)</${tag}>`, "gi"))].map((match) => match[1]);
// Written into every page, so that it listens before anything of the page is loaded.
const early = readFileSync(join(here, "early.js"), "utf8").replaceAll("\r\n", "\n").replace(/\/\*[^]*?\*\/\s*/g, "").trim();
const policy = (text) =>
  text.replace(/(http-equiv="Content-Security-Policy"[^>]*?content=")([^"]*)"/i, (_, start, value) => {
    const rules = value.split(";").map((rule) => rule.trim()).filter(Boolean);
    for (const name of ["script-src", "style-src"]) {
      const at = rules.findIndex((rule) => rule.startsWith(`${name} `));
      if (at < 0) rules.push(`${name} 'self'`);
      else if (!rules[at].includes("'self'")) rules[at] = `${rules[at].replace(" 'none'", "")} 'self'`;
    }
    // A page may also name its own list for script and style tags; that list wins over the general one.
    rules.forEach((rule, at) => {
      if (/^(script|style)-src-elem /.test(rule) && !rule.includes("'self'")) rules[at] = `${rule.replace(" 'none'", "")} 'self'`;
    });
    // Beside 'unsafe-inline' a hash would forbid the page's own inline code.
    rules.forEach((rule, at) => {
      if (/^script-src(-elem)? /.test(rule) && !rule.includes("'unsafe-inline'")) rules[at] = `${rule} '${hash(early)}'`;
    });
    const img = rules.findIndex((rule) => rule.startsWith("img-src "));
    if (img < 0) rules.push("img-src 'self'");
    else if (!rules[img].includes("'self'")) rules[img] = `${rules[img].replace(" 'none'", "")} 'self'`;
    return `${start}${rules.join("; ")}"`;
  });
const tags = `<link rel="icon" type="image/svg+xml" href="${base}_flow/icon.svg"><link rel="stylesheet" href="${base}_flow/flow.css"><script src="${base}_flow/flow.js" defer></script>`;
// The first thing in the head: a second quick tap can come before the page has anything on it (early.js).
const withEarly = (text) => text.replace(/<meta\b/i, (tag) => `<script>${early}</script>${tag}`);

// Every file is read once and written once: copying the folder first made the build ten times slower on Windows.
let pages = 0;
for (const item of readdirSync(gallery, { recursive: true, withFileTypes: true })) {
  const source = join(item.parentPath, item.name);
  const name = relative(gallery, source);
  // The gallery's own index pages and manifest stay behind.
  if (!item.isFile() || !name.includes(sep)) continue;
  const file = join(out, name);
  mkdirSync(dirname(file), { recursive: true });
  if (!/\.(html|js|css)$/.test(item.name)) {
    writeFileSync(file, readFileSync(source));
    continue;
  }
  const before = readFileSync(source, "utf8").replaceAll("\r\n", "\n");
  const place = name.replaceAll(sep, "/");
  const page = item.name.endsWith(".html") ? chrome(before, place, gallery) : before;
  let text = item.name.endsWith(".css") ? page : withoutTags(words(page, place));
  text = text.replaceAll("/review-gallery/", base);
  if (item.name.endsWith(".html")) {
    for (const tag of ["script", "style"]) {
      const old = inline(before, tag);
      inline(text, tag).forEach((body, index) => (text = text.replaceAll(hash(old[index]), hash(body))));
    }
    // v060 leaves out its head end tag, so the title is the second choice.
    text = policy(text);
    text = /<\/head>/i.test(text) ? text.replace(/<\/head>/i, () => `${tags}</head>`) : text.replace(/<\/title>/i, () => `</title>${tags}`);
    text = withEarly(text);
    if (!text.includes("_flow/flow.js") || !text.includes(early)) throw Error(`No head in ${name}`);
    pages++;
  }
  writeFileSync(file, text);
}

// The picture maps, and the pictures that the art folder has for them.
const artFrames = {};
const artLike = {};
const artProducts = [];
for (const name of readdirSync(join(here, "art")).filter((item) => item.endsWith(".json")).sort()) {
  const map = JSON.parse(readFileSync(join(here, "art", name), "utf8"));
  for (const [frame, entries] of Object.entries(map.frames)) (artFrames[frame] ??= []).push(...entries);
  Object.assign(artLike, map.like);
  artProducts.push(...(map.products ?? []));
}
/* "like" lets a frame, such as a panel over a page, reuse that page's entries after its own. */
const own = { ...artFrames };
for (const [frame, others] of Object.entries(artLike)) artFrames[frame] = [...(own[frame] ?? []), ...[].concat(others).flatMap((other) => own[other] ?? [])];
const wanted = [...new Set([...Object.values(artFrames).flat(), ...artProducts].flatMap((entry) => [].concat(entry.art)).filter((key) => key && key !== "product"))];
const artFiles = artFolder ? wanted.filter((key) => existsSync(join(artFolder, `${key}.webp`))) : [];
if (artFiles.length) {
  mkdirSync(join(out, "_art"), { recursive: true });
  for (const key of artFiles) cpSync(join(artFolder, `${key}.webp`), join(out, "_art", `${key}.webp`));
}

const routes = readdirSync(join(here, "routes")).filter((name) => name.endsWith(".js")).sort();
writeFileSync(
  join(out, "_flow/flow.js"),
  [
    `window.SOUQAK_DEMO_FRAMES = ${JSON.stringify(frames)};`,
    readFileSync(join(here, "flow.js"), "utf8"),
    ...routes.map((name) => withoutTags(words(readFileSync(join(here, "routes", name), "utf8"), `routes/${name}`))),
    "window.SouqakDemo.start();",
    `window.SOUQAK_ART = ${JSON.stringify({ base, files: artFiles, frames: artFrames, products: artProducts })};`,
    readFileSync(join(here, "art.js"), "utf8"),
  ].join("\n"),
);
writeFileSync(join(out, "_flow/flow.css"), ["flow.css", "art.css"].map((name) => readFileSync(join(here, name), "utf8")).join("\n"));
// The parcel sign of an empty product box, see art.css. It is kept as text because Git holds no picture files (tests/demo-art.test.ts).
writeFileSync(join(out, "_flow/sign.svg"), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="#7c7a89" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10 1.8 17.5 5.4v9L10 18.2 2.5 14.4v-9Z"/><path d="M2.5 5.4 10 9.2l7.5-3.8M10 9.2v9M6 3.7l7.6 3.8"/></svg>\n');
cpSync(join(here, "start.css"), join(out, "_flow/start.css"));
for (const [name, text] of Object.entries(chromeFiles(gallery))) writeFileSync(join(out, "_flow", name), text);
cpSync(join(here, "../../public/design/logo.svg"), join(out, "_flow/icon.svg"));
/* The start pages list every screen by its name, under the person who uses it. */
const escape = (text) => text.replace(/[&<>"]/g, (mark) => `&#${mark.charCodeAt(0)};`);
const areas = [["Website", "Shopper", "المتسوق"], ["Vendor", "Vendor", "البائع"], ["Supplier", "Supplier", "المورد"], ["Factory", "Factory", "المصنع"], ["Investor", "Investor", "المستثمر"]];
const screens = (lang) =>
  areas.map(([area, en, ar]) => {
    const items = Object.entries(frames)
      .filter(([, frame]) => frame.area === area)
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([id, frame]) => {
        const href = `${frame[lang]}${frame[lang].includes("?") ? "&" : "?"}demo=${id}`;
        return `<li><a href="${escape(href)}">${escape(lang === "ar" ? frame.titleAr : frame.title)}</a></li>`;
      });
    return `<h3>${lang === "ar" ? ar : en}</h3>\n<ul class="screens">\n${items.join("\n")}\n</ul>`;
  }).join("\n");
for (const lang of ["ar", "en"]) {
  const source = readFileSync(join(here, `start-${lang}.html`), "utf8").replace("<!-- screens -->", () => screens(lang));
  writeFileSync(join(out, `start-${lang}.html`), withEarly(policy(source.replace("</head>", () => `${tags}</head>`))));
}
/* The demo's own addresses open the website's home page. The list of starts is for whoever presents, behind the guide button. */
for (const [name, lang, dir, words] of [["index", "ar", "rtl", "افتح سوقك"], ["en", "en", "ltr", "Open Souqak"]]) {
  const home = escape(`${frames.W001[lang]}${frames.W001[lang].includes("?") ? "&" : "?"}demo=W001`);
  writeFileSync(join(out, `${name}.html`), `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'">
<meta http-equiv="refresh" content="0; url=${home}">
<title>${words}</title>
<link rel="icon" type="image/svg+xml" href="${base}_flow/icon.svg">
</head>
<body><a href="${home}">${words}</a></body>
</html>
`);
}
if (!existsSync(join(out, "fonts-readex"))) throw Error("The Readex font folder is missing");
console.log(`Demo: ${Object.keys(frames).length} frames, ${pages} pages, ${routes.length} route files, ${artFiles.length}/${wanted.length} pictures -> ${out}`);
