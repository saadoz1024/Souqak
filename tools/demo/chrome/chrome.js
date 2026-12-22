/* Puts the full header and side menu in the place of a page's reduced ones. chrome.mjs wrote them into the page as
   templates, one for each language. The page's own script may draw the old ones again, so this keeps watching. */
(() => {
  "use strict";
  const root = document.documentElement;
  const params = new URLSearchParams(location.search);
  const boxes = new Map();

  const make = (template) => {
    const box = template.content.firstElementChild.cloneNode(true);
    /* The same page in the other language, with everything else that its address says. */
    const other = new URLSearchParams(params);
    other.set("lang", template.dataset.lang === "ar" ? "en" : "ar");
    box.querySelector(".vf-lang")?.setAttribute("href", `?${other}`);
    /* The entry with lists of its own opens and closes, and the open list is lit up. */
    const view = params.get("view") || "categories";
    box.querySelector(`[data-view="${CSS.escape(view)}"]`)?.setAttribute("aria-current", "page");
    const group = box.querySelector(".vf-group-button");
    group?.addEventListener("click", () => {
      const open = group.getAttribute("aria-expanded") !== "true";
      group.setAttribute("aria-expanded", String(open));
      group.nextElementSibling.hidden = !open;
    });
    return box;
  };

  const place = () => {
    const lang = root.lang.startsWith("en") ? "en" : "ar";
    for (const template of document.querySelectorAll("template[data-chrome]")) {
      if (template.dataset.lang !== lang) {
        boxes.get(template)?.remove();
        continue;
      }
      const old = document.querySelector(template.dataset.old);
      if (!old) continue;
      if (!boxes.has(template)) boxes.set(template, make(template));
      const box = boxes.get(template);
      if (template.dataset.hide) document.querySelector(template.dataset.hide)?.classList.add("demo-old");
      if (box.nextElementSibling !== old) old.before(box);
      /* The old part stays, empty: the page's script may want to draw into it again. */
      if (old.childNodes.length) old.replaceChildren();
      if (!old.classList.contains("demo-old")) old.classList.add("demo-old");
      if (template.dataset.chrome === "side" && !box.parentElement.classList.contains("demo-layout")) box.parentElement.classList.add("demo-layout");
    }
  };

  const start = () => {
    place();
    new MutationObserver(place).observe(document.body, { childList: true, subtree: true });
    new MutationObserver(place).observe(root, { attributes: true, attributeFilter: ["lang"] });
  };
  /* After the page's own scripts, and before the demo's rules start at "load". */
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
