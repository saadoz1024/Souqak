/* Table lists that become cards on narrow pages, and the details drawer. Used with kit.js.
   Every text is a pair: [Arabic, English]. */
(() => {
  "use strict";
  const K = window.Kit, { t, raw, esc, $, $$ } = K;
  const live = () => $("main [data-rows]");

  /* cols: [{ text, cls }]; rows: [{ key, name, tags, cells: [html] }] */
  const row = (r, cols, attr = "") =>
    `<tr role="row" data-key="${esc(r.key)}" data-name="${esc(r.name)}" data-tags="${esc(JSON.stringify(r.tags))}" ${attr}>${r.cells
      .map((c, i) => `<td role="cell" class="${cols[i].cls || ""}"${cols[i].bare ? "" : ` data-l="${t(cols[i].text)}"`}>${c}</td>`).join("")}</tr>`;
  const table = (o) =>
    `<table class="list ${o.cls || ""}" role="table" aria-label="${t(o.label)}"><thead role="rowgroup"><tr role="row">${o.cols.map((c) => `<th role="columnheader" scope="col" class="${c.cls || ""}">${t(c.text)}</th>`).join("")}</tr></thead><tbody role="rowgroup" data-rows>${o.rows.map((r) => row(r, o.cols)).join("")}</tbody></table>${K.empty}`;
  const pill = (tone, text) => `<span class="pill pill-${tone}">${t(text)}</span>`;
  const square = (icon, label, o = {}) =>
    `<button type="button" class="act ${o.cls || ""}" aria-label="${t(label)}"${o.off ? ` disabled aria-describedby="${o.off}"` : ""}${o.data ? ` data-${o.data}` : ""}>${K.icon(icon, o.size || 18, 1.5)}</button>`;
  /* A search field and choices, in the order of the original. */
  const filters = (parts) =>
    `<form class="filters" role="search" aria-label="${t(["البحث والتصفية", "Search and filter"])}"><div class="filter-row">${parts
      .map((p) => (p.search ? `<label class="find">${K.icon("search", 20)}<span class="sr">${t(p.search)}</span><input type="search" data-search placeholder="${t(p.search)}"></label>` : K.pick(p))).join("")}</div></form>`;

  /* ---------- search and choices ---------- */
  let extra = () => true;
  const apply = () => {
    const form = $(".filters"), q = $("[data-search]", form).value.trim().toLowerCase();
    const want = $$("select[data-filter]", form).map((s) => [s.dataset.filter, s.value]).filter((x) => x[1] !== "0");
    const checks = $$("[data-check]:checked", form).map((c) => c.dataset.check);
    let n = 0;
    for (const tr of live().children) {
      const tags = JSON.parse(tr.dataset.tags);
      const ok = tr.dataset.name.toLowerCase().includes(q) && want.every(([k, v]) => String(tags[k]) === v) && checks.every((k) => tags[k]) && extra(tags);
      tr.hidden = !ok;
      n += ok ? 1 : 0;
    }
    $("main .empty").hidden = n > 0;
    return n;
  };
  const wire = (also) => {
    if (also) extra = also;
    const form = $(".filters");
    form.addEventListener("submit", (e) => e.preventDefault());
    form.addEventListener("input", () => { const n = apply(); K.say([`عدد النتائج: ${n}`, `${n} results`]); });
  };

  /* ---------- a visible message with undo ---------- */
  const toast = (text, undo) => {
    $("#toast")?.remove();
    document.body.insertAdjacentHTML("beforeend", `<div id="toast"><span>${t(text)}</span>${undo ? `<button type="button" id="undo">${t(["تراجع", "Undo"])}</button>` : ""}<button type="button" id="toast-x" aria-label="${t(["إغلاق الرسالة", "Close message"])}">${K.icon("x", 20)}</button></div>`);
    K.say(text);
    const end = (to) => { $("#toast")?.remove(); (to && to.isConnected ? to : $("main h1")).focus(); };
    $("#toast-x").addEventListener("click", () => end($("[data-view]", live())));
    if (undo) {
      $("#undo").addEventListener("click", () => { const to = undo(); K.say(["تم التراجع", "Undone"]); end(to); });
      $("#undo").focus();
    }
  };

  /* ---------- drawer ----------
     { title, sub, badge, body, foot, cls } ; ready(drawer, close) runs after it opens */
  const drawer = (o, from, ready) => {
    let page = $("#page");
    if (!page) {
      page = document.createElement("div");
      page.id = "page";
      page.append(...[...document.body.children].filter((e) => e.id !== "live" && e.tagName !== "SCRIPT"));
      document.body.prepend(page);
    }
    const top = scrollY;
    $("#toast")?.remove();
    page.insertAdjacentHTML("afterend", `<div class="shade"><section class="drawer ${o.cls || ""}" role="dialog" aria-modal="true" aria-labelledby="drawer-h"><header><div><h2 id="drawer-h" tabindex="-1">${t(o.title)}</h2><p><bdi>${esc(o.sub)}</bdi></p></div>${o.badge || ""}<button type="button" class="drawer-x" aria-label="${t(["إغلاق", "Close"])}">${K.icon("x", 26, 1.4)}</button></header>${o.body}<footer>${o.foot}</footer></section></div>`);
    const shade = $(".shade"), box = $(".drawer");
    page.inert = true;
    document.body.classList.add("open");
    scrollTo(0, 0);
    $("#drawer-h").focus({ preventScroll: true });
    const close = (keep) => {
      shade.remove();
      page.inert = false;
      document.body.classList.remove("open");
      scrollTo(0, top);
      if (!keep) (from && from.isConnected ? from : $("[data-view]", live()) || $("main h1")).focus();
    };
    $(".drawer-x").addEventListener("click", () => close());
    shade.addEventListener("click", (e) => { if (e.target === shade) close(); });
    shade.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); return close(); }
      if (e.key !== "Tab") return;
      const can = $$("button:not(:disabled), a[href], select:not(:disabled), input:not(:disabled)", box).filter((x) => x.getClientRects().length);
      const first = can[0], last = can[can.length - 1], at = document.activeElement;
      if (e.shiftKey && (at === first || at.id === "drawer-h")) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
    });
    if (ready) ready(box, close);
    return close;
  };
  const fact = (label, value, cls = "") => `<div class="fact ${cls}"><dt>${t(label)}</dt><dd>${value}</dd></div>`;

  window.Lists = { table, row, pill, square, filters, apply, wire, toast, drawer, fact, rows: live };
})();
