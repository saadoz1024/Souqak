// Builds the clickable demo from the review gallery: node tools/demo/build.mjs [out dir]
// The gallery stays untouched. Every page is copied, gets the flow script, and its links stay inside the demo.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const gallery = resolve(here, "../../public/review-gallery");
const out = resolve(process.argv[2] ?? join(here, "../../public/demo-app"));
if (!out.endsWith("demo-app")) throw Error("The output folder must be called demo-app");
const manifest = JSON.parse(readFileSync(join(gallery, "manifest.json"), "utf8"));
const base = "/demo-app/";

// Frames whose gallery address does not name them.
const special = {
  V022: "view=categories", V023: "view=attributes", V024: "view=brands", V025: "view=tags",
  V033: "v033-v034/index.html?lang=", V034: "frame=detail",
  W043: "w043-w044/index.html?lang=", W044: "view=receipt",
  // The gallery is giving these two their own address; until then they share one.
  W040: "view=address", W042: "view=promo",
  W046: "-all.html", W047: "-detail.html", W048: "-completed.html",
};
const frames = {};
for (const screen of manifest.screens) {
  for (const frame of screen.frames) {
    const key = special[frame] ?? `=${frame.toLowerCase()}`;
    const entry = { area: screen.area, title: screen.title, titleAr: screen.titleAr };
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

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "_flow"), { recursive: true });
for (const item of readdirSync(gallery, { withFileTypes: true })) {
  if (item.isDirectory()) cpSync(join(gallery, item.name), join(out, item.name), { recursive: true });
}

const hash = (text) => `sha256-${createHash("sha256").update(text).digest("base64")}`;
const inline = (html, tag) =>
  [...html.matchAll(new RegExp(`<${tag}(?![^>]*\\ssrc=)[^>]*>([\\s\\S]*?)</${tag}>`, "gi"))].map((match) => match[1]);
const policy = (text) =>
  text.replace(/(http-equiv="Content-Security-Policy"[^>]*?content=")([^"]*)"/i, (_, start, value) => {
    const rules = value.split(";").map((rule) => rule.trim()).filter(Boolean);
    for (const name of ["script-src", "style-src"]) {
      const at = rules.findIndex((rule) => rule.startsWith(`${name} `));
      if (at < 0) rules.push(`${name} 'self'`);
      else if (!rules[at].includes("'self'")) rules[at] = `${rules[at].replace(" 'none'", "")} 'self'`;
    }
    return `${start}${rules.join("; ")}"`;
  });
const tags = `<link rel="stylesheet" href="${base}_flow/flow.css"><script src="${base}_flow/flow.js" defer></script>`;

let pages = 0;
for (const item of readdirSync(out, { recursive: true, withFileTypes: true })) {
  if (!item.isFile() || !/\.(html|js|css)$/.test(item.name)) continue;
  const file = join(item.parentPath, item.name);
  const before = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
  let text = before.replaceAll("/review-gallery/", base);
  if (item.name.endsWith(".html")) {
    for (const tag of ["script", "style"]) {
      const old = inline(before, tag);
      inline(text, tag).forEach((body, index) => (text = text.replaceAll(hash(old[index]), hash(body))));
    }
    // v060 leaves out its head end tag, so the title is the second choice.
    text = policy(text);
    text = /<\/head>/i.test(text) ? text.replace(/<\/head>/i, () => `${tags}</head>`) : text.replace(/<\/title>/i, () => `</title>${tags}`);
    if (!text.includes("_flow/flow.js")) throw Error(`No head in ${relative(out, file)}`);
    pages++;
  }
  writeFileSync(file, text);
}

const routes = readdirSync(join(here, "routes")).filter((name) => name.endsWith(".js")).sort();
writeFileSync(
  join(out, "_flow/flow.js"),
  [
    `window.SOUQAK_DEMO_FRAMES = ${JSON.stringify(frames)};`,
    readFileSync(join(here, "flow.js"), "utf8"),
    ...routes.map((name) => readFileSync(join(here, "routes", name), "utf8")),
    "window.SouqakDemo.start();",
  ].join("\n"),
);
for (const name of ["flow.css", "start.css"]) cpSync(join(here, name), join(out, "_flow", name));
/* The start pages list every screen, by area, from the manifest. */
const escape = (text) => text.replace(/[&<>"]/g, (mark) => `&#${mark.charCodeAt(0)};`);
const areas = [["Website", "الموقع"], ["Vendor", "البائع"], ["Supplier", "المورد"], ["Factory", "المصنع"], ["Investor", "المستثمر"]];
const screens = (lang) =>
  areas.map(([area, ar]) => {
    const items = Object.entries(frames)
      .filter(([, frame]) => frame.area === area)
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([id, frame]) => {
        const href = `${frame[lang]}${frame[lang].includes("?") ? "&" : "?"}demo=${id}`;
        return `<li><a href="${escape(href)}">${id} ${escape(lang === "ar" ? frame.titleAr : frame.title)}</a></li>`;
      });
    return `<h3>${lang === "ar" ? ar : area} (${items.length})</h3>\n<ul class="screens">\n${items.join("\n")}\n</ul>`;
  }).join("\n");
for (const lang of ["ar", "en"]) {
  const source = readFileSync(join(here, `start-${lang}.html`), "utf8").replace("<!-- screens -->", () => screens(lang));
  writeFileSync(join(out, lang === "ar" ? "index.html" : "en.html"), source.replace("</head>", () => `${tags}</head>`));
}
if (!existsSync(join(out, "fonts-readex"))) throw Error("The Readex font folder is missing");
console.log(`Demo: ${Object.keys(frames).length} frames, ${pages} pages, ${routes.length} route files -> ${out}`);
