// Gives pages with a reduced header or side menu the full one of a finished sister page. The gallery itself is never changed.
// build.mjs calls chrome() on every page and writes chromeFiles() into the demo's _flow folder.
// Vendor and factory pages take theirs from F002 (frame.js, frame.css), the order pages from W046.
// No inline script or style here: the pages' own rules (CSP) allow files of the demo only.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

/* Pages drawn by their own script. header, side: the reduced parts to replace. current: the entry that is lit up.
   hide: a second language switch outside the header. */
const pages = {
  "v033-v034/index.html": { header: ".site-header", side: ".sidebar", menu: "vendor", current: "invest" },
  "v022-v025/index.html": { header: "#masthead", side: "#sidebar", menu: "vendor", current: "categories", change: categories, hide: ".preview #language" },
  "f001/index.html": { header: "header.top", side: "aside.sidebar", menu: "factory", current: "home", change: factoryHome },
};
/* Finished pages without a script: one file for each language and state. */
const orders = /^w047-w048\/(ar|en)-(detail|completed)\.html$/;

const read = (gallery, name) => readFileSync(join(gallery, name), "utf8").replaceAll("\r\n", "\n");
/* A sister page that changed must stop the build, not quietly leave half a header. */
const swap = (text, from, to) => {
  if (!text.includes(from)) throw Error(`chrome.mjs: not found in the sister page: ${from.slice(0, 80)}`);
  return text.replace(from, () => to);
};
const cut = (text, start, end) => {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from);
  if (from < 0 || to < 0) throw Error(`chrome.mjs: not found in the sister page: ${start}`);
  return text.slice(from, to + end.length);
};

/* ---------- Vendor and factory: F002 ---------- */

const frames = new Map();
function frame(gallery, lang, { menu, current, change }) {
  const key = [lang, menu, current, change?.name].join();
  if (frames.has(key)) return frames.get(key);
  const document = { documentElement: { style: { setProperty() {} } }, body: {} };
  runInNewContext(`${read(gallery, "f002-f003/frame.js")}\nFrame.page(options);`, {
    document, URLSearchParams, location: { search: `?lang=${lang}` }, options: { menu, current, homeTint: false, title: {}, body: "" },
  });
  const other = lang === "ar" ? "en" : "ar";
  let html = document.body.innerHTML;
  html = swap(html, cut(html, '<p class="vf-reason"', "</p>"), "").replaceAll(' aria-describedby="vf-reason"', "");
  html = swap(html, '<a class="vf-lang"', `<a class="vf-lang" hreflang="${other}"`);
  /* The flag is the British one, so it stands only beside "EN". */
  if (lang === "en") html = swap(html, '<span class="vf-flag"></span>', "");
  const parts = { header: cut(html, '<header class="vf-header">', "</header>"), side: cut(html, '<nav class="vf-side"', "</nav>") };
  if (!parts.side.includes('aria-current="page"')) throw Error(`chrome.mjs: no menu entry ${current}`);
  if (change) change(parts, lang, gallery);
  frames.set(key, parts);
  return parts;
}

/* V022 to V025: the entry opens its four lists, with the words of V026. chrome.js lights the list that is open. */
function categories(parts, lang, gallery) {
  const words = [...cut(read(gallery, `v026/${lang}.html`), '<ul id="catalog-links"', "</ul>").matchAll(/<li[^>]*>([^<]+)<\/li>/g)].map((match) => match[1]);
  if (words.length !== 4) throw Error("chrome.mjs: V026 has other category lists");
  const views = ["categories", "attributes", "tags", "brands"];
  const item = parts.side.match(/<li aria-current="page">([\s\S]*?)<\/li>/);
  parts.side = swap(parts.side, item[0], `<li class="vf-group"><button type="button" class="vf-group-button" aria-expanded="true" aria-controls="vf-lists">${item[1]
    }<svg class="vf-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg></button>
    <ul class="vf-lists" id="vf-lists">${words.map((word, index) => `<li data-view="${views[index]}">${word}</li>`).join("")}</ul></li>`);
}

