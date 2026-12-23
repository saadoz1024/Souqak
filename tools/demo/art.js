/* Puts the design's pictures into the grey boxes. The pictures are not in Git: build.mjs copies them from the
   art folder to _art and lists them in SOUQAK_ART.files. Without them, or when one fails to load, the grey box
   stays. The maps are tools/demo/art/*.json. See tools/demo/art/README.md. */
(() => {
  "use strict";
  const art = window.SOUQAK_ART;
  const demo = window.SouqakDemo;
  if (!art || !demo) return;
  /* The language switch shows the flag of the language it leads to. The maps name the British one, for the Arabic pages. */
  const flag = (key) => (key === "flag" && (document.documentElement.lang.slice(0, 2) || demo.lang) === "en" ? "v030-flag" : key);
  /* "product" picks the picture by the product's name, wherever its row stands: the first item of the list in shared.json
     that has one of its words, and one of "with" if it names any. The name is read from the box's parent, or from "words"
     inside "near". A box without a picture shows the same small sign everywhere (art.css). */
  art.choose = (element, entry, index) => {
    if (entry.art !== "product") return { entry, key: flag([].concat(entry.art)[index % [].concat(entry.art).length]) };
    /* The page of one product may settle it: "watch", or "none" for a product that has no picture (vendor-2). */
    const kind = element.closest("main[data-picture]")?.dataset.picture;
    if (kind === "none") return { entry, key: null };
    const place = entry.near ? element.closest(entry.near) : element.parentElement;
    const name = kind || (entry.words ? [...(place?.querySelectorAll(entry.words) ?? [])] : [place]).map((part) => part?.textContent ?? "").join(" ").toLowerCase();
    const product = art.products.find((item) => [item.words, item.with ?? [""]].every((words) => words.some((word) => name.includes(word))));
    return { entry: { ...product, ...entry }, key: product?.art ?? null };
  };

  if (!art.files.length) return;
  const have = new Set(art.files);
  const loaded = new Map();
  const load = (key) => {
    if (!loaded.has(key)) {
      loaded.set(key, new Promise((done) => {
        const image = new Image();
        image.onload = () => done(image.src);
        image.onerror = () => done(null);
        image.src = `${art.base}_art/${encodeURIComponent(key)}.webp`;
      }));
    }
    return loaded.get(key);
  };

  const entries = () => {
    const area = demo.frames[demo.frame]?.area;
    return [...(art.frames[demo.frame] ?? []), ...(area ? art.frames[`*${area}`] ?? [] : []), ...(art.frames["*"] ?? [])];
  };

  /* "start" and "end" follow the reading direction of the page. */
  const position = (at) => {
    const rtl = getComputedStyle(document.documentElement).direction === "rtl";
    return at.replace("start", rtl ? "right" : "left").replace("end", rtl ? "left" : "right");
  };

  /* A box whose name changed to a product without a picture is a grey box again. */
  const empty = (element) => {
    for (const name of ["background-image", "background-size", "background-position", "background-repeat", "background-color"]) element.style.removeProperty(name);
    if (element.getAttribute("role") === "img") element.removeAttribute("aria-label");
    for (const name of ["art", "artKey", "artWanted"]) delete element.dataset[name];
  };

  /* A product's box without a picture says so with a sign, so that it does not look like a picture that failed to load. */
  const sign = (element, entry) => {
    if (entry.art === null || entry.product) element.dataset.artEmpty = entry.keep ? "behind" : "box";
  };

  const fill = async (element, entry, key) => {
    element.dataset.artWanted = key;
    const url = await load(key);
    if (element.dataset.artWanted !== key) return;
    if (!url) return sign(element, entry);
    delete element.dataset.artEmpty;
    const set = (name, value) => element.style.setProperty(name, value, "important");
    set("background-image", `url("${url}")`);
    set("background-size", entry.fit ?? "contain");
    set("background-position", position(entry.at ?? "center"));
    set("background-repeat", "no-repeat");
    if (!entry.keep) set("background-color", entry.color ?? "transparent");
    element.dataset.art = entry.keep ? "behind" : "box";
    element.dataset.artKey = key;
    for (const hidden of entry.hide ? element.querySelectorAll(entry.hide) : []) hidden.style.visibility = "hidden";
    /* A box with controls inside keeps its own roles. A picture box gets a name, or is hidden when it only decorates. */
    if (entry.keep || element.closest("button,a[href]")) return;
    const alt = entry.alt?.[document.documentElement.lang.slice(0, 2) || demo.lang];
    if (alt) {
      element.setAttribute("role", "img");
      element.setAttribute("aria-label", alt);
      element.removeAttribute("aria-hidden");
    } else element.setAttribute("aria-hidden", "true");
  };

  const paint = () => {
    const taken = new Set();
    for (const entry of entries()) {
      [...document.querySelectorAll(entry.on)].forEach((element, index) => {
        /* The first entry that matches a box wins, so a frame can override a shared one. */
        if (taken.has(element)) return;
        taken.add(element);
        const chosen = art.choose(element, entry, index);
        const found = { ...chosen.entry, product: entry.art === "product" }, key = chosen.key;
        /* A page may copy a box while its picture still loads: the copy is marked as wanted but has no picture yet. */
        if (key && have.has(key) && (element.dataset.artWanted !== key || !element.dataset.art)) fill(element, found, key);
        if (!key && element.dataset.artWanted) empty(element);
        if (!key || !have.has(key)) sign(element, found);
      });
    }
  };

  const start = () => {
    paint();
    let queued = false;
    /* Pages redraw their lists with their own script, so new boxes are filled again. */
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      setTimeout(() => { queued = false; paint(); }, 0);
    }).observe(document.body, { childList: true, subtree: true });
    /* A page that switches language in place keeps its boxes: paint them again for the new label and reading direction. */
    new MutationObserver(() => {
      for (const element of document.querySelectorAll("[data-art-wanted]")) delete element.dataset.artWanted;
      paint();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ["lang", "dir"] });
  };
  if (document.readyState === "complete") start();
  else addEventListener("load", start, { once: true });
})();
