/* One page for all nine frames. A visited frame is kept in memory, so what was typed is still there on the way back.
   Nothing is stored, sent or put in the address: only the frame and the language are in it. */
(() => {
  "use strict";
  const { lang, t } = Auth;
  const { pages } = Reg;
  const other = lang === "en" ? "ar" : "en";
  const root = document.getElementById("app"), note = document.getElementById("preview-note");
  const kept = new Map();
  let current = "";
  const asked = () => { const code = new URLSearchParams(location.search).get("frame"); return pages[code] ? code : "v001"; };

  const wire = (node) => {
    /* The page's policy forbids style attributes, so sizes are set here. */
    node.querySelectorAll("[data-width]").forEach((e) => { e.style.width = `${e.dataset.width}%`; });
    node.querySelectorAll("[data-max]").forEach((e) => { e.style.maxWidth = `${e.dataset.max}px`; });
    node.querySelectorAll("[data-size]").forEach((e) => { [e.style.width, e.style.height] = e.dataset.size.split("x").map((n) => `${n}px`); });
    node.querySelectorAll("[data-eye]").forEach((b) => b.addEventListener("click", () => {
      b.setAttribute("aria-pressed", document.getElementById(b.dataset.eye).classList.toggle("shown"));
    }));
    node.querySelectorAll("select").forEach((s) => s.addEventListener("change", () => s.classList.toggle("empty", !s.value)));
    node.querySelectorAll("form").forEach((f) => f.addEventListener("submit", (e) => { e.preventDefault(); if (f.dataset.next) go(f.dataset.next); }));
  };

  const show = (code) => {
    const page = pages[code];
    let node = kept.get(code);
    current = code;
    document.title = `${t(...page.title)} | ${t("سوقك", "Souqak")}`;
    if (node) root.replaceChildren(node);
    else {
      node = document.createElement("div");
      node.innerHTML = page.render();
      kept.set(code, node);
      root.replaceChildren(node);
      wire(node);
      if (page.ready) page.ready(node);
    }
    const language = node.querySelector("#language");
    if (language) language.setAttribute("href", `?frame=${code}&lang=${other}`);
    note.innerHTML = `<p>${t("معاينة للمراجعة: بيانات نموذجية فقط، ولا يُرسل أو يُحفظ أي شيء. لا تكتب كلمة مرور حقيقية.", "Review preview: sample data only. Nothing is sent or kept. Do not type a real password.")}</p>${language ? "" : `<a href="?frame=${code}&amp;lang=${other}" hreflang="${other}" lang="${other}">${lang === "en" ? "العربية" : "English"}</a>`}`;
  };

  const go = (code) => {
    if (!pages[code]) return;
    history.pushState(null, "", `?frame=${code}&lang=${lang}`);
    show(code);
    scrollTo(0, 0);
    land();
  };
  /* A new step starts at its heading, so that Tab and screen readers begin at the top. */
  const land = () => {
    const title = root.querySelector("h1");
    if (title) { title.tabIndex = -1; title.focus({ preventScroll: true }); }
  };

  root.addEventListener("click", (e) => {
    const link = e.target.closest("a[href^='?frame=']");
    if (!link || link.id === "language" || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    go(new URLSearchParams(link.getAttribute("href")).get("frame"));
  });
  addEventListener("popstate", () => { show(asked()); land(); });
  addEventListener("pagehide", () => [...kept.keys()].forEach((code) => { if (code !== current) kept.delete(code); }));

  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "en" ? "ltr" : "rtl";
  show(asked());
})();