/* F001: its own words, and buttons under the names that the factory's rules look for. */
function factoryHome(parts, lang) {
  const own = lang === "ar" ? [["عروض الاسعار", "عروض الأسعار"]] : [["Home", "Overview"], ["Manufacturing requests", "Manufacturing Requests"]];
  for (const [from, to] of own) parts.side = swap(parts.side, `<span>${from}</span>`, `<span>${to}</span>`);
  parts.side = swap(parts.side, '<div class="vf-menu">', '<div class="vf-menu" id="side-menu">')
    .replace(/<(li|p class="vf-logout")([^>]*)>([\s\S]*?)<\/(li|p)>/g, (_, tag, more, inside, end) => {
      const [, name] = inside.match(/<span>([^<]+)<\/span>/);
      return `<${tag}${more}><button type="button" aria-label="${name}">${inside}</button></${end}>`;
    });
  const [account] = parts.header.match(/<button class="vf-action"[^>]*>\s*<span class="vf-avatar"/) ?? [""];
  parts.header = swap(parts.header, account, account.replace("<button", '<button id="souqak-account"'));
}

/* ---------- The order pages: W046 ---------- */

const plain = (html) => html.replace(/ aria-(?:disabled|describedby)="[^"]*"/g, "");
function account(html, lang, gallery) {
  const source = read(gallery, "w046/ar-all.html");
  const words = {};
  const translate = (more) => Object.assign(words, more);
  for (const part of ["header", "account"]) {
    runInNewContext(cut(source, `// shared:${part} start\ntranslate({`, "\n});").replace(/^.*\n/, ""), { translate });
  }
  const word = (key) => {
    if (!(key in words)) throw Error(`chrome.mjs: W046 has no English for ${key}`);
    return words[key];
  };
  const part = (name) => {
    let text = cut(source, `<!-- shared:${name} start -->`, `<!-- shared:${name} end -->`).replace(/<!--.*?-->\n?/g, "");
    if (lang === "ar") return text;
    text = text.replace(/(data-copy="(\w+)"[^>]*>)[^<]*/g, (_, tag, key) => tag + word(key));
    text = text.replace(/aria-label="[^"]*"([^>]*data-label="(\w+)")/g, (_, rest, key) => `aria-label="${word(key)}"${rest}`);
    return text.replace(/placeholder="[^"]*"( data-placeholder="(\w+)")/g, (_, rest, key) => `placeholder="${word(key)}"${rest}`);
  };

  const language = html.match(/<a id="language" lang="(\w+)" hreflang="\w+" href="([^"]+)">/);
  let header = part("header");
  header = swap(header, cut(header, '<p class="header-note"', "</p>"), "");
  header = swap(header, header.match(/<a class="language"[^>]*>/)[0],
    `<a class="language" id="language" lang="${language[1]}" hreflang="${language[1]}" href="${language[2]}" aria-label="${lang === "ar" ? "EN English" : "العربية"}">`);
  if (lang === "en") header = swap(swap(header, cut(header, '<svg class="flag"', "</svg>"), ""), '<span id="language-name">EN</span>', '<span id="language-name">العربية</span>');
  /* The names that the rules of these two pages look for: storefront, wordmark, sidebar. */
  header = swap(swap(plain(header), 'class="store-header"', 'class="store-header storefront"'), 'class="logo"', 'class="logo wordmark"');

  let side = part("account");
  for (const note of ["acc-why", "acc-out-why"]) side = swap(side, cut(side, `<p class="why" id="${note}"`, "</p>"), "");
  side = swap(plain(side), 'class="acc-side"', 'class="acc-side sidebar"').replaceAll("acc-title", "profile-heading").replaceAll('class="profile-heading"', 'class="acc-title"');
  side = side.replace(/<span (class="acc-item[^"]*"(?: data-item="\w+")?) role="\w+">([\s\S]*?<\/span>)<\/span>(?=<\/li>|\s*<\/nav>)/g, '<button type="button" $1>$2</button>');
  /* The open entry keeps its class, and is a plain line as on the page before. */
  side = side.replace(/<li><button type="button" (class="acc-item" data-item="orders")>([\s\S]*?)<\/button><\/li>/, '<li class="current"><span $1 data-current>$2</span></li>');
  if ((side.match(/<button/g) ?? []).length !== 5 || !side.includes("data-current")) throw Error("chrome.mjs: W046 has another account menu");

  let text = swap(html, cut(html, '<header class="storefront">', "</header>"), box("account", lang, header));
  text = swap(text, cut(text, '<aside class="sidebar"', "</aside>"), "");
  return swap(text, '<div class="layout">', `<div class="layout demo-orders">${box("account", lang, side)}`);
}

/* ---------- Into the page ---------- */

