// Shared pieces of the Supplier review pages. Every picture is a plain drawing or a Lucide shape.
"use strict";
const Kit = (() => {
  const ar = Frame.lang === "ar";
  // L("عربي", "English") gives the text of the current page.
  const L = (arabic, english) => (ar ? arabic : english);
  const esc = (value) => String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  const shapes = {
    eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.750 10.750 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.750 10.750 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
    more: '<circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    corner: '<path d="M7 17V7h10M17 17 7 7"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    search: '<path d="m21 21-4.340-4.340"/><circle cx="11" cy="11" r="8"/>',
    plus: '<path d="M5 12h14M12 5v14"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    calendar: '<path d="M8 2v4M16 2v4M3 10h18"/><rect width="18" height="18" x="3" y="4" rx="2"/>',
    cart: '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.050 2.050h2l2.660 12.420a2 2 0 0 0 2 1.580h9.780a2 2 0 0 0 1.950-1.570l1.650-7.430H5.120"/>',
  };
  // Two-tone pictures: a pale body and a strong detail.
  const pale = 'fill="currentColor" stroke="none" opacity=".45"';
  const solid = 'fill="currentColor" stroke="none"';
  Object.assign(shapes, {
    "tone-calendar": `<rect x="3" y="5" width="18" height="16" rx="4" ${solid} opacity=".75"/><path d="M8 3v4M16 3v4"/><path stroke="#fff" d="M7 9.500h10"/><path stroke="#fff" stroke-width="1.500" d="m9 13.500 1.300-1v5M13 12.500h2.800l-1.600 5"/>`,
    "tone-quote": `<path ${pale} d="M8 2h8a5 5 0 0 1 5 5v2.500c-5 .5-8 3.500-7.500 11.500H8a5 5 0 0 1-5-5V9h3.500C8 9 8 8 8 7Z"/><path stroke-width="1.800" d="M20.500 14.300c-.5-.8-1.300-1.100-2.200-1.100-1.400 0-2.200.7-2.200 1.700 0 2.200 4.600 1.200 4.600 3.400 0 1.100-1 1.700-2.400 1.700-1 0-1.900-.4-2.400-1.200M18.300 12v1.200M18.300 20v1.300"/>`,
    "tone-cart": `<path ${pale} d="M6 6h15l-1.500 9H8Z"/><path d="M2.500 3h2.200L7.500 16.500h12M6 6h15l-1.500 8H7.500"/><circle cx="9" cy="20" r="1.300"/><circle cx="17.500" cy="20" r="1.300"/>`,
    "tone-wallet": `<path ${solid} opacity=".6" fill-rule="evenodd" d="M4 7h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8ZM16.200 14.500a1.500 1.500 0 1 0 3 0a1.500 1.500 0 1 0-3 0Z"/><path ${solid} d="M8 6.500C9 4 11 3 13 3s4 1.500 4.500 3.500Z"/>`,
    "tone-add-quote": `<path ${pale} d="M12 2h4a5 5 0 0 1 5 5v7.500h-4a3 3 0 0 0-3 3V22H8a5 5 0 0 1-5-5v-5h6a3 3 0 0 0 3-3Z"/><path ${solid} d="M21 15.500 15 22v-4a2.500 2.500 0 0 1 2.500-2.500Z"/><path stroke-width="2" d="M6.500 2.500v7M3 6h7"/>`,
    "tone-bag": `<path ${pale} d="M3.500 8h17l-1.300 11a3 3 0 0 1-3 2.500H7.800a3 3 0 0 1-3-2.500Z"/><path stroke-width="1.700" d="M8 11V7.500a4 4 0 0 1 8 0V11"/>`,
    "tone-box": `<path ${pale} d="M8.500 5.500 15 3l7 3v10l-7 4.500-6.500-3Z"/><path stroke-width="1.700" d="m8.500 6 6.500 2.700L22 6M15 9v11M2.500 11h4M3 14.500h3.500M4 18h2.500"/>`,
    "tone-message": `<path ${pale} d="M12 2.500c5.500 0 9.500 4 9.500 9.200s-4 9.300-9.500 9.300H5a2.500 2.500 0 0 1-2.500-2.500v-6.800C2.500 6.500 6.500 2.500 12 2.500Z"/><path stroke-width="1.700" d="M9 10h6M9 14h3.500"/>`,
  });
  const icon = (name, cls = "", width = 1.500) => `<svg class="k-icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes[name]}</svg>`;

  const marks = {
    check: '<circle cx="28" cy="28" r="28" fill="currentColor"/><path d="m18 32 7 7 14-14" fill="none" stroke="#fff" stroke-width="4"/>',
    cross: '<circle cx="28" cy="28" r="28" fill="currentColor"/><path d="m21 24 14 14m0-14L21 38" fill="none" stroke="#fff" stroke-width="4"/>',
    square: '<rect width="56" height="56" rx="10" fill="currentColor"/>',
  };
  // One figure: { label, value, icon, tone, gold, mark, cls }
  const figure = (f) => `<li class="k-figure ${f.cls || ""}"><span class="k-round ${f.tone || ""}">${icon(f.icon)}</span><dl><dt>${f.label}</dt><dd${f.gold ? ' class="k-gold"' : ""}><bdi>${f.value}</bdi></dd></dl>${f.mark ? `<svg class="k-mark" viewBox="0 0 56 56" aria-hidden="true">${marks[f.mark]}</svg>` : ""}</li>`;
  const figures = (label, list) => `<ul class="k-figures" aria-label="${label}">${list.map(figure).join("")}</ul>`;
  const head = (title, sub, extra = "") => `<div class="k-head"><div><h1>${title}</h1><p>${sub}</p></div>${extra}</div>`;
  const badge = (text, tone = "") => `<span class="k-badge ${tone}">${text}</span>`;
  const person = (name, place) => `<span class="k-person"><span class="k-avatar"></span><span>${name}<small>${place}</small></span></span>`;
  const status = {
    new: () => badge(L("جديد", "New"), "k-grey"),
    working: () => badge(L("قيد التنفيذ", "In progress"), "k-orange"),
    done: () => badge(L("مكتمل", "Completed")),
    cancelled: () => badge(L("ملغى", "Cancelled")),
  };
  // Unavailable view and more buttons of one row. reason: id of the visible line that explains them.
  const rowButtons = (name, reason) => `<span class="k-row-actions"><button type="button" class="k-square" disabled aria-describedby="${reason}" aria-label="${L("عرض", "View")} ${esc(name)}">${icon("eye")}</button><button type="button" class="k-square" disabled aria-describedby="${reason}" aria-label="${L("خيارات", "Options for")} ${esc(name)}">${icon("more", "", 1.800)}</button></span>`;
  // columns: [{ label, cls, wide }], rows: arrays of cell HTML. A phone shows each row as a card.
  const table = (caption, columns, rows, cls = "") => `<table class="k-table ${cls}"><caption class="vf-sr">${caption}</caption><thead><tr>${columns.map((c) => `<th scope="col" class="${c.cls || ""}">${c.label}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell, i) => `<td class="${columns[i].cls || ""}${columns[i].wide ? " k-wide" : ""}" data-label="${columns[i].label}">${cell}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  const num = (value) => `<bdi class="k-num">${value}</bdi>`;
  const money = (value) => num(L(`${value} ر.س`, `SAR ${value}`));
  return { L, esc, icon, figures, head, badge, person, status, rowButtons, table, num, money };
})();
