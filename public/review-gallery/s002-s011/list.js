// Pieces of the list pages: top button, filters, tabs, row buttons, pages. Sample data only.
"use strict";
const List = (() => {
  const { L, esc, icon } = Kit;
  const code = (value) => `<bdi dir="ltr" class="l-strong">${value}</bdi>`;
  const mainButton = (text, reason, name = "square-plus", cls = "") => `<div class="l-top"><button type="button" class="l-main ${cls}" disabled aria-describedby="top-note">${icon(name)}${text}</button><p class="vf-note" id="top-note">${reason}</p></div>`;
  const search = (placeholder) => `<label class="l-search">${icon("search")}<span class="vf-sr">${placeholder}</span><input type="search" id="q" placeholder="${placeholder}" autocomplete="off"></label>`;
  // options: [[value, text]]; label shows before the choice, name is read aloud.
  const choice = ({ id, name, label = "", pic = "", options }) => `<label class="l-choice">${pic ? icon(pic) : ""}${label ? `<span>${label}</span>` : `<span class="vf-sr">${name}</span>`}<select id="${id}">${options.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select>${icon("down", "l-arrow")}</label>`;
  const advanced = (reason) => `<button type="button" class="l-advanced" disabled aria-describedby="${reason}">${icon("sliders")}${L("تصفية متقدمة", "Advanced filter")}</button>`;
  const filters = (inner, note) => `<div class="k-card l-filters" role="search">${inner}<p class="vf-note" id="rows-note">${note}</p></div>`;
  const tabs = (label, list) => `<div class="l-tabs" role="tablist" aria-label="${label}">${list.map(([key, text, count], i) => `<button type="button" role="tab" id="tab-${key}" data-tab="${key}" aria-controls="rows" aria-selected="${i === 0}" tabindex="${i ? -1 : 0}">${text}<span class="l-count">${count}</span></button>`).join("")}</div>`;
  // The view button works when a page gives open; the options button never does here.
  const actions = (name, key) => `<span class="k-row-actions"><button type="button" class="k-square${key === undefined ? "" : " l-live"}" ${key === undefined ? 'disabled aria-describedby="rows-note"' : `data-open="${key}"`} aria-label="${L("عرض", "View")} ${esc(name)}">${icon("eye")}</button><button type="button" class="k-square" disabled aria-describedby="rows-note" aria-label="${L("خيارات", "Options for")} ${esc(name)}">${icon("more", "", 1.4)}</button></span>`;
  const pages = () => {
    const numbers = L([200, 0, 7, 6, 5, 0, 1], [1, 0, 5, 6, 7, 0, 200]);
    const number = (n) => (n ? `<li><button type="button" disabled aria-describedby="pages-note" aria-label="${L("صفحة", "Page")} ${n}"${n === 6 ? ' aria-current="page"' : ""}>${n}</button></li>` : '<li aria-hidden="true">....</li>');
    return `<div class="l-foot"><div class="l-result"><p>${L("عرض 1 إلى 10 من 20 نتيجة", "Showing 1 to 10 of 20 results")}</p><p class="vf-note" id="pages-note">${L("تغيير الصفحة غير متاح في المعاينة.", "Changing page is unavailable in this preview.")}</p></div>
      <nav class="l-pages" aria-label="${L("الصفحات", "Pages")}"><button type="button" class="l-step" disabled aria-describedby="pages-note">${icon("right", "k-flip")}${L("السابق", "Previous")}</button><ul>${numbers.map(number).join("")}</ul><button type="button" class="l-step" disabled aria-describedby="pages-note">${L("التالي", "Next")}${icon("left", "k-flip")}</button></nav>
      <div class="l-size"><label for="size">${L("عرض", "Show")}</label><span class="l-size-box"><select id="size" disabled aria-describedby="pages-note"><option>10</option></select>${icon("down")}</span></div></div>`;
  };
  const empty = () => `<p class="l-empty" id="empty" hidden>${L("لا توجد نتائج. غيّر البحث أو التصفية.", "No results. Change the search or the filter.")}</p><p class="vf-sr" id="found" role="status"></p>`;

  // rows: [{ find, status, month, tab }] in the order of the table rows.
  function wire(rows) {
    const $ = (id) => document.getElementById(id);
    const lines = [...document.querySelectorAll("#rows tbody tr")];
    const tabList = [...document.querySelectorAll("[role=tab]")];
    let tab = tabList[0]?.dataset.tab;
    // The full hint is cut on the narrowest phones; the label still says it all.
    if (matchMedia("(max-width: 359px)").matches) $("q").placeholder = L("ابحث ...", "Search ...");
    const update = (say) => {
      const words = $("q").value.trim().toLowerCase();
      const wanted = { status: $("status")?.value, month: $("month")?.value };
      let shown = 0;
      rows.forEach((row, i) => {
        const ok = row.find.toLowerCase().includes(words) && (!wanted.status || row.status === wanted.status) && (!wanted.month || row.month === wanted.month) && (!tab || tab === tabList[0].dataset.tab || row.tab === tab);
        lines[i].hidden = !ok;
        shown += ok;
      });
      $("empty").hidden = shown > 0;
      if (say) $("found").textContent = L(`عدد الصفوف المعروضة: ${shown}`, `Rows shown: ${shown}`);
    };
    $("q").addEventListener("input", () => update(true));
    ["status", "month"].forEach((id) => $(id)?.addEventListener("change", () => update(true)));
    tabList.forEach((button, i) => {
      const pick = (target) => {
        tab = target.dataset.tab;
        tabList.forEach((b) => { b.setAttribute("aria-selected", b === target); b.tabIndex = b === target ? 0 : -1; });
        $("rows").setAttribute("aria-labelledby", target.id);
        update(true);
      };
      button.addEventListener("click", () => pick(button));
      button.addEventListener("keydown", (event) => {
        const forward = document.documentElement.dir === "rtl" ? "ArrowLeft" : "ArrowRight";
        const step = event.key === forward ? 1 : ["ArrowLeft", "ArrowRight"].includes(event.key) ? -1 : 0;
        if (!step) return;
        const next = tabList.at((i + step) % tabList.length);
        next.focus();
        pick(next);
      });
    });
  }
  return { code, mainButton, search, choice, advanced, filters, tabs, actions, pages, empty, wire };
})();
