/* Shared parts of the dashboard review previews. Texts, card fields, buttons and filters come in as data.
   Every text is a pair: [Arabic, English]. Icons are Lucide shapes (ISC licence) or our own plain drawings. */
(() => {
  "use strict";
  const query = new URLSearchParams(location.search);
  const lang = query.get("lang") === "en" ? "en" : "ar";
  const other = lang === "ar" ? "en" : "ar";
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const raw = (p) => (Array.isArray(p) ? p[lang === "ar" ? 0 : 1] : String(p));
  const t = (p) => esc(raw(p));
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const url = (frame, page = "index.html") => `${page}?frame=${frame}&amp;lang=${lang}`;

  const LINE = {
    "square-plus": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M8 12h8"/><path d="M12 8v8"/>',
    "search": '<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>',
    "sliders-vertical": '<path d="M10 8h4"/><path d="M12 21v-9"/><path d="M12 8V3"/><path d="M17 16h4"/><path d="M19 12V3"/><path d="M19 21v-5"/><path d="M3 14h4"/><path d="M5 10V3"/><path d="M5 21v-7"/>',
    "chevron-down": '<path d="m6 9 6 6 6-6"/>',
    "chevron-right": '<path d="m9 18 6-6-6-6"/>',
    "chevron-left": '<path d="m15 18-6-6 6-6"/>',
    "heart": '<path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"/>',
    "package": '<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><polyline points="3.29 7 12 12 20.71 7"/><path d="m7.5 4.27 9 5.15"/>',
    "star": '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.12 2.12 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.12 2.12 0 0 0 1.597-1.16z"/>',
    "badge-check": '<path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76"/><path d="m16 9-5.5 5.5L8 12"/>',
    "eye": '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
    "lock-open": '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
    "message-circle-more": '<path d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719"/><path d="M8 12h.01"/><path d="M12 12h.01"/><path d="M16 12h.01"/>',
    "message-square-text": '<path d="M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z"/><path d="M7 11h10"/><path d="M7 15h6"/><path d="M7 7h8"/>',
    "shopping-cart": '<path d="m2.05 2.05 1.099-.028a1 1 0 0 1 1.008.815l2.69 14.347A1 1 0 0 0 7.83 18H18"/><path d="M4.563 5h16.435a1 1 0 0 1 .981 1.204l-1.026 6.226A2 2 0 0 1 18.962 14H6.25"/><circle cx="18" cy="20" r="2"/><circle cx="8" cy="20" r="2"/>',
    "trash": '<path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    "plus": '<path d="M5 12h14"/><path d="M12 5v14"/>',
    "minus": '<path d="M5 12h14"/>',
    "bookmark": '<path d="M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z"/>',
    "send": '<path d="M10.03 15.76a3 3 0 0 0-1.8-1.8l-5.71-2.08a1 1 0 0 1 .1-1.8l17-7a1 1 0 0 1 1.3 1.3l-7 17a1 1 0 0 1-1.86-.04z"/><path d="M20.7 3.3 9.34 14.66"/>',
    "arrow-right": '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
    "file-text": '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
    "camera": '<path d="M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z"/><circle cx="12" cy="13" r="3"/>',
    "link": '<path d="m11 6 1.5-1.5a5 5 0 0 1 8.415 3.51A5 5 0 0 1 19.5 11.5L18 13"/><path d="m13 18-1.5 1.5a5 5 0 0 1-8.415-3.51A5 5 0 0 1 4.5 12.5L6 11"/><path d="m9 15 6-6"/>',
    "ellipsis": '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    "ellipsis-vertical": '<circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/>',
    "eye-off": '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.8 10.8 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
    "square-pen": '<path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z"/>',
    "x": '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    "cloud-download": '<path d="M12 21v-8"/><path d="M5 16.748A7 7 0 1 1 15.71 9h1.79a4.5 4.5 0 0 1 1.5 8.742"/><path d="m9 18 3 3 3-3"/>',
    "shopping-bag": '<path d="M16 10a4 4 0 0 1-8 0"/><path d="M3.103 6.034h17.794"/><path d="M3.4 5.467a2 2 0 0 0-.4 1.2V20a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.667a2 2 0 0 0-.4-1.2l-2-2.667A2 2 0 0 0 17 2H7a2 2 0 0 0-1.6.8z"/>',
    "calendar": '<path d="M8 2v3"/><path d="M16 2v3"/><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/>',
    "clock": '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    "check": '<path d="M20 6 9 17l-5-5"/>',
    "user": '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    "circle-power": '<circle cx="12" cy="12" r="10"/><path d="M12 7v4"/><path d="M7.998 9.003a5 5 0 1 0 8-.005"/>',
    "download": '<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>',
    "file": '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/>',
    "package-open": '<path d="M12 22v-9"/><path d="M15.17 2.21a1.67 1.67 0 0 1 1.63 0L21 4.57a1.93 1.93 0 0 1 0 3.36L8.82 14.79a1.66 1.66 0 0 1-1.64 0L3 12.43a1.93 1.93 0 0 1 0-3.36z"/><path d="M20 13v3.87a2.06 2.06 0 0 1-1.11 1.83l-6 3.08a1.93 1.93 0 0 1-1.78 0l-6-3.08A2.06 2.06 0 0 1 4 16.87V13"/><path d="M21 12.43a1.93 1.93 0 0 0 0-3.36L8.83 2.2a1.64 1.64 0 0 0-1.63 0L3 4.57a1.93 1.93 0 0 0 0 3.36l12.18 6.86a1.64 1.64 0 0 0 1.63 0z"/>',
    "shopping-basket": '<path d="m15 11-1 9"/><path d="m19 11-4-7"/><path d="M2 11h20"/><path d="m3.5 11 1.6 7.4a2 2 0 0 0 2 1.6h9.8a2 2 0 0 0 2-1.6l1.7-7.4"/><path d="M4.5 15.5h15"/><path d="m5 11 4-7"/><path d="m9 11 1 9"/>',
  };
  const icon = (name, size = 20, width = 1.5) =>
    `<svg class="ic ic-${name}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${LINE[name]}</svg>`;

  /* Two-tone pictures for the figures: our own plain drawings, soft part first. */
  const DUO = {
    user: '<ellipse cx="12" cy="17" rx="8" ry="4.600"/><circle class="soft" cx="12" cy="7" r="4.500"/>',
    box: '<path class="soft" d="M12 2 21 6v12l-9 4-9-4V6Z"/><path class="cut" d="m6 9.500 9.500-4.300 2 .9L8 10.400ZM6 13.500l3 1.200V16l-3-1.200Z"/>',
    bag: '<path class="soft" d="M3.500 8h17l-1.300 11.500c-.2 1.600-1.200 2.500-2.800 2.500H7.600c-1.600 0-2.600-.9-2.800-2.500Z"/><path d="M7.200 10V7a4.800 4.800 0 0 1 9.600 0v3h-1.600V7a3.200 3.200 0 0 0-6.400 0v3Z"/>',
    done: '<circle class="soft" cx="12" cy="12" r="10"/><path class="cut" d="m10.700 15.800-3.500-3.500 1.300-1.300 2.200 2.200 4.800-4.900 1.300 1.300Z"/>',
    clock: '<circle class="ring" cx="12" cy="12" r="9.500"/><path class="arc" d="M12 2.500a9.500 9.500 0 0 1 9.500 9.500"/><path class="soft" d="M10.800 6h2v5.400l3.600 2.100-1 1.700-4.600-2.700Z"/>',
    hidden: '<path class="soft" d="M1.500 12C4 7.300 7.700 5 12 5s8 2.300 10.500 7c-2.500 4.700-6.200 7-10.500 7S4 16.700 1.500 12Zm10.500 4a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z"/><path d="m3.500 2.200 18.300 18.300-1.300 1.300L2.200 3.500Z"/>',
    eye: '<path class="soft" d="M1.500 12C4 7.300 7.700 5 12 5s8 2.300 10.500 7c-2.500 4.700-6.200 7-10.500 7S4 16.700 1.500 12Z"/><circle cx="12" cy="12" r="3.600"/>',
    money: '<path class="soft" d="M8.500 8h7c3.500 2.500 5.500 6 5.500 9 0 3.200-2 5-5 5H8c-3 0-5-1.800-5-5 0-3 2-6.500 5.500-9Z"/><path d="M8 2.500h8L14.500 7h-5ZM11.300 11h1.500v1.200h1.700v1.500h-3v1h1.700a1.600 1.600 0 0 1 0 3.600h-.4v1.200h-1.500v-1.200H9.500v-1.500h3.200v-.9H11a1.700 1.700 0 0 1 .3-3.500Z"/>',
  };
  const duo = (name, size, cls = "") => `<svg class="duo ${cls}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="currentColor" aria-hidden="true">${DUO[name]}</svg>`;
  const star = '<svg class="star" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path class="star-b" d="m12 3 2.700 6 6.500.600-4.900 4.300 1.500 6.400L12 17Z"/><path class="star-a" d="m12 3-2.700 6-6.500.600 4.900 4.300-1.500 6.400L12 17Z"/></svg>';
  /* A plain sign of our own for the riyal; the word is in the hidden label. */
  const riyal = `<svg class="riyal" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" aria-hidden="true"><path d="M7 2v10.500c0 2-1 3-4.500 3.700M12 3v14M2.500 11.500l15-3.200M2.500 14.500 17.500 11M12 17.500l5.500-1.300"/></svg><span class="sr">${t(["ريال سعودي", "Saudi riyals"])}</span>`;
  const verified = (tone) => `<svg class="ok ok-${tone}" viewBox="0 0 24 24" width="14" height="14" role="img" aria-label="${t(["موثّق", "Verified"])}"><g>${LINE["badge-check"]}</g></svg>`;

  /* Controls. off = id of the visible reason; a link that works needs none. */
  const act = (o, cls) => {
    const body = `${o.icon ? icon(o.icon, o.size || 20) : ""}<span>${t(o.text)}</span>`;
    if (o.off) return `<button type="button" class="${cls}" disabled aria-describedby="${o.off}">${body}</button>`;
    if (o.href) return `<a class="${cls}" href="${o.href}"${o.label ? ` aria-label="${t(o.label)}"` : ""}>${body}</a>`;
    return `<button type="button" class="${cls}"${o.id ? ` id="${o.id}"` : ""}>${body}</button>`;
  };
  const pick = (o, i = 0) =>
    `<label class="pick ${o.cls || ""}" data-w="${o.w || ""}">${o.icon ? icon(o.icon, 16) : ""}<span class="${o.hide ? "sr" : "pick-l"}">${t(o.label)}</span><select data-filter="${o.key || i}"${o.off ? ` disabled aria-describedby="${o.off}"` : ""}>${o.options.map((x, n) => `<option value="${esc(x.value ?? n)}">${t(x.text || x)}</option>`).join("")}</select>${icon("chevron-down", 16)}</label>`;
  const heart = (name, cls = "") => `<button type="button" class="heart ${cls}" data-heart aria-pressed="false" aria-label="${t(["إضافة إلى المفضلة: ", "Add to favourites: "])}${t(name)}">${icon("heart", cls ? 24 : 20)}</button>`;

  /* ---------- frame: the released vendor header and side menu ---------- */
  const SPRITE = `<svg class="vf-sprite" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><symbol id="vf-home" viewBox="0 0 20 20"><path d="M1.6 8.5c0-1 .4-1.8 1.2-2.4L8.4 2c1-.7 2.2-.7 3.2 0l5.6 4.1c.8.6 1.2 1.4 1.2 2.4l-.9 6.6c-.3 2.3-1.7 3.4-3.7 3.4H6.2c-2 0-3.4-1.1-3.7-3.4Z"/><path d="M8.400 14.500h3.200"/></symbol><symbol id="vf-home-on" viewBox="0 0 20 20"><path fill="currentColor" fill-rule="evenodd" stroke="none" d="M1 8.500c0-1.200.5-2.100 1.4-2.800L8 1.500c1.200-.9 2.800-.9 4 0l5.600 4.200c.9.7 1.400 1.600 1.4 2.800l-.9 6.700c-.4 2.500-2 3.800-4.3 3.800H6.200c-2.300 0-3.900-1.300-4.3-3.8ZM8.500 14h3a1 1 0 0 1 0 2h-3a1 1 0 0 1 0-2Z"/></symbol><symbol id="vf-box" viewBox="0 0 20 20"><path d="M10 1.5 17.5 4.8v10.4L10 18.7 2.5 15.2V4.8Z"/><path d="M2.5 6 10 9.5 17.5 5.8M10 9.5v9.2M13.7 3.1 6.2 6.9M5 10.7h1.7"/></symbol><symbol id="vf-box-on" viewBox="0 0 20 20"><path fill="currentColor" fill-rule="evenodd" stroke="none" d="M10 1 18 4.5v11L10 19.2 2 15.5v-11ZM3.8 5.5 9.2 3c.6-.2 1.2 0 1.8.3L6 5.9ZM8.8 7.5l5.7-2.8 1.7.8-5.8 2.9ZM4.8 10h2.2v1.1H4.8Z"/></symbol><symbol id="vf-bag" viewBox="0 0 20 20"><path d="M2.500 6.500h15l-1.100 10c-.2 1.300-.9 2-2.2 2H5.800c-1.3 0-2-.7-2.2-2Z"/><path d="M6 6.500c0-2.9 1.7-4.9 4-4.900s4 2 4 4.9"/></symbol><symbol id="vf-bag-on" viewBox="0 0 20 20"><path fill="currentColor" stroke="none" d="M2 6h16l-1.100 10.7c-.2 1.5-1.1 2.3-2.6 2.3H5.7c-1.500 0-2.4-.8-2.6-2.3Z"/><path d="M6.200 6.500c0-2.9 1.6-4.9 3.8-4.900s3.8 2 3.8 4.9"/></symbol><symbol id="vf-users" viewBox="0 0 20 20"><circle cx="7.5" cy="6.2" r="3.4"/><ellipse cx="7.500" cy="15" rx="6.400" ry="2.900"/><path d="M13 3.400a3 3 0 0 1 0 5.700M15.800 12.300c1.4.5 2.300 1.3 2.3 2.400 0 .9-.7 1.600-1.9 2.100"/></symbol><symbol id="vf-invest" viewBox="0 0 20 20"><path d="M8.500 1.600C14.500 1.900 18.600 5.800 18.600 10.500c0 4.6-3.6 8.100-8.100 8.100-1.3 0-2-.7-2-2Z"/><path d="M2 10.500h16.500M8.500 6C4.700 6.400 2 8.900 2 11.800c0 2.8 2.7 4.800 6.5 4.900"/></symbol><symbol id="vf-invest-on" viewBox="0 0 20 20"><path fill="currentColor" stroke="none" d="M9 1.1C14.7 1.4 19 5.2 19 10.1H9ZM9 11.6h8C16.5 15.9 13.2 18.8 9 18.9ZM8 6.2v3.9H3C3.6 8 5.5 6.4 8 6.2ZM1.3 11.6H8V17C4.5 16.8 1.6 14.6 1.3 11.6Z"/></symbol><symbol id="vf-factory" viewBox="0 0 20 20"><path d="M1.8 17.5h15.7M4 17.5 5.2 6.5h4.9l1 11M10.6 10.5h2.6L15.8 17M9.6 3.6c.8-1.3 1.8-1.6 2.6-.9s1 1.3 1.8 1 1.4-1.2 2.5-1.3 1.9.4 2 1.1"/></symbol><symbol id="vf-shapes" viewBox="0 0 20 20"><path d="M4.1 2.5h3.8l1.8 3-1.8 3h-3.8l-1.8-3ZM12.2 7.5h3.8l1.8 3-1.8 3h-3.8l-1.8-3ZM4.1 11.6h3.8l1.8 3-1.8 3h-3.8l-1.8-3Z"/></symbol><symbol id="vf-shapes-on" viewBox="0 0 20 20"><path fill="currentColor" d="M4.1 2.5h3.8l1.8 3-1.8 3h-3.8l-1.8-3ZM12.2 7.5h3.8l1.8 3-1.8 3h-3.8l-1.8-3ZM4.1 11.6h3.8l1.8 3-1.8 3h-3.8l-1.8-3Z"/></symbol><symbol id="vf-wallet" viewBox="0 0 20 20"><path d="M1.600 7.800C1.600 5 3.100 3.500 5.800 3.500H9M1.600 7.500V15c0 2.2 1.500 3.500 3.8 3.500h9.200c2.3 0 3.9-1.3 3.9-3.5V9.700c0-1.9-1.3-3.200-3.1-3.200H5.500M9 3.800c1.4-1.7 2.9-2.4 4.4-2 1.700.4 2.6 2 2.600 4.700M7.500 3.500v3"/><circle cx="14.5" cy="11.8" r="1.1"/></symbol><symbol id="vf-wallet-on" viewBox="0 0 20 20"><path fill="currentColor" fill-rule="evenodd" stroke="none" d="M1 6h14.7c2.100 0 3.3 1.3 3.300 3.300V16c0 1.9-1.3 3-3.3 3H4.300C2.3 19 1 17.900 1 16ZM13.0 12.5a1.5 1.5 0 1 0 3.0 0a1.5 1.5 0 1 0 -3.0 0Z"/><path d="M1.600 5.500c.4-1.300 1.5-2 3-2h2.6"/><path fill="currentColor" stroke="none" d="M7 5c.8-2.500 2.800-4 5-4s3.800 1.500 4.5 4Z"/></symbol><symbol id="vf-buy" viewBox="0 0 20 20"><path d="M2 6.500h16M2.6 6.500 3.900 16.500c.2 1.3 1 2 2.3 2h4.800M3.3 14.5h8.200M17.700 6.500v2.3M6 6.500c0-3 1.700-5 4-5s4 2 4 5M15.700 11.500v6.500m-2.3-2.2 2.3 2.3 2.3-2.3"/></symbol><symbol id="vf-gear" viewBox="0 0 20 20"><path d="M7.5 3.5C8.5 2.5 9 1.7 10 1.7s1.5.8 2.5 1.8h2.9c.7 0 1.1.4 1.1 1.1v2.9c1.2 1 2 1.7 2 2.5s-.8 1.5-2 2.5v2.9c0 .7-.4 1.1-1.1 1.1h-2.9c-1 1-1.5 1.8-2.5 1.8s-1.5-.8-2.5-1.8H4.6c-.7 0-1.1-.4-1.1-1.1v-2.9c-1.2-1-2-1.7-2-2.5s.8-1.5 2-2.5V4.6c0-.7.4-1.1 1.1-1.1Z"/><circle cx="10" cy="10" r="2.8"/></symbol><symbol id="vf-store" viewBox="0 0 20 20"><path d="M2.6 9.5 2.3 5c0-1 .7-1.7 1.8-1.7h11.8c1.1 0 1.9.7 1.8 1.7l-.3 4.5M2.4 6.5c-.9 1.2-1 2.5-.4 3.3.4.5 1 .7 1.8.7h12.4c.8 0 1.4-.2 1.8-.7.6-.8.5-2.1-.4-3.3M6.3 10.5c.2-.9.7-1.6 1.4-1.9M12.3 8.6c.7.3 1.2 1 1.4 1.9M2.6 10.5v6c0 1.3.8 2 2 2h10.8c1.2 0 2-.7 2-2v-6M7.6 14.8c1.4 1 3.4 1 4.8 0"/></symbol><symbol id="vf-store-on" viewBox="0 0 20 20"><path fill="currentColor" stroke="none" d="M1.5 9.7 1.9 4.4C2 3.3 2.9 2.75 4 2.75h12c1.1 0 2 .55 2.1 1.65l.4 5.3c.1 1.8-2.6 1.8-3.5.4-1 1.4-2.6 1.4-3.5.1-.6.6-2.4.6-3 0-.9 1.3-2.5 1.3-3.5-.1-.9 1.4-3.6 1.4-3.5-.4Z"/><path d="M2.6 10.5v6c0 1.3.8 2 2 2h10.8c1.2 0 2-.7 2-2v-6M7.6 14.8c1.4 1 3.4 1 4.8 0"/></symbol><symbol id="vf-card" viewBox="0 0 20 20"><rect x="1.600" y="4.500" width="16.800" height="13" rx="3.500"/><path d="M1.6 8.500h16.8M8.3 14.500h1.6M12.2 14.500h2.800"/></symbol><symbol id="vf-card-on" viewBox="0 0 20 20"><path fill="currentColor" fill-rule="evenodd" stroke="none" d="M1 7.6V7c0-2 1.4-3.2 3.2-3.2h11.6C17.6 3.8 19 5 19 7v.6ZM1 9h18v6c0 1.8-1.4 3-3.2 3H4.2C2.4 18 1 16.8 1 15ZM8.3 14h2v1h-2ZM12 14h3.5v1H12Z"/></symbol><symbol id="vf-truck" viewBox="0 0 20 20"><path d="M2 4.5h9.8M12.5 4.6V15.5M12.5 6.5h1.7c2.3.3 4.3 3 4.3 5.5M18.5 12v2c0 .9-.7 1.5-1.6 1.5H16M12.5 13.5h2.6M2 6.6h3.4M2 9.5h2.7M1.6 11.4V14c0 .9.7 1.5 1.6 1.5h.7M7.8 15.5H12"/><circle cx="5.9" cy="15.4" r="1.9"/><circle cx="14" cy="15.4" r="1.9"/></symbol><symbol id="vf-truck-on" viewBox="0 0 20 20"><path fill="currentColor" fill-rule="evenodd" stroke="none" d="M2 4h10.4c.5.2.7.7.7 1.3V16H1v-4.5h4.2L9 6.5 7.6 4.7ZM4.6 15.4a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0-2.6 0Z"/><path d="M2 4.5h9.8M2 6.6h3.4M2 9.5h2.7M12.5 6.5h1.7c2.3.3 4.3 3 4.3 5.5v2c0 .9-.7 1.5-1.6 1.5H16M13 13.5h2"/><circle cx="5.9" cy="15.4" r="1.9"/><circle cx="14" cy="15.4" r="1.9"/></symbol><symbol id="vf-bell" viewBox="0 0 20 20"><path d="M10 2.5c3.6 0 6 2.6 6.2 6l.3 2.3c.1.7 1 1.4 1 2.6 0 1.6-1 2.6-2.5 2.9-1.5.3-3.2.4-5 .4s-3.5-.1-5-.4c-1.5-.3-2.5-1.3-2.5-2.9 0-1.2.9-1.9 1-2.6l.3-2.3C4 5.1 6.4 2.5 10 2.5Z"/><path d="M7.2 16.6c.3 1.5 1.4 2.6 2.8 2.6s2.5-1.1 2.8-2.6"/></symbol><symbol id="vf-bell-on" viewBox="0 0 20 20"><path fill="currentColor" stroke="none" d="M10 2.5c3.6 0 6 2.6 6.2 6l.3 2.3c.1.7 1 1.4 1 2.6 0 1.6-1 2.6-2.5 2.9-1.5.3-3.2.4-5 .4s-3.5-.1-5-.4c-1.5-.3-2.5-1.3-2.5-2.9 0-1.2.9-1.9 1-2.6l.3-2.3C4 5.1 6.4 2.5 10 2.5Z"/><path d="M7.2 16.6c.3 1.5 1.4 2.6 2.8 2.6s2.5-1.1 2.8-2.6"/></symbol><symbol id="vf-shield" viewBox="0 0 20 20"><path d="M10 2.7c1.1 0 4.3 1.3 6.1 2.3.9.5 1.4 1.3 1.4 2.5v3.9c0 4.2-4 7.1-7.5 8.2-3.5-1.1-7.5-4-7.5-8.2V7.5c0-1.2.5-2 1.4-2.5C5.7 4 8.9 2.7 10 2.7Z"/><path d="M7.5 11.5 8.8 12.8 13.5 8.6"/></symbol><symbol id="vf-shield-on" viewBox="0 0 20 20"><path fill="currentColor" fill-rule="evenodd" stroke="none" d="M10 2.2c1.2 0 4.4 1.3 6.3 2.3 1.1.6 1.7 1.6 1.7 2.9v4c0 4.3-4.3 7.2-8 8.3-3.7-1.1-8-4-8-8.3v-4c0-1.3.6-2.3 1.7-2.9C5.6 3.5 8.8 2.2 10 2.2ZM13.2 7.7 9 11.9 7.5 10.6 6.5 11.7 9 14l5.3-5Z"/></symbol><symbol id="vf-palette" viewBox="0 0 20 20"><path d="M10 2.5c5 0 8.5 3.5 8.5 8 0 2.1-1.1 3.4-3 3.4h-2.3c-1.1 0-1.7.6-1.7 1.8v2c0 1.2-.6 1.8-1.7 1.8C5.2 19.5 1.6 15.8 1.6 11 1.6 6.3 5.2 2.5 10 2.5Z"/><circle cx="8" cy="8" r="1.2"/><circle cx="13.8" cy="9" r="1.2"/><circle cx="5.6" cy="13.4" r="0.3"/></symbol><symbol id="vf-palette-on" viewBox="0 0 20 20"><path fill="currentColor" fill-rule="evenodd" stroke="none" d="M10 2c5.2 0 9 3.6 9 8.7 0 2.3-1.5 3.6-3.6 3.6h-1.9c-.9 0-1.5.5-1.5 1.4v1.8c0 1.5-.8 2.3-2.2 2.3C4.9 19.8 1 16 1 11 1 5.9 5 2 10 2ZM6.4 8.2a1.5 1.5 0 1 0 3.0 0a1.5 1.5 0 1 0 -3.0 0ZM12.2 9.1a1.5 1.5 0 1 0 3.0 0a1.5 1.5 0 1 0 -3.0 0ZM5.0 13.5a0.6 0.6 0 1 0 1.2 0a0.6 0.6 0 1 0 -1.2 0Z"/></symbol><symbol id="vf-users-on" viewBox="0 0 20 20"><circle fill="currentColor" cx="7.5" cy="6.2" r="3.4"/><ellipse fill="currentColor" cx="7.5" cy="15" rx="6.4" ry="2.9"/><path fill="currentColor" d="M13 3.400a3 3 0 0 1 0 5.700ZM15.800 12.300c1.400.5 2.300 1.300 2.300 2.400 0 .9-.7 1.600-1.900 2.100Z"/></symbol></svg>`;
  const CART = `<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" overflow="visible" width="20" height="20"><path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" d="M.2.75h1.1c1.100 0 1.800.7 2.100 1.900"/><path d="M3 3c0-.7.500-1.200 1.2-1.200h13.600c.600 0 1.100.5 1.100 1.100V5H3Z"/><path d="M2.300 7h16.600v5.600c0 1.300-1.100 2.4-2.400 2.400H4.700c-1.3 0-2.3-1-2.4-2.3Z"/><circle cx="6.4" cy="18.600" r="1.600"/><circle cx="14.100" cy="18.600" r="1.600"/></svg>`;
  const BELL = `<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" width="20" height="20"><path d="M10 .2C6.5.2 4.400 3 4.400 6.400v3.200c0 1.500-.8 2.2-1.600 2.900-.9.800-.9 2.100 0 2.900.6.600 1.600.9 2.6.9h9.200c1 0 2-.3 2.600-.9.900-.8.900-2.1 0-2.900-.8-.7-1.600-1.4-1.600-2.900V6.400C15.600 3 13.500.2 10 .2Z"/><path d="M7.400 18.200h5.2c-.4.900-1.4 1.600-2.6 1.600s-2.2-.7-2.6-1.600Z"/></svg>`;
  const FILLED = "home box bag users invest shapes wallet store card truck bell shield palette".split(" ");
  const VENDOR_MENU = [
    ["home", ["الرئيسية", "Home"]],
    ["box", ["الطلبات", "Orders"], 8],
    ["bag", ["المنتجات", "Products"]],
    ["users", ["الموردين", "Suppliers"]],
    ["invest", ["الاستثمار", "Investment"]],
    ["factory", ["المصانع", "Factories"]],
    ["box", ["المنتجات الرقمية", "Digital products"]],
    ["shapes", ["الفئات والسمات", "Categories and attributes"]],
    ["users", ["العملاء", "Customers"]],
    ["wallet", ["المحفظة", "Wallet"]],
    ["buy", ["شراء من متاجر اخرى", "Buy from other stores"]],
    ["gear", ["إعدادات المتجر", "Store settings"]],
  ];
  const menuIcon = (n) =>
    `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${FILLED.includes(n) || document.getElementById(`vf-${n}-on`) ? `<use class="vf-off" href="#vf-${n}"/><use class="vf-on" href="#vf-${n}-on"/>` : `<use href="#vf-${n}"/>`}</svg>`;
  const LOGOUT = `<p class="vf-logout"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.8 5.200C12.600 3.200 10.800 2 8.700 2 4.900 2 2 5.600 2 10s2.900 8 6.700 8c2.100 0 3.900-1.200 5.100-3.200M8.500 10H18m-3-3 3 3-3 3"/></svg><span>${t(["تسجيل الخروج", "Log out"])}</span></p>`;
  const mainMenu = (menu, current, tinted = []) =>
    `<p class="vf-title" id="vf-side-title">${t(["لوحة التحكم", "Dashboard"])}</p><div class="vf-menu"><ul>${menu
      .map(([ic, text, n], i) => `<li${i === current ? ' aria-current="page"' : ""}${tinted.includes(i) ? ' class="vf-tinted"' : ""}>${menuIcon(ic)}<span>${t(text)}</span>${n ? `<span class="vf-count">${n}</span>` : ""}</li>`)
      .join("")}</ul>${LOGOUT}</div>`;
  const settingsMenu = () => {
    const row = (ic, text) => `<li>${menuIcon(ic)}<span>${t(text)}</span></li>`;
    const sub = [["إعدادات الشحن", "Shipping settings"], ["إدارة شركات الشحن", "Shipping companies"], ["مناطق الشحن", "Shipping zones"]];
    return `<p class="vf-back" id="vf-side-title">${icon("arrow-right", 20, 1.4)}<span>${t(["العودة للوحة التحكم", "Back to dashboard"])}</span></p><div class="vf-menu"><ul>${row("store", ["بيانات المتجر", "Store details"])}${row("card", ["الباقات والدفع", "Plans and payment"])}<li class="vf-group"><span class="vf-row" aria-current="true">${menuIcon("truck")}<span>${t(["الشحن", "Shipping"])}</span><span class="vf-chevron">${icon("chevron-down", 20)}</span></span><ul class="vf-sub">${sub.map((s, i) => `<li${i ? "" : ' aria-current="page"'}><span class="vf-sub-dot" aria-hidden="true"></span>${t(s)}</li>`).join("")}</ul></li>${row("bell", ["الإشعارات", "Notifications"])}${row("shield", ["الأمان", "Security"])}${row("palette", ["المظهر", "Appearance"])}</ul>${LOGOUT}</div>`;
  };
  const header = () => {
    const chev = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" width="16" height="16"><path d="m2.500 6.500 7.500 7 7.500-7"/></svg>';
    const to = new URLSearchParams(location.search);
    to.set("lang", other);
    return `<header class="vf-header"><div class="vf-top"><ul class="vf-links" aria-label="${t(["روابط الموقع", "Site links"])}">${[["مول", "Mall"], ["عضويتنا", "Membership"], ["من نحن", "About us"], ["اتصل بنا", "Contact us"], ["اكواد خصم", "Discount codes"]].map((x) => `<li>${t(x)}</li>`).join("")}</ul>
<p class="vf-reason" id="vf-reason">${t(["معاينة للمراجعة ببيانات تجريبية: البحث والسلة والإشعارات والحساب في هذا الشريط غير متاحة.", "Review preview with sample data: search, cart, notifications and account in this bar are unavailable."])}</p>
<a class="vf-lang" dir="ltr" lang="${other}" hreflang="${other}" href="?${esc(to)}"><span class="vf-flag"></span><span>${lang === "ar" ? "EN" : "العربية"}</span>${chev}</a></div>
<div class="vf-bar"><div class="vf-logo" role="img" aria-label="${t(["مكان شعار المتجر", "Store logo placeholder"])}"></div>
<div class="vf-search"><button class="vf-category" type="button" disabled aria-describedby="vf-reason">${chev}<span>${t(["جميع الفئات", "All categories"])}</span></button><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true" width="20" height="20"><circle cx="9.500" cy="9.500" r="8"/><path d="m15.500 15.500 3 3"/></svg><input type="search" disabled aria-label="${t(["البحث في المتجر", "Search the store"])}" aria-describedby="vf-reason" placeholder="${t(["ابحث عن منتج أو علامة تجارية هنا", "Search for a product or brand"])}"></div>
<div class="vf-actions"><button class="vf-action" type="button" disabled aria-label="${t(["السلة، 0", "Cart, 0"])}" aria-describedby="vf-reason" id="vf-cart">${CART}<span class="vf-badge">0</span></button><button class="vf-action" type="button" disabled aria-label="${t(["الإشعارات، 0", "Notifications, 0"])}" aria-describedby="vf-reason">${BELL}<span class="vf-badge">0</span></button><button class="vf-action" type="button" disabled aria-label="${t(["الحساب", "Account"])}" aria-describedby="vf-reason"><span class="vf-avatar"></span></button></div></div></header>`;
  };
  /* page: { title, body, height, menu, current, tinted, settings, cls, after, ready } */
  const show = (page) => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = lang === "ar" ? "rtl" : "ltr";
    document.title = `${raw(page.title)} | ${raw(["سوقك", "Souqak"])}`;
    root.style.setProperty("--menu-h", `${page.height - (page.settings ? 276 : 278)}px`);
    document.body.className = `${page.settings ? "vf-settings" : ""} ${page.cls || ""}`.trim();
    document.body.innerHTML = `${SPRITE}<div id="page">${header()}<div class="vf-body"><nav class="vf-side" aria-labelledby="vf-side-title"></nav><main class="vf-content">${page.body}</main></div></div>${page.after || ""}<p class="sr" id="live" role="status"></p>`;
    $(".vf-side").innerHTML = page.settings ? settingsMenu() : mainMenu(page.menu || VENDOR_MENU, page.current, page.tinted);
    wire();
    if (page.ready) page.ready();
  };
  const say = (p) => {
    if (!$("#live")) document.body.insertAdjacentHTML("beforeend", '<p class="sr" id="live" role="status"></p>');
    $("#live").textContent = raw(p);
  };

  /* ---------- small shared blocks ---------- */
  const crumbs = (list) => `<nav class="crumbs" aria-label="${t(["مسار الصفحة", "Breadcrumb"])}"><ol>${list.map((c, i) => `<li>${c.href ? `<a href="${c.href}">${t(c.text)}</a>` : `<span${i === list.length - 1 ? ' aria-current="page"' : ""}>${t(c.text || c)}</span>`}</li>`).join("")}</ol></nav>`;
  const heading = (o) => `<div class="head"><div class="head-t"><h1>${t(o.title)}</h1><p>${t(o.sub)}</p></div>${o.action ? act(o.action, "btn main") : ""}</div>`;
  /* One line of facts. Each fact is a list of: "text", { b: bold }, { star: 1 }. */
  const facts = (list) => `<ul class="facts">${list.map((f) => `<li>${f.map((x) => (x.star ? star : x.b ? `<b><bdi>${t(x.b)}</bdi></b>` : `<span>${t(x)}</span>`)).join("")}</li>`).join("")}</ul>`;
  const place = (p) => `<p class="place"><span class="flag"></span>${t(p)}</p>`;
  const kpis = (list, cls = "") => `<ul class="kpis ${cls}" data-n="${list.length}">${list.map((k) => `<li class="kpi${k.tall ? " tall" : ""}${k.tone ? ` tone-${k.tone}` : ""}${k.gold ? " gold" : ""}">${duo(k.mark || k.icon, 76, "mark")}<span class="kpi-i">${duo(k.icon, 27)}</span><span class="kpi-t"><span>${t(k.label)}</span><b><bdi>${t(k.value)}</bdi></b></span></li>`).join("")}</ul>`;
  /* filters: { search: text, picks: [{ key, label, options }], more: { text, checks: [{ key, text }] } } */
  const filters = (f) => `<form class="filters" role="search" aria-label="${t(["البحث والتصفية", "Search and filter"])}"><div class="filter-row"><label class="find">${icon("search", 20)}<span class="sr">${t(f.search)}</span><input type="search" data-search placeholder="${t(f.search)}"></label>${f.picks.map(pick).join("")}${f.more ? `<button type="button" class="more" aria-expanded="false" aria-controls="more-panel">${icon("sliders-vertical", 16, 2)}<span>${t(f.more.text || ["تصفية متقدمة", "Advanced filter"])}</span></button>` : ""}</div>${f.more ? `<div class="more-panel" id="more-panel" hidden>${f.more.checks.map((c) => `<label class="tick"><input type="checkbox" data-check="${c.key}"><span>${t(c.text)}</span></label>`).join("")}</div>` : ""}</form>`;
  const chips = (list) => `<div class="chips" role="group" aria-label="${t(["الفئات", "Categories"])}">${list.map((c, i) => `<button type="button" class="chip" data-chip="${c.key || ""}" aria-pressed="${i === 0}">${t(c.text)}</button>`).join("")}</div>`;
  const SORT = { key: "sort", label: ["الترتيب", "Sort by"], hide: 1, cls: "sort", options: [{ value: "", text: ["الأحدث", "Newest"] }, { value: "rate", text: ["الأعلى تقييمًا", "Highest rated"] }] };
  const toolbar = (o) => `<div class="tools">${o.chips ? chips(o.chips) : `<p class="count">${t(o.count)}</p>`}${pick(o.sort || SORT)}</div>`;
  const pager = (gap = "") => {
    const n = ["1", "…", "5", "6", "7", "…", "200"];
    const off = 'disabled aria-describedby="pager-note"';
    const nums = (lang === "ar" ? n.reverse() : n).map((x) => (x === "…" ? '<span class="dots" aria-hidden="true">....</span>' : `<button type="button" class="num" ${off}${x === "6" ? ' aria-current="page"' : ""} aria-label="${t(["صفحة", "Page"])} ${x}">${x}</button>`)).join("");
    return `<div class="pager ${gap}"><p>${t(["عرض 1 إلى 10 من 20 نتيجة", "Showing 1 to 10 of 20 results"])}</p><nav aria-label="${t(["الصفحات", "Pages"])}"><button type="button" class="step" ${off}>${icon("chevron-left", 16, 2)}<span>${t(["السابق", "Previous"])}</span></button>${nums}<button type="button" class="step" ${off}><span>${t(["التالي", "Next"])}</span>${icon("chevron-right", 16, 2)}</button></nav><div class="size"><span id="size-l">${t(["عرض", "Show"])}</span><span class="pick size-p"><select ${off} aria-labelledby="size-l"><option>10</option></select>${icon("chevron-down", 16)}</span></div></div><p class="vf-note pager-note" id="pager-note">${t(["التنقل بين الصفحات وعدد النتائج غير متاحين في هذه المعاينة.", "Changing the page or the number of results is unavailable in this preview."])}</p>`;
  };
  const empty = `<p class="empty" hidden>${t(["لا توجد نتائج مطابقة. غيّر البحث أو التصفية.", "Nothing matches. Change the search or the filters."])}</p>`;

  /* ---------- 1. directory ----------
     { title, sub, action, filters, chips | count, sort, cards: [{ name, tone, place, facts, action, tags: { cat, price, rate, ok } }] } */
  const card = (c) => `<li class="card" data-name="${esc(`${raw(c.name)} ${raw(c.place)}`)}" data-tags="${esc(JSON.stringify(c.tags || {}))}"><div class="cover">${heart(c.name)}<span class="logo"></span></div><div class="card-b"><h2>${t(c.name)}${c.tone ? verified(c.tone) : ""}</h2>${place(c.place)}${facts(c.facts)}${act({ ...c.action, label: c.action.off ? null : [`${c.action.text[0]}: ${raw(c.name)}`, `${c.action.text[1]}: ${raw(c.name)}`] }, "btn tint")}</div></li>`;
  const directory = (o) => `${heading(o)}${filters(o.filters)}${toolbar(o)}<ul class="cards" data-list>${o.cards.map(card).join("")}</ul>${empty}${pager()}`;

  /* ---------- 2. profile and catalog ----------
     { crumbs | back, hero: { name, tone, place, facts, actions }, sections: [html, ...] } */
  const hero = (h) => `<section class="hero" aria-labelledby="hero-name"><div class="hero-pic">${heart(h.name)}</div><div class="hero-t"><span class="logo"></span><${h.level || "h1"} id="hero-name">${t(h.name)}${h.tone ? verified(h.tone) : ""}</${h.level || "h1"}>${place(h.place)}${facts(h.facts)}</div><div class="hero-a">${h.actions.map((a) => act(a, a.main ? "btn main small" : "btn soft")).join("")}</div></section>`;
  const back = (o) => `<div class="backrow"><a class="backbtn" href="${o.href}" aria-label="${t(o.label)}">${icon("arrow-right", 20)}</a><h1>${t(o.title)}</h1></div>`;
  const goods = (list, o = {}) => `<ul class="goods" data-list>${list.map((g) => `<li class="good" data-name="${esc(raw(g.name))}" data-tags="${esc(JSON.stringify(g.tags || {}))}"><div class="good-pic ${g.pic || ""}">${heart(g.name, "big")}</div><div class="good-b"><h2>${t(g.name)}</h2>${g.price ? `<p class="price"><bdi>${esc(g.price)}</bdi>${riyal}</p><p class="least">${t(g.least)}</p>` : ""}${g.facts ? facts(g.facts) : ""}${g.action ? `<div class="good-a">${act({ ...g.action, label: [`${g.action.text[0]}: ${raw(g.name)}`, `${g.action.text[1]}: ${raw(g.name)}`] }, "btn tint")}<button type="button" class="btn tint cart" data-cart aria-pressed="false" aria-label="${t(["أضف إلى السلة: ", "Add to cart: "])}${t(g.name)}">${icon("shopping-cart", 18)}</button></div>` : ""}</div></li>`).join("")}</ul>${o.empty === false ? "" : empty}`;
  const profile = (o) => `${o.crumbs ? crumbs(o.crumbs) : back(o.back)}${hero(o.hero)}${o.sections.join("")}`;
  /* Rows used by the factory profile: a heading with "view all", a picture strip and plain empty cards. */
  const rowHead = (title, link) => `<div class="rowhead"><h2>${t(title)}</h2>${link ? `<a href="${link}">${t(["عرض الكل", "View all"])}${icon("chevron-right", 16)}</a>` : ""}</div>`;
  const strip = (title, link, list) => `<section class="strip">${rowHead(title, link)}<ul>${list.map((x) => `<li><span class="strip-pic"></span><span>${t(x)}</span></li>`).join("")}</ul></section>`;
  const blanks = (n, h) => `<div class="blanks" data-n="${n}" data-h="${h}" role="img" aria-label="${t(["بطاقات فارغة كما في التصميم", "Empty cards, as in the design"])}">${"<span></span>".repeat(n)}</div>`;

  /* ---------- 3. chat ----------
     { crumbs?, title, sub, action?, people: [{ name, last, unread, fav, letter, tone }], thread: [{ mine, pic, items: [{ text, time }] , typing }], flip } */
  const face = (p, cls = "") => `<span class="face ${p.letter ? `letter tone-${p.letter.toLowerCase()}` : ""} ${cls}" aria-hidden="true">${p.letter || ""}</span>`;
  const group = (m) => `<li class="msg ${m.mine ? "mine" : "theirs"}"><span class="face ${m.pic || ""}" aria-hidden="true"></span><div>${m.items.map((x) => (x.typing ? `<p class="bubble typing">${t(x.text)}</p>` : `<p class="bubble"><span class="sr">${t(m.mine ? ["أنت: ", "You: "] : ["الطرف الآخر: ", "Them: "])}</span><bdi>${t(x.text)}</bdi></p><time>${esc(x.time)}</time>`)).join("")}</div></li>`;
  const chat = (o) => {
    const p = o.people[0];
    const tab = (key, text, n, i) => `<button type="button" class="tab" data-tab="${key}" aria-pressed="${i === 0}"><span>${t(text)}</span><span class="tab-n">(${n})</span></button>`;
    return `${o.crumbs ? crumbs(o.crumbs) : ""}${heading({ title: o.title, sub: o.sub })}<div class="chat"><section class="people" aria-label="${t(["المحادثات", "Conversations"])}"><label class="find">${icon("search", 20)}<span class="sr">${t(["بحث في المحادثات", "Search conversations"])}</span><input type="search" data-search placeholder="${t(["بحث...", "Search..."])}"></label><div class="tabs" role="group" aria-label="${t(["عرض المحادثات", "Show conversations"])}">${tab("all", ["الكل", "All"], 12, 0)}${tab("unread", ["غير مقروء", "Unread"], 125, 1)}${tab("fav", ["المفضلة", "Favourites"], 12, 2)}</div><ul class="plist">${o.people.map((x, i) => `<li data-name="${esc(raw(x.name))}" data-unread="${x.unread || ""}" data-fav="${x.fav ? 1 : ""}"><button type="button" class="person" data-person="${i}" aria-current="${i === 0}">${face(x)}<span class="person-t"><b>${t(x.name)}</b><span>${t(x.last)}</span></span>${x.unread ? `<span class="unread"><span class="sr">${t(["غير مقروءة: ", "Unread: "])}</span>${x.unread}</span>` : ""}</button></li>`).join("")}</ul>${empty}</section>
<section class="talk" aria-labelledby="talk-name"><header>${face(p, "online")}<div class="talk-t"><h2 id="talk-name" tabindex="-1">${t(p.name)}</h2><p>${t(["متصل الآن", "Online now"])}</p></div><div class="talk-a">${o.action ? act(o.action, "btn main small") : ""}<button type="button" class="sq" disabled aria-describedby="talk-note" aria-label="${t(["بحث في المحادثة", "Search in this chat"])}">${icon("search", 24)}</button><button type="button" class="sq" disabled aria-describedby="talk-note" aria-label="${t(["المزيد", "More"])}">${icon("ellipsis", 20)}</button></div><p class="vf-note" id="talk-note">${t(o.talkNote || ["البحث في المحادثة وقائمة المزيد غير متاحين هنا.", "Chat search and the more menu are unavailable here."])}</p></header>
<ol class="thread" aria-label="${t(["الرسائل", "Messages"])}">${o.thread.map(group).join("")}</ol><p class="vf-note" id="attach-note">${t(["إرفاق الملفات والصور والروابط غير متاح في هذه المعاينة، والرسائل تبقى على هذه الصفحة فقط.", "Attaching files, pictures and links is unavailable in this preview. Messages stay on this page only."])}</p>
<form class="compose"><span class="compose-a">${[["file-text", ["إرفاق ملف", "Attach a file"]], ["camera", ["إرفاق صورة", "Attach a picture"]], ["link", ["إرفاق رابط", "Attach a link"]], ["plus", ["مرفقات أخرى", "Other attachments"]]].map(([n, l]) => `<button type="button" class="at at-${n}" disabled aria-describedby="attach-note" aria-label="${t(l)}">${icon(n, n === "plus" ? 16 : 24)}</button>`).join("")}</span><input id="compose" autocomplete="off" aria-label="${t(["اكتب رسالتك", "Write your message"])}" placeholder="${t(["اكتب رسالتك...", "Write your message..."])}"><button type="submit" class="send" aria-label="${t(["إرسال", "Send"])}">${icon("send", 24)}</button></form></section></div>`;
  };
  const chatReady = (o) => {
    const list = $(".thread");
    let tab = "all";
    const apply = () => {
      const q = $(".people [data-search]").value.trim().toLowerCase();
      let n = 0;
      for (const li of $$(".plist li")) {
        const ok = li.dataset.name.toLowerCase().includes(q) && (tab === "all" || li.dataset[tab]);
        li.hidden = !ok;
        n += ok ? 1 : 0;
      }
      $(".people .empty").hidden = n > 0;
    };
    $(".people [data-search]").addEventListener("input", apply);
    for (const b of $$(".tab")) b.addEventListener("click", () => { tab = b.dataset.tab; $$(".tab").forEach((x) => x.setAttribute("aria-pressed", x === b)); apply(); });
    let now = 0;
    const threads = [], drafts = []; // one per person, kept until reload
    for (const b of $$(".person")) b.addEventListener("click", () => {
      const i = +b.dataset.person, p = o.people[i];
      $$(".person").forEach((x) => x.setAttribute("aria-current", x === b));
      $(".unread", b)?.remove();
      b.parentElement.dataset.unread = "";
      $("#talk-name").textContent = raw(p.name);
      $(".talk header .face").outerHTML = face(p, "online");
      if (i !== now) {
        const f = $("#compose");
        threads[now] = [...list.childNodes];
        drafts[now] = f.value;
        if (threads[i]) list.replaceChildren(...threads[i]);
        else list.innerHTML = group({ items: [{ text: p.last, time: "10:30" }] });
        f.value = drafts[i] || "";
        now = i;
      }
      if (innerWidth < 1100) $("#talk-name").focus();
    });
    $(".compose").addEventListener("submit", (e) => {
      e.preventDefault();
      const f = $("#compose"), v = f.value.trim();
      if (!v) return f.focus();
      const d = new Date();
      list.insertAdjacentHTML("beforeend", group({ mine: 1, pic: "brand", items: [{ text: v, time: `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` }] }));
      f.value = "";
      list.lastElementChild.scrollIntoView({ block: "nearest" });
      say(["أضيفت رسالتك إلى هذه الصفحة.", "Your message was added on this page."]);
    });
  };

  /* ---------- behaviour shared by the lists ---------- */
  const wire = () => {
    for (const b of $$("[data-heart]")) b.addEventListener("click", () => {
      const on = b.getAttribute("aria-pressed") !== "true";
      b.setAttribute("aria-pressed", on);
      say(on ? ["أضيف إلى المفضلة", "Added to favourites"] : ["أزيل من المفضلة", "Removed from favourites"]);
    });
    for (const b of $$("[data-cart]")) b.addEventListener("click", () => {
      b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true");
      const n = $$('[data-cart][aria-pressed="true"]').length;
      if ($("#vf-cart")) $("#vf-cart .vf-badge").textContent = n;
      $("#vf-cart")?.setAttribute("aria-label", `${raw(["السلة، ", "Cart, "])}${n}`);
      say([`في السلة ${n}`, `${n} in the cart`]);
    });
    const more = $(".more");
    if (more) more.addEventListener("click", () => {
      const open = more.getAttribute("aria-expanded") !== "true";
      more.setAttribute("aria-expanded", open);
      $("#more-panel").hidden = !open;
    });
    const list = $("[data-list]"), form = $(".filters");
    if (!list || !form) return;
    const items = [...list.children];
    let chip = "";
    const apply = () => {
      const q = $("[data-search]", form).value.trim().toLowerCase();
      const want = $$("select[data-filter]", form).map((s) => [s.dataset.filter, s.value]).filter((x) => x[1] && x[1] !== "0");
      const checks = $$("[data-check]:checked", form).map((c) => c.dataset.check);
      let n = 0;
      for (const li of items) {
        const tags = JSON.parse(li.dataset.tags);
        const ok = li.dataset.name.toLowerCase().includes(q) && want.every(([k, v]) => String(tags[k]) === v) && checks.every((k) => tags[k]) && (!chip || tags.cat === chip);
        li.hidden = !ok;
        n += ok ? 1 : 0;
      }
      const sort = $('.tools [data-filter="sort"]')?.value;
      const order = sort ? [...items].sort((a, b) => JSON.parse(b.dataset.tags)[sort] - JSON.parse(a.dataset.tags)[sort]) : items;
      list.append(...order);
      $("main .empty").hidden = n > 0;
      say([`عدد النتائج: ${n}`, `${n} results`]);
    };
    form.addEventListener("submit", (e) => e.preventDefault());
    form.addEventListener("input", apply);
    $('.tools [data-filter="sort"]')?.addEventListener("change", apply);
    for (const b of $$(".chip")) b.addEventListener("click", () => { chip = b.dataset.chip; $$(".chip").forEach((x) => x.setAttribute("aria-pressed", x === b)); apply(); });
  };

  window.Kit = { lang, query, t, raw, esc, $, $$, url, icon, duo, star, riyal, verified, act, pick, heart, show, wire, say, crumbs, heading, facts, place, kpis, filters, chips, toolbar, pager, empty, directory, hero, back, goods, profile, rowHead, strip, blanks, chat, chatReady, VENDOR_MENU, SORT };
})();
