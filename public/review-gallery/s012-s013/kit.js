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
  Object.assign(shapes, {
    "square-plus": '<rect width="18" height="18" x="3" y="3" rx="4"/><path d="M8 12h8M12 8v8"/>',
    download: '<path d="M12 3v11M8 10.5l4 4 4-4M7 6.5A8 8 0 1 0 17 6.5"/>',
    sliders: '<path stroke-width="2" d="M5 3v9M5 17v4M12 3v3M12 11v10M19 3v11M19 19v2M2.5 14.5h5M9.5 8.5h5M16.5 16.5h5"/>',
    period: '<path d="M8 3v3M16 3v3"/><path fill="currentColor" fill-rule="evenodd" stroke="none" d="M7 4h10a4 4 0 0 1 4 4v5.2a5.5 5.5 0 0 0-8 7.8H7a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4ZM5 9v1.5h14V9Z"/><circle cx="17.5" cy="17.5" r="3.5"/><path d="M17.5 16v1.7l1 .8"/>',
  });
  // Two-tone pictures: a pale body and a strong detail.
  const pale = 'fill="currentColor" stroke="none" opacity=".45"';
  const solid = 'fill="currentColor" stroke="none"';
  Object.assign(shapes, {
    "tone-calendar": `<rect x="3" y="5" width="18" height="16" rx="4" ${solid} opacity=".75"/><path d="M8 3v4M16 3v4"/><path stroke="#fff" d="M7 9.5h10"/><path stroke="#fff" stroke-width="1.5" d="m9 13.5 1.3-1v5M13 12.5h2.8l-1.6 5"/>`,
    "tone-quote": `<path ${pale} d="M8 2h8a5 5 0 0 1 5 5v2.5c-5 .5-8 3.5-7.5 11.5H8a5 5 0 0 1-5-5V9h3.5C8 9 8 8 8 7Z"/><path stroke-width="1.8" d="M20.5 14.3c-.5-.8-1.3-1.1-2.2-1.1-1.4 0-2.2.7-2.2 1.7 0 2.2 4.6 1.2 4.6 3.4 0 1.1-1 1.7-2.4 1.7-1 0-1.9-.4-2.4-1.2M18.3 12v1.2M18.3 20v1.3"/>`,
    "tone-cart": `<path ${pale} d="M6 6h15l-1.5 9H8Z"/><path d="M2.5 3h2.2L7.5 16.5h12M6 6h15l-1.5 8H7.5"/><circle cx="9" cy="20" r="1.3"/><circle cx="17.5" cy="20" r="1.3"/>`,
    "tone-wallet": `<path ${solid} opacity=".6" fill-rule="evenodd" d="M4 7h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8ZM16.2 14.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0Z"/><path ${solid} d="M8 6.5C9 4 11 3 13 3s4 1.5 4.5 3.5Z"/>`,
    "tone-add-quote": `<path ${pale} d="M12 2h4a5 5 0 0 1 5 5v7.5h-4a3 3 0 0 0-3 3V22H8a5 5 0 0 1-5-5v-5h6a3 3 0 0 0 3-3Z"/><path ${solid} d="M21 15.5 15 22v-4a2.5 2.5 0 0 1 2.5-2.5Z"/><path stroke-width="2" d="M6.5 2.5v7M3 6h7"/>`,
    "tone-bag": `<path ${pale} d="M3.5 8h17l-1.3 11a3 3 0 0 1-3 2.5H7.8a3 3 0 0 1-3-2.5Z"/><path stroke-width="1.7" d="M8 11V7.5a4 4 0 0 1 8 0V11"/>`,
    "tone-box": `<path ${pale} d="M8.5 5.5 15 3l7 3v10l-7 4.5-6.5-3Z"/><path stroke-width="1.7" d="m8.5 6 6.5 2.7L22 6M15 9v11M2.5 11h4M3 14.5h3.5M4 18h2.5"/>`,
    "tone-message": `<path ${pale} d="M12 2.5c5.5 0 9.5 4 9.5 9.2s-4 9.3-9.5 9.3H5a2.5 2.5 0 0 1-2.5-2.5v-6.8C2.5 6.5 6.5 2.5 12 2.5Z"/><path stroke-width="1.7" d="M9 10h6M9 14h3.5"/>`,
    "tone-timer": `<circle cx="12" cy="12" r="9.5" ${pale}/><path stroke-width="2" d="m9 10.5 2.5 2.5L15 9.5"/>`,
    "tone-check": `<circle cx="12" cy="12" r="9.5" ${pale}/><path stroke-width="2" d="m7.5 12.5 3.2 3.2L17 9"/>`,
    "tone-users": `<circle cx="9" cy="8" r="4" ${solid}/><path ${solid} d="M2 20c0-4 3-6.5 7-6.5s7 2.5 7 6.5Z"/><path ${pale} d="M14.5 4.2a4 4 0 0 1 0 7.6c1.3-2 1.3-5.5 0-7.6ZM17 13.8c3 .6 5 2.8 5 6.2h-4.2c0-2.5-.2-4.5-.8-6.2Z"/>`,
    "tone-truck": `<path ${pale} d="M4 5h10v12H2.5V11H8V8.5H3ZM15.5 8h3L22 12v5h-6.5Z"/><path stroke-width="1.7" d="M2 8.2h5M2 11h4"/><circle cx="7.5" cy="18" r="2.2" ${solid}/><circle cx="17.5" cy="18" r="2.2" ${solid}/>`,
    "tone-bag-check": `<path ${pale} d="M3.5 8h17l-1.3 11a3 3 0 0 1-3 2.5H7.8a3 3 0 0 1-3-2.5Z"/><path stroke-width="1.7" d="M8 11V7.5a4 4 0 0 1 8 0V11"/><path stroke-width="2.2" d="m13.5 17.5 2.3 2.3 5-5"/>`,
    "tone-parcel": `<path ${solid} opacity=".6" d="m4 7.5 9-4.5 8 3.5v10.5L11.5 21 4 17.5Z"/><path stroke-width="1.7" d="M7 6l8 3.5V12"/>`,
    "tone-parcel-stop": `<path ${pale} d="m3 7.5 9-4.5 8.5 3.5V13a5.5 5.5 0 0 0-7.5 7l-2 .8-8-3.5Z"/><path stroke-width="1.7" d="M6.5 6l7.5 3.2V12"/><circle cx="17.5" cy="17.5" r="4" ${solid}/><path stroke="#fff" d="m16.2 18.8 2.6-2.6"/>`,
    "tone-layers": `<path ${pale} d="m12 3 9 4.5-9 4.5-9-4.5Z"/><path stroke-width="1.8" d="m3.5 12 8.5 4.2 8.5-4.2M3.5 16l8.5 4.2 8.5-4.2"/>`,
    "tone-info": `<circle cx="12" cy="12" r="9.5" ${pale}/><path stroke-width="2.2" d="M12 11.5V17M12 7.5h.01"/>`,
    "tone-bag-down": `<path ${pale} d="M3.5 8h17l-.8 6.5H14V21H7.8a3 3 0 0 1-3-2.5Z"/><path stroke-width="1.7" d="M8 11V7.5a4 4 0 0 1 8 0V11M5 15.5h8"/><path stroke-width="2" d="M18 14v7m-2.5-2.5L18 21l2.5-2.5"/>`,
  });
  const icon = (name, cls = "", width = 1.5) => `<svg class="k-icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes[name]}</svg>`;

  const marks = {
    check: '<circle cx="28" cy="28" r="28" fill="currentColor"/><path d="m18 32 7 7 14-14" fill="none" stroke="#fff" stroke-width="4"/>',
    cross: '<circle cx="28" cy="28" r="28" fill="currentColor"/><path d="m21 24 14 14m0-14L21 38" fill="none" stroke="#fff" stroke-width="4"/>',
    cart: '<path d="M4 14h40l-6 24H12Z" fill="currentColor"/><circle cx="16" cy="46" r="5" fill="currentColor"/><circle cx="36" cy="46" r="5" fill="currentColor"/>',
    truck: '<path d="M4 14h28v28H4ZM34 24h11l9 9v9H34Z" fill="currentColor"/><circle cx="16" cy="45" r="6" fill="currentColor"/><circle cx="42" cy="45" r="6" fill="currentColor"/>',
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
  const rowButtons = (name, reason) => `<span class="k-row-actions"><button type="button" class="k-square" disabled aria-describedby="${reason}" aria-label="${L("عرض", "View")} ${esc(name)}">${icon("eye")}</button><button type="button" class="k-square" disabled aria-describedby="${reason}" aria-label="${L("خيارات", "Options for")} ${esc(name)}">${icon("more", "", 1.8)}</button></span>`;
  // columns: [{ label, cls, wide }], rows: arrays of cell HTML. A phone shows each row as a card.
  const table = (caption, columns, rows, cls = "") => `<table class="k-table ${cls}"><caption class="vf-sr">${caption}</caption><thead><tr>${columns.map((c) => `<th scope="col" class="${c.cls || ""}">${c.label}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell, i) => `<td class="${columns[i].cls || ""}${columns[i].wide ? " k-wide" : ""}" data-label="${columns[i].label}">${cell}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  const num = (value) => `<bdi class="k-num">${value}</bdi>`;
  const money = (value) => num(L(`${value} ر.س`, `SAR ${value}`));
  return { L, esc, icon, figures, head, badge, person, status, rowButtons, table, num, money };
})();
