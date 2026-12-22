/* Shared sign-in, recovery and registration shell. No storage, no requests: nothing typed is sent or kept.
   A page file calls Auth.frame("w011", { title: [ar, en], render, ready }); index.html calls Auth.start("w011"). */
(() => {
  "use strict";
  const query = new URLSearchParams(location.search);
  const lang = query.get("lang") === "en" ? "en" : "ar";
  const t = (ar, en) => (lang === "en" ? en : ar);
  const frames = {};
  let current = "";
  const url = (frame, language = lang) => `?frame=${frame}&amp;lang=${language}`;
  const svg = (size, body, extra = "") => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${body}</svg>`;
  /* Lucide shapes */
  const icons = {
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    alert: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4m0 4h.01"/>',
    check: '<path d="m5 12 5 5 9-10"/>',
  };
  const icon = (name, size = 18, extra = "") => svg(size, icons[name], extra);
  const art = (cls = "", label = "") => `<span class="art ${cls}" ${label ? `role="img" aria-label="${label}"` : ""}></span>`;
  /* Own plain flags, 20 x 14 */
  const flags = {
    en: '<rect width="20" height="14" fill="#fff"/><path d="M0 1h20M0 5h20M0 9h20M0 13h20" stroke="#c8313e" stroke-width="2"/><rect width="9" height="8" fill="#3c4a8c"/>',
    ar: '<rect width="20" height="14" fill="#1b7a43"/><path d="M5 10h10" stroke="#fff" stroke-width="1.4"/>',
    id: '<rect x=".5" y=".5" width="19" height="13" fill="#fff" stroke="#d1d5de"/><path d="M0 0h20v7H0z" fill="#d8293d"/>',
  };
  const flag = (name) => `<svg class="flag" viewBox="0 0 20 14" width="20" height="14" aria-hidden="true">${flags[name]}</svg>`;

  const other = lang === "en" ? "ar" : "en";
  const languageLink = () => `<a class="language" id="language" href="${url(current, other)}" hreflang="${other}" ${lang === "en" ? 'lang="ar" dir="rtl"' : ""}>${flag(other)}<span>${lang === "en" ? "العربية" : "الإنجليزية"}</span><svg class="caret" viewBox="0 0 10 6" width="10" height="6" aria-hidden="true"><path d="M0 0h10L5 6z" fill="currentColor"/></svg></a>`;

  /* Page with a header. steps: [4, 7] draws "step 4 of 7" and the line; tinted: grey page of the recovery frames. */
  const stepPage = (body, { steps, tinted = false } = {}) => `<div class="frame${tinted ? " tinted" : ""}">
    <header class="step-header${steps ? " has-steps" : ""}">${art("brand", t("سوقك", "Souqak"))}
      ${steps ? `<p class="step-pill">${t(`الخطوة <bdi>${steps[0]}</bdi> من <bdi>${steps[1]}</bdi>`, `Step ${steps[0]} of ${steps[1]}`)}</p>` : ""}
      ${languageLink()}</header>
    ${steps ? `<div class="progress" aria-hidden="true"><span data-width="${(steps[0] / steps[1]) * 100}"></span></div>` : ""}
    <main class="step-main">${body}</main></div>`;

  /* Page with the picture wall. Products are grey blocks the size of the object, photos fill their tile. */
  const tiles = ["o1", "", "", "o2", "o3", "", "", "o4", "o5", ""];
  const splitPage = (body) => `<div class="frame"><div class="split"><main class="split-main">${body}</main>
    <div class="wall" aria-hidden="true"><div class="wall-grid">${tiles.map((o) => (o ? `<div class="tile product">${art(o)}</div>` : '<div class="tile photo"></div>')).join("")}</div></div></div></div>`;

  /* Fields. Every id is used once a page; error: visible text under the field. */
  const describe = (id, error, by = "") => [error ? `${id}-error` : "", by].filter(Boolean).join(" ");
  const message = (id, error) => (error ? `<p class="message" id="${id}-error"><span>${error}</span>${icon("alert", 16)}</p>` : "");
  const wrap = (id, label, inner, { error, tight, plain, cls = "" } = {}) => `<div class="field${tight ? " tight" : ""}${plain ? " plain" : ""}"><label for="${id}">${label}</label><div class="control ${cls}${error ? " wrong" : ""}">${inner}</div>${message(id, error)}</div>`;
  const attrs = (id, { value = "", placeholder = "", error, by, ltr, mode, max } = {}) => `id="${id}" autocomplete="off" ${value ? `value="${value}"` : ""} placeholder="${placeholder || " "}" ${ltr ? 'dir="ltr"' : ""} ${mode ? `inputmode="${mode}"` : ""} ${max ? `maxlength="${max}"` : ""} ${error ? 'aria-invalid="true"' : ""} ${describe(id, error, by) ? `aria-describedby="${describe(id, error, by)}"` : ""}`;
  const input = (id, label, o = {}) => wrap(id, label, `${o.before || ""}<input type="text" ${attrs(id, o)}>`, o);
  const area = (id, label, o = {}) => wrap(id, label, `<textarea id="${id}" autocomplete="off" placeholder="${o.placeholder || ""}"></textarea>`, { ...o, cls: "area" });
  /* A text field drawn as dots, so that no browser offers to keep the sample value. */
  const password = (id, label, o = {}) => wrap(id, label, `<input type="text" class="secret${o.shown ? " shown" : ""}" spellcheck="false" autocapitalize="off" ${attrs(id, { ...o, ltr: !!o.value })}><button type="button" class="eye" data-eye="${id}" aria-pressed="${!!o.shown}" aria-label="${t("إظهار", "Show")} ${label}">${icon("eye", 20)}</button>`, { ...o, cls: `${o.eyeStart ? "eye-start" : ""} ${o.active ? "active" : ""}` });
  /* options: [[value, text], ...]; value: the chosen one, or placeholder for none. */
  const select = (id, label, options, o = {}) => wrap(id, label, `<select id="${id}" class="${o.value && !o.pale ? "" : "empty"}">${o.placeholder ? `<option value="">${o.placeholder}</option>` : ""}${options.map(([v, text]) => `<option value="${v}" ${v === o.value ? "selected" : ""}>${text}</option>`).join("")}</select>${icon("chevron", 16, 'class="chevron"')}`, o);
  const button = (text, { id = "", type = "submit", soft, off, by, cls = "" } = {}) => `<button type="${type}" ${id ? `id="${id}"` : ""} class="button ${soft ? "soft" : "primary"} ${cls}" ${off ? "disabled" : ""} ${by ? `aria-describedby="${by}"` : ""}>${text}</button>`;
  const link = (text, frame, { soft, cls = "" } = {}) => `<a class="button ${soft ? "soft" : "primary"} ${cls}" href="${url(frame)}">${text}</a>`;
  const heading = (title, lead, width) => `<h1>${title}</h1><p class="lead" ${width ? `data-max="${width}"` : ""}>${lead}</p>`;
  const go = (frame) => { location.href = url(frame).replace("&amp;", "&"); };

  const wire = (root) => {
    /* The page's policy forbids style attributes, so sizes are set here. */
    root.querySelectorAll("[data-width]").forEach((e) => { e.style.width = `${e.dataset.width}%`; });
    root.querySelectorAll("[data-max]").forEach((e) => { e.style.maxWidth = `${e.dataset.max}px`; });
    root.querySelectorAll("[data-size]").forEach((e) => { [e.style.width, e.style.height] = e.dataset.size.split("x").map((n) => `${n}px`); });
    root.querySelectorAll("[data-eye]").forEach((b) => b.addEventListener("click", () => {
      const on = document.getElementById(b.dataset.eye).classList.toggle("shown");
      b.setAttribute("aria-pressed", on);
    }));
    root.querySelectorAll("select").forEach((s) => s.addEventListener("change", () => s.classList.toggle("empty", !s.value)));
    root.querySelectorAll("form").forEach((f) => f.addEventListener("submit", (e) => { e.preventDefault(); if (f.dataset.next) go(f.dataset.next); }));
  };

  window.Auth = {
    lang, t, url, icon, icons, svg, art, flag, stepPage, splitPage, input, area, password, select, button, link, heading, message, go,
    frame: (code, page) => { frames[code] = page; },
    start: (first) => {
      current = frames[query.get("frame")] ? query.get("frame") : first;
      const page = frames[current], root = document.getElementById("app");
      document.documentElement.lang = lang;
      document.documentElement.dir = lang === "en" ? "ltr" : "rtl";
      document.title = `${t(...page.title)} | ${t("سوقك", "Souqak")}`;
      root.innerHTML = page.render();
      const note = document.getElementById("preview-note");
      note.innerHTML = `<p>${t("معاينة للمراجعة: بيانات نموذجية فقط، ولا يُرسل أو يُحفظ أي شيء. لا تكتب كلمة مرور حقيقية.", "Review preview: sample data only. Nothing is sent or kept. Do not type a real password.")}</p>${document.getElementById("language") ? "" : `<a href="${url(current, other)}" hreflang="${other}" lang="${other}">${lang === "en" ? "العربية" : "English"}</a>`}`;
      wire(root);
      if (page.ready) page.ready(root);
    },
  };
  /* A page kept by the browser's back button must not keep typed values. */
  addEventListener("pagehide", () => document.querySelectorAll("form").forEach((f) => f.reset()));
})();