/* The box around the header or menu carries their styles; it takes no room itself. */
const box = (kind, lang, inside) => `<div class="demo-chrome demo-${kind}" dir="${lang === "ar" ? "rtl" : "ltr"}">${inside}</div>`;
const file = (name) => `/review-gallery/_flow/${name}`;
/* The sister's letters are a file of the demo; many of these pages allow no font files. */
const fonts = (html) =>
  html.replace(/(http-equiv="Content-Security-Policy"[^>]*?content=")([^"]*)"/i, (_, start, value) => {
    const rules = value.split(";").map((rule) => rule.trim()).filter(Boolean);
    const at = rules.findIndex((rule) => rule.startsWith("font-src "));
    if (at < 0) rules.push("font-src 'self'");
    else if (!rules[at].includes("'self'")) rules[at] = `${rules[at].replace(" 'none'", "")} 'self'`;
    return `${start}${rules.join("; ")}"`;
  });

export const chrome = (html, name, gallery) => {
  const order = name.match(orders);
  if (order) {
    const text = fonts(account(html, order[1], gallery));
    return swap(text, "</head>", `<link rel="stylesheet" href="${file("chrome-account.css")}"></head>`);
  }
  const page = pages[name];
  if (!page) return html;
  const templates = ["ar", "en"].flatMap((lang) => {
    const parts = frame(gallery, lang, page);
    return ["header", "side"].filter((part) => page[part]).map((part) =>
      `<template data-chrome="${part}" data-lang="${lang}" data-old="${page[part]}"${page.hide ? ` data-hide="${page.hide}"` : ""}>${box(page.menu, lang, parts[part])}</template>`);
  });
  return swap(fonts(html), "</head>",
    `<link rel="stylesheet" href="${file("chrome-vendor.css")}">${templates.join("")}<script src="${file("chrome.js")}" defer></script></head>`);
};

/* ---------- Styles ---------- */

/* Keeps a sister's styles inside the box. The two ids that no element has put every rule above the page's own. */
const inside = ".demo-chrome:not(#a#b#c)";
const list = (selectors) => {
  const out = [""];
  let depth = 0;
  for (const mark of selectors) {
    if (mark === "(") depth++;
    if (mark === ")") depth--;
    if (mark === "," && !depth) out.push("");
    else out[out.length - 1] += mark;
  }
  return out.map((selector) => selector.trim().replace(/\s+/g, " "));
};
const scope = (css) => {
  let out = "";
  for (let at = 0, open; (open = css.indexOf("{", at)) >= 0;) {
    const head = css.slice(at, open).trim();
    let end = open + 1;
    for (let depth = 1; depth; end++) depth += css[end] === "{" ? 1 : css[end] === "}" ? -1 : 0;
    const body = css.slice(open + 1, end - 1).trim();
    at = end;
    if (head.startsWith("@font-face")) out += `${head}{${body}}\n`;
    else if (head.startsWith("@")) out += `${head}{\n${scope(body)}}\n`;
    else {
      const selectors = list(head).filter((selector) => !selector.startsWith("body[")).map((selector) => {
        if (selector.startsWith(".demo-")) return selector;
        if (/^(:root|body)$/.test(selector)) return inside;
        return /^\[dir=/.test(selector) ? inside + selector : `${inside} ${selector}`;
      });
      if (selectors.length) out += `${selectors.join(",")}{${body}}\n`;
    }
  }
  return out;
};
const start = `.demo-chrome:not(#a#b){all:initial;display:contents}
.demo-chrome:not(#a#b) *,.demo-chrome:not(#a#b) *::before,.demo-chrome:not(#a#b) *::after{all:revert-layer;box-sizing:border-box}
.demo-old{display:none!important}\n`;
const bare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/* The files for _flow, by name. */
export const chromeFiles = (gallery) => {
  const own = (name) => readFileSync(new URL(`chrome/${name}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const w046 = read(gallery, "w046/ar-all.html");
  const shared = ["base", "header", "account"].map((name) => cut(w046, `/* shared:${name} start */`, `/* shared:${name} end */`)).join("\n");
  return {
    "chrome-vendor.css": start + scope(bare(`${read(gallery, "f002-f003/frame.css")}\n${own("vendor.css")}`)),
    "chrome-account.css": start + scope(bare(`${shared}\n${own("account.css")}`)),
    "chrome.js": own("chrome.js"),
  };
};
