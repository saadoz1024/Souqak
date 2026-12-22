/* F002 manufacturing requests of a factory, F003 the request drawer over the orders page. */
(() => {
  "use strict";
  const K = window.Kit, L = window.Lists, { t, raw, esc, $, $$ } = K;
  const f003 = K.query.get("frame") === "f003";
  const STATUS = { new: ["جديد", "New"], busy: ["قيد التنفيذ", "In progress"], done: ["مكتمل", "Completed"], stop: ["ملغى", "Cancelled"] };
  /* The original draws a cancelled request in the same green as a completed one. */
  const TONE = { new: "new", busy: "busy", done: "on", stop: "on" };
  const who = (n) => (f003 ? [`عميل تجريبي ${n}`, `Sample customer ${n}`] : [`تاجر تجريبي ${n}`, `Sample trader ${n}`]);
  const MONTH = { 10: ["أكتوبر", "October"], 11: ["نوفمبر", "November"], 12: ["ديسمبر", "December"] };
  const make = (no, n, ar, en, colour, status, qty, day, month, price) => ({ no, who: who(n), city: [ar, en], colour, status, qty, day, month, price });
  const ROWS = [
    make("847392", 1, "نجران", "Najran", ["كحلي", "Navy"], "new", "24,500", "15", 11, 220),
    make("958673", 2, "حائل", "Hail", ["رمادي", "Grey"], "busy", "350", "18", 11, 300),
    make("957382", 3, "تبوك", "Tabuk", ["أحمر", "Red"], "done", "200", "27", 10, 190),
    make("295873", 4, "المدينة المنورة", "Madinah", ["أبيض", "White"], "done", "180", "03", 12, 170),
    make("104958", 2, "مكة المكرمة", "Makkah", ["أخضر", "Green"], "busy", "320", "18", 11, 300),
    make("385769", 5, "القصيم", "Qassim", ["أسود", "Black"], "stop", "270", "22", 12, 250),
    make("284759", 4, "المنطقة الشرقية", "Eastern Province", ["أزرق", "Blue"], "done", "270", "03", 12, 170),
  ];
  const date = (r) => `${r.day} ${raw(MONTH[r.month])} 2024`;
  const about = (ar, en, r) => [`${ar} #${r.no}`, `${en} #${r.no}`];
  const acts = (r) => `<span class="acts">${L.square("eye", about("عرض تفاصيل الطلب", "View request", r), { data: "view" })}${L.square("ellipsis-vertical", about("المزيد للطلب", "More for request", r), { off: "row-note", cls: "dots" })}</span>`;
  const NOTE = `<p class="vf-note" id="row-note">${t(["قائمة المزيد في كل صف غير متاحة في هذه المعاينة.", "The more menu of each row is unavailable in this preview."])}</p>`;
  const no = { text: ["رقم الطلب", "Request no."], cls: "c-no" };
  const state = { text: ["الحالة", "Status"], cls: "c-state" }, day = { text: ["تاريخ الطلب", "Date"], cls: "c-date" }, act = { text: ["الإجراءات", "Actions"], cls: "c-act end", bare: 1 };
  const phone = "(+00) 000 - 0000 - 0000";
  const SIZES = ["المقاسات: S/M/L/XL", "Sizes: S/M/L/XL"];

  const f002Table = () => ({
    label: ["طلبات التصنيع", "Manufacturing requests"], cls: "requests",
    cols: [no, { text: ["التاجر", "Trader"], cls: "c-who" }, { text: ["المنتج", "Product"], cls: "c-item" }, { text: ["المواصفات", "Specifications"], cls: "c-spec" }, state, { text: ["الكمية", "Quantity"], cls: "c-qty" }, { text: ["الحد الأدنى للطلب", "Minimum order"], cls: "c-min" }, day, act],
    rows: ROWS.map((r) => ({
      key: r.no, name: `${raw(r.who)} ${r.no} ${raw(r.city)}`, tags: { status: r.status, item: 1, month: r.month },
      cells: [
        `<b><bdi>#${r.no}</bdi></b>`,
        `<span class="who"><span class="pic round"></span><span><span>${t(r.who)}</span><small>${t(r.city)}</small></span></span>`,
        `<span class="who"><span class="pic small"></span><span><span>${t(SIZES)}…</span><small><bdi>SKU: sw-987654</bdi></small></span></span>`,
        `<span class="spec"><span>${t(SIZES)}</span><span>${t(["اللون: ", "Colour: "])}${t(r.colour)}…</span></span>`,
        L.pill(TONE[r.status], STATUS[r.status]), `<bdi>${r.qty}</bdi>`, `<span>${t(["10 قطع", "10 pieces"])}</span>`, `<span>${esc(date(r))}</span>`, acts(r),
      ],
    })),
  });
  const f003Table = () => ({
    label: ["الطلبات", "Orders"], cls: "orders",
    cols: [no, { text: ["العميل", "Customer"], cls: "c-who" }, { text: ["السعر", "Price"], cls: "c-price big strong" }, state, { ...day, cls: "c-date big" }, act],
    rows: ROWS.map((r) => ({
      key: r.no, name: `${raw(r.who)} ${r.no}`, tags: { status: r.status, month: r.month },
      cells: [
        `<b><bdi>#${r.no}</bdi></b>`,
        `<span class="who"><span class="pic round"></span><span><span>${t(r.who)}</span><small><bdi dir="ltr">${phone}</bdi></small></span></span>`,
        `<span><bdi>${r.price}</bdi> ${t(["ر.س", "SAR"])}</span>`, L.pill(TONE[r.status], STATUS[r.status]), `<span>${esc(date(r))}</span>`, acts(r),
      ],
    })),
  });

  const months = { key: "month", w: 164, hide: 1, cls: "plain", icon: "calendar", label: ["الفترة", "Period"], options: [["كل الفترات", "All periods"], ...[10, 11, 12].map((m) => ({ value: m, text: [`${MONTH[m][0]} 2024`, `${MONTH[m][1]} 2024`] }))] };
  const states = Object.keys(STATUS).map((k) => ({ value: k, text: STATUS[k] }));
  const kpi = (label, value, icon, tone, gold, mark) => ({ label, value, icon, tone, gold, mark });

  const listF002 = () => `<div class="head"><div class="head-t"><h1>${t(["طلبات التصنيع", "Manufacturing requests"])}</h1><p>${t(["راجع طلبات التجار وابدأ مشاريع التصنيع الجديدة", "Review traders' requests and start new manufacturing projects"])}</p></div><div class="head-a"><p class="vf-note" id="new-note">${t(["إنشاء طلب جديد غير متاح في هذه المعاينة.", "Creating a request is unavailable in this preview."])}</p>${K.act({ text: ["طلب تصنيع جديد", "New manufacturing request"], icon: "square-plus", off: "new-note" }, "btn main")}</div></div>
${K.kpis([
  kpi(["متوسط مدة التنفيذ", "Average production time"], ["24 يوم", "24 days"], "bag", "gold", 1, "hidden"), kpi(["جاهزة للتسعير", "Ready to price"], ["8 طلبات", "8 requests"], "bag", "", 0, "bag"),
  kpi(["قيد المراجعة", "In review"], ["8 طلبات", "8 requests"], "eye", "blue", 1, "box"), kpi(["طلبات جديدة", "New requests"], ["124 طلب", "124 requests"], "done", "mint", 1, "done"),
], "low")}
${L.filters([{ search: ["ابحث باسم التاجر أو رقم الطلب ...", "Search by trader or request number ..."] }, { key: "status", w: 164, label: ["الحالة:", "Status:"], options: [["الكل", "All"], ...states] },
  { key: "item", w: 164, hide: 1, cls: "plain", icon: "sliders-vertical", label: ["المنتج", "Product"], options: [["كل المنتجات", "All products"], { value: 1, text: ["SKU: sw-987654", "SKU: sw-987654"] }] }, months])}
<section class="panel" aria-label="${t(["قائمة الطلبات", "Request list"])}">${L.table(f002Table())}</section>${NOTE}${K.pager("close")}`;

  const TABS = [["new", ["جديدة", "New"], 12], ["busy", ["قيد التنفيذ", "In progress"], 16], ["done", ["مكتمل", "Completed"], 40], ["stop", ["ملغى", "Cancelled"], 23]];
  const listF003 = () => `${K.heading({ title: ["الطلبات", "Orders"], sub: ["إدارة ومتابعة جميع طلباتك من مكان واحد", "Manage and follow all your orders in one place"] })}
${K.kpis([kpi(["الطلبات الجديدة", "New orders"], "320", "bag", "", 0, "bag"), kpi(["الطلبات المكتملة", "Completed orders"], "240", "bag", "mint", 1, "bag"), kpi(["قيد التنفيذ", "In progress"], "320", "clock", "", 1, "clock")], "low")}
${L.filters([{ key: "status", w: 164, hide: 1, cls: "plain", icon: "sliders-vertical", label: ["الطلبات", "Orders"], options: [["كل الطلبات", "All orders"], ...states] }, { search: ["ابحث برقم الطلب أو اسم العميل...", "Search by order number or customer..."] }, months])}
<section class="panel" aria-label="${t(["قائمة الطلبات", "Order list"])}"><div class="o-tabs" role="group" aria-label="${t(["عرض الطلبات", "Show orders"])}">${TABS.map(([k, text, n], i) => `<button type="button" class="o-tab" data-tab="${k}" aria-pressed="${i === 0}"><span>${t(text)}</span><span class="o-n">${n}</span></button>`).join("")}</div>${L.table(f003Table())}</section>${NOTE}${K.pager("close")}`;

  /* ---------- request drawer ---------- */
  const line = (label, value, cls = "") => `<div class="${cls}"><dt>${t(label)}</dt><dd>${value}</dd></div>`;
  const file = (i) => `<li><span class="pdf" aria-hidden="true">${K.icon("file", 38, 1)}<b>PDF</b></span><span class="file-t"><b>${t([`اسم الملف ${i}.pdf`, `File name ${i}.pdf`])}</b><span>${t(["32 ميجابايت", "32 MB"])}</span></span><button type="button" class="down" disabled aria-describedby="file-note" aria-label="${t([`تنزيل الملف ${i}`, `Download file ${i}`])}">${K.icon("cloud-download", 20)}</button></li>`;
  const details = (r, from) => {
    /* The drawer of the original belongs to no row of its list: number, date and texts stay as drawn there. */
    const own = !r, colour = own ? ["كحلي", "Navy"] : r.colour, status = own ? "new" : r.status;
    L.drawer({
      title: ["تفاصيل طلب التصنيع", "Manufacturing request"], sub: own ? "#R-2451" : `#${r.no}`, cls: "request",
      badge: `<span class="badge badge-${status}">${t(STATUS[status])}</span>`,
      body: `<div class="maker"><span class="maker-l" role="img" aria-label="${t(["مكان شعار الشركة", "Company logo placeholder"])}"></span><h3>${t(["المتجر الرسمي لأرامكس", "Aramex official store"])}${K.verified("dark")}</h3><p>${t(["شركة استثمارية سعودية", "Saudi investment company"])}</p><p class="maker-f"><span><span class="flag"></span>${t(["السعودية", "Saudi Arabia"])}</span><span>${K.star}<bdi>4.8</bdi> ${t(["التقييم", "Rating"])}</span></p></div>
<h3 class="r-h">${t(["تفاصيل الطلب", "Request details"])}</h3><dl class="lines">${line(["المقاسات", "Sizes"], "<bdi>S/M/L/XL</bdi>")}${line(["اللون", "Colour"], t(colour))}${line(["نوع القماش", "Fabric"], t(["قطن ثقيل - 320 GSM", "Heavy cotton - 320 GSM"]), "violet")}${line(["الطباعة", "Printing"], t(["سلك سكرين (أمام + ظهر)", "Silk screen (front + back)"]))}${line(["تاريخ الطلب", "Request date"], esc(own ? raw(["18 نوفمبر 2024", "18 November 2024"]) : date(r)))}</dl>
<dl class="facts-2">${L.fact(["الحد الأدنى (MOQ)", "Minimum (MOQ)"], t(["200 قطعة", "200 pieces"]))}${L.fact(["إجمالي الكمية", "Total quantity"], own || f003 ? t(["500 قطعة", "500 pieces"]) : `<bdi>${r.qty}</bdi> ${t(["قطعة", "pieces"])}`, "violet")}${L.fact(["ملاحظات التاجر", "Trader's notes"], t(["نحتاج خامة شتوية ثقيلة مع طباعة واضحة على الأمام والظهر. التغليف يكون مميز يحمل شعار العلامة التجارية (Sample Style).", "We need a heavy winter fabric with a clear print on the front and back. Special packaging with the brand's logo (Sample Style)."]), "all violet note")}</dl>
<div class="files-h"><h3>${t(["الملفات المرفقة (3)", "Attached files (3)"])}</h3><p class="vf-note" id="file-note">${t(["التنزيل غير متاح في المعاينة.", "Download is unavailable here."])}</p></div><ul class="files">${[1, 2, 3].map(file).join("")}</ul>`,
      foot: `<p class="vf-note" id="foot-note">${t(["إنشاء عرض السعر ومراسلة التاجر غير متاحين في هذه المعاينة.", "Creating a quote and messaging the trader are unavailable in this preview."])}</p>${K.act({ text: ["إنشاء عرض سعر", "Create quote"], icon: "file-text", off: "foot-note" }, "btn main all")}${K.act({ text: ["مراسلة التاجر", "Message trader"], icon: "message-circle-more", off: "foot-note" }, "btn edge")}${status === "stop" ? "" : `<button type="button" class="btn red" id="refuse">${K.icon("x", 20)}<span>${t(["رفض الطلب", "Reject request"])}</span></button>`}`,
    }, from, (box, close) => $("#refuse", box)?.addEventListener("click", () => { close(true); refuse(r); }));
  };
  function refuse(r) {
    const id = r ? r.no : "R-2451", was = r && r.status;
    const set = (s) => {
      if (!r) return;
      r.status = s;
      const tr = $(`tr[data-key="${r.no}"]`);
      tr.dataset.tags = JSON.stringify({ ...JSON.parse(tr.dataset.tags), status: s });
      $(".c-state", tr).innerHTML = L.pill(TONE[s], STATUS[s]);
      L.apply();
    };
    set("stop");
    L.toast([`رُفض الطلب #${id} في هذه المعاينة.`, `Request #${id} rejected in this preview.`], () => { set(was); return $(r ? `tr[data-key="${r.no}"] [data-view]` : "[data-view]"); });
  }

  const title = f003 ? { ar: "تفاصيل طلب التصنيع", en: "Manufacturing request" } : { ar: "طلبات التصنيع", en: "Manufacturing requests" };
  Frame.page({ menu: f003 ? "vendor" : "factory", current: f003 ? "orders" : "manufacturing", homeTint: !f003, height: f003 ? 1060 : 998, title, body: f003 ? listF003() : listF002() });
  document.body.classList.add(f003 ? "p-f003" : "p-f002");
  K.wire();
  /* The first tab starts with the seven rows of the original, which mixes all states. */
  let tab = "";
  L.wire((tags) => !tab || tags.status === tab);
  for (const b of $$(".o-tab")) b.addEventListener("click", () => {
    tab = b.dataset.tab;
    $$(".o-tab").forEach((x) => x.setAttribute("aria-pressed", x === b));
    const n = L.apply();
    K.say([`عدد النتائج: ${n}`, `${n} results`]);
  });
  L.rows().addEventListener("click", (e) => { const b = e.target.closest("[data-view]"); if (b) details(ROWS.find((r) => r.no === b.closest("tr").dataset.key), b); });
  $("main h1").tabIndex = -1;
  if (f003) details(null);
})();
