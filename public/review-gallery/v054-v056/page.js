/* V056 product list, V054 the same list with the product drawer. */
(() => {
  "use strict";
  const K = window.Kit, L = window.Lists, { t, raw, esc, $, $$ } = K;
  const frame = K.query.get("frame") === "v054" ? "v054" : "v056";
  const sar = (n) => `<bdi>${n}</bdi> ${t(["ر.س", "SAR"])}`;
  const STATUS = { on: ["منشور", "Published"], off: ["غير منشور", "Not published"], out: ["نفد المخزون", "Out of stock"] };
  const CATS = [["أجهزة الكمبيوتر", "Computers"], ["الإلكترونيات", "Electronics"], ["أجهزة منزلية", "Home appliances"], ["ملابس رجالية", "Men's clothing"], ["ملابس حريمي", "Women's clothing"], ["ألعاب الفيديو", "Video games"], ["مستلزمات الحيوانات الأليفة", "Pet supplies"]];
  const make = (key, sku, name, price, cat, stock, status, shown) => ({ key, sku, name, price, cat, stock, status, shown });
  const PRODUCTS = [
    make("847392", "sw-987654", ["لوحة مفاتيح ميكانيكية للألعاب HyperX", "HyperX mechanical gaming keyboard"], 220, 0, "15", "off", 1),
    make("847393", "sw-246802", ["وحدة معالجة الرسومات NVIDIA GeForce RTX 3080", "NVIDIA GeForce RTX 3080 graphics card"], 300, 1, "18", "out", 1),
    make("847394", "sw-135791", ["شاشة منحنية للألعاب Samsung Odyssey G9", "Samsung Odyssey G9 curved gaming monitor"], 190, 2, "27", "on", 0),
    make("847395", "sw-112233", ["ذاكرة الوصول العشوائي Corsair Vengeance DDR4 32GB", "Corsair Vengeance DDR4 32GB memory"], 170, 3, "03", "on", 1),
    make("847396", "sw-654321", ["سماعة رأس للألعاب SteelSeries Arctis 7", "SteelSeries Arctis 7 gaming headset"], 300, 4, "18", "out", 0),
    make("847397", "sw-445566", ["محرك أقراص الحالة الصلبة Samsung 970 EVO Plus 1TB", "Samsung 970 EVO Plus 1TB solid state drive"], 250, 5, "22", "off", 0),
    make("847398", "sw-778899", ["معالج Intel Core i9-10900K", "Intel Core i9-10900K processor"], 170, 6, "03", "on", 1),
  ];
  /* The drawer of the original shows other values than the first row of its list. Both are kept as drawn. */
  const DRAWN = { 847392: { stock: "220", status: "on" } };
  const CUT = { 847392: "لوحة مفاتيح ميكانيكية للألعاب Hyp", 847393: "وحدة معالجة الرسومات NVIDIA G", 847394: "شاشة منحنية للألعاب Samsung O", 847395: "ذاكرة الوصول العشوائي Corsair V", 847396: "سماعة رأس للألعاب SteelSeries A", 847397: "محرك أقراص الحالة الصلبة Samsu" };
  const of = (el) => PRODUCTS.find((p) => p.key === el.closest("tr").dataset.key);

  const cols = [
    { text: ["المنتج", "Product"], cls: "c-name", bare: 1 }, { text: ["السعر", "Price"], cls: "big strong c-price" }, { text: ["الفئة", "Category"], cls: "big c-cat" },
    { text: ["المخزون", "Stock"], cls: "big c-stock" }, { text: ["الحالة", "Status"], cls: "c-status" }, { text: ["الإجراءات", "Actions"], cls: "c-act end", bare: 1 },
  ];
  const named = (ar, en, p) => [`${ar}: ${p.name[0]}`, `${en}: ${p.name[1]}`];
  const row = (p) => ({
    key: p.key, name: `${raw(p.name)} ${p.sku}`, tags: { cat: p.cat + 1, status: p.status, stock: p.status !== "out" },
    cells: [
      `<span class="who"><label class="hit"><input type="checkbox" data-one aria-label="${t(named("اختيار", "Select", p))}"></label><span class="pic"></span><span>${K.lang === "ar" && CUT[p.key] ? `<span class="cut short" title="${esc(p.name[0])}" aria-hidden="true">${CUT[p.key]}…</span><span class="cut full">${t(p.name)}</span>` : `<span class="cut" title="${t(p.name)}">${t(p.name)}</span>`}<small><bdi>SKU: ${p.sku}</bdi></small></span></span>`,
      `<span>${sar(p.price)}</span>`, `<span class="cut" title="${t(CATS[p.cat])}">${t(CATS[p.cat])}</span>`, `<bdi>${p.stock}</bdi>`, L.pill(p.status, STATUS[p.status]),
      `<span class="acts"><label class="hit"><input type="checkbox" role="switch" data-shown aria-label="${t(named("إظهار في المتجر", "Show in the store", p))}"${p.shown ? " checked" : ""}></label><span class="gap"></span>${L.square("square-pen", named("تعديل", "Edit", p), { off: "row-note" })}${L.square("eye", named("عرض التفاصيل", "View details", p), { data: "view" })}${L.square("ellipsis-vertical", named("المزيد", "More", p), { off: "row-note", cls: "dots" })}</span>`,
    ],
  });
  const figure = (label, value, icon, tone, tall) => ({ label, value, icon, tone, tall });
  const bulk = (key, icon, text) => `<button type="button" class="bulk" data-bulk="${key}">${K.icon(icon, 16, 1.4)}<span>${t(text)}</span></button>`;
  const body = () => `${K.heading({ title: ["المنتجات", "Products"], sub: ["إدارة منتجات متجرك بسهولة", "Manage your store's products easily"], action: { text: ["إضافة منتج", "Add product"], icon: "square-plus", href: `../v057/index.html?lang=${K.lang}` } })}
${K.kpis([
  figure(["نفد من المخزون", "Out of stock"], "16", "box", "rose"), figure(["غير منشور", "Not published"], "32", "hidden", "yellow"),
  figure(["منشور", "Published"], "40", "done", "green"), figure(["إجمالي المنتجات", "All products"], "124", "bag", "", frame === "v056"),
], frame === "v054" ? "low" : "")}
${K.filters({ search: ["ابحث باسم المنتج", "Search by product name"], picks: [
  { key: "cat", w: 164, label: ["الفئة:", "Category:"], options: [["الكل", "All"], ...CATS.map((c, i) => ({ value: i + 1, text: c }))] },
  { key: "status", w: 164, label: ["الحالة:", "Status:"], options: [["الكل", "All"], ...Object.keys(STATUS).map((k) => ({ value: k, text: STATUS[k] }))] },
], more: { checks: [{ key: "stock", text: ["المتوفر في المخزون فقط", "In stock only"] }] } })}
<section class="panel" aria-label="${t(["قائمة المنتجات", "Product list"])}"><div class="bar"><label class="tick"><input type="checkbox" id="all"><span>${t(["اختر الكل", "Select all"])}</span></label><p class="vf-note" id="row-note">${t(["التعديل وقائمة المزيد غير متاحين في هذه المعاينة.", "Editing and the more menu are unavailable in this preview."])}</p><p class="picked" id="picked"></p><div class="bulks">${bulk("del", "trash", ["حذف", "Delete"])}${bulk("on", "circle-power", ["نشر", "Publish"])}${bulk("off", "eye-off", ["إخفاء", "Hide"])}</div></div>
${L.table({ label: ["المنتجات", "Products"], cols, rows: PRODUCTS.map(row) })}</section>${K.pager("close")}`;

  /* ---------- drawer ---------- */
  const PERIODS = [["32", "120", "2,300"], ["9", "34", "640"], ["88", "361", "6,150"]];
  const details = (p, from) => {
    const d = { ...p, ...(p.touched ? {} : DRAWN[p.key]) };
    const stat = (icon, tone, label, i) => `<li class="tone-${tone}"><span class="stat-i">${K.duo(icon, 18)}</span><span>${t(label)}</span><b data-stat="${i}"></b></li>`;
    L.drawer({
      title: ["تفاصيل المنتج", "Product details"], sub: `#${p.key}`, cls: "product",
      body: `<div class="p-top"><div><h3>${t(p.name)}</h3><p class="sku"><bdi>SKU: ${p.sku}</bdi></p><span class="badge badge-${d.status}">${t(STATUS[d.status])}</span></div><div class="p-act">${L.square("trash", ["حذف المنتج", "Delete product"], { data: "del", cls: "del", size: 20 })}${L.square("square-pen", ["تعديل المنتج", "Edit product"], { off: "top-note", cls: "pen", size: 20 })}</div><p class="vf-note" id="top-note">${t(["التعديل غير متاح هنا.", "Editing is unavailable here."])}</p></div>
<div class="p-pic" role="img" aria-label="${t(["مكان صورة المنتج", "Product picture placeholder"])}"><span></span></div><div class="p-more" role="img" aria-label="${t(["أربع صور صغيرة فارغة كما في التصميم، الأخيرة محددة", "Four empty small pictures, as in the design; the last one is selected"])}"><span></span><span></span><span></span><span></span></div>
<h3 class="in">${t(["معلومات المنتج", "Product information"])}</h3><dl class="facts-2">${L.fact(["السعر", "Price"], sar(d.price), "violet")}${L.fact(["المخزون", "Stock"], `<bdi>${d.stock}</bdi>`)}${L.fact(["الفئة", "Category"], t(CATS[d.cat]), "all")}</dl>
<h3 class="in">${t(["الوصف", "Description"])}</h3><p class="about">${t(["ساعة ذكية رياضية بتصميم أنيق وخفيف الوزن، مقاومة للماء، تدعم تتبع النشاط البدني، معدل ضربات القلب، ومكالمات البلوتوث.", "A light, elegant sports smartwatch. Water resistant, with activity tracking, heart rate and Bluetooth calls."])}<span id="rest" hidden> ${t(["نص تجريبي: يظهر هنا باقي وصف المنتج.", "Sample text: the rest of the product description appears here."])}</span></p><div class="p-line"><button type="button" id="read" aria-expanded="false" aria-controls="rest">${t(["عرض المزيد", "Show more"])}</button></div>
<div class="p-stats"><h3>${t(["إحصائيات المنتج", "Product statistics"])}</h3>${K.pick({ key: "days", hide: 1, label: ["الفترة", "Period"], options: [["آخر 30 يوم", "Last 30 days"], ["آخر 7 أيام", "Last 7 days"], ["آخر 90 يوم", "Last 90 days"]] })}</div>
<ul class="stats">${stat("bag", "violet", ["الطلبات", "Orders"], 0)}${stat("eye", "sky", ["المشاهدات", "Views"], 1)}${stat("money", "sand", ["إجمالي المبيعات", "Total sales"], 2)}</ul>`,
      foot: `<p class="vf-note" id="foot-note">${t(["تعديل المنتج غير متاح في هذه المعاينة.", "Editing the product is unavailable in this preview."])}</p>${K.act({ text: ["تعديل المنتج", "Edit product"], icon: "square-pen", off: "foot-note" }, "btn main")}<button type="button" class="btn red" data-del>${K.icon("trash", 20)}<span>${t(["حذف المنتج", "Delete product"])}</span></button>`,
    }, from, (box, close) => {
      const days = $("[data-filter=days]", box);
      const stats = () => $$("[data-stat]", box).forEach((b, i) => { b.innerHTML = `<bdi>${i === 2 ? "$ " : ""}${PERIODS[days.value][i]}</bdi>`; });
      days.addEventListener("change", stats);
      stats();
      $("#read").addEventListener("click", (e) => {
        const open = $("#rest").hidden;
        $("#rest").hidden = !open;
        e.target.setAttribute("aria-expanded", open);
        e.target.textContent = raw(open ? ["عرض أقل", "Show less"] : ["عرض المزيد", "Show more"]);
      });
      for (const b of $$("[data-del]", box)) b.addEventListener("click", () => { close(true); remove([p]); });
    });
  };

  /* ---------- list behaviour ---------- */
  const tr = (p) => $(`tr[data-key="${p.key}"]`, L.rows());
  const count = () => {
    const all = $$("tr:not([hidden]) [data-one]", L.rows()), on = all.filter((x) => x.checked).length;
    $("#picked").textContent = raw([`${on} محدد`, `${on} selected`]);
    $("#all").checked = on > 0 && on === all.length;
    $("#all").indeterminate = on > 0 && on < all.length;
  };
  /* Rows the filter hides are never part of a bulk action. */
  const settle = () => { for (const x of $$("tr[hidden] [data-one]", L.rows())) x.checked = false; count(); };
  const publish = (p, on) => {
    p.shown = on;
    p.touched = 1;
    if (p.status !== "out") p.status = on ? "on" : "off";
    const r = tr(p), tags = JSON.parse(r.dataset.tags);
    r.dataset.tags = JSON.stringify({ ...tags, status: p.status });
    $("[data-shown]", r).checked = on;
    $(".c-status", r).innerHTML = L.pill(p.status, STATUS[p.status]);
  };
  function remove(list) {
    const before = [...L.rows().children], gone = list.map(tr);
    gone.forEach((r) => r.remove());
    L.apply();
    count();
    L.toast(list.length === 1 ? [`حُذف من هذه المعاينة: ${list[0].name[0]}`, `Deleted in this preview: ${list[0].name[1]}`] : [`حُذف من هذه المعاينة: ${list.length} منتجات`, `Deleted in this preview: ${list.length} products`], () => {
      L.rows().append(...before);
      L.apply();
      settle();
      return $("[data-view]", gone[0]);
    });
  }
  const ready = () => {
    L.wire();
    $(".filters").addEventListener("input", settle);
    L.rows().addEventListener("change", (e) => {
      if (e.target.matches("[data-one]")) return count();
      const p = of(e.target);
      publish(p, e.target.checked);
      K.say(e.target.checked ? named("يظهر في المتجر", "Shown in the store", p) : named("مخفي عن المتجر", "Hidden from the store", p));
    });
    L.rows().addEventListener("click", (e) => { const b = e.target.closest("[data-view]"); if (b) details(of(b), b); });
    $("#all").addEventListener("change", (e) => { for (const x of $$("tr:not([hidden]) [data-one]", L.rows())) x.checked = e.target.checked; count(); });
    for (const b of $$("[data-bulk]")) b.addEventListener("click", () => {
      const list = $$("[data-one]:checked", L.rows()).map(of);
      if (!list.length) return L.toast(["اختر منتجًا واحدًا على الأقل أولًا.", "Select at least one product first."]);
      if (b.dataset.bulk === "del") return remove(list);
      const on = b.dataset.bulk === "on";
      list.forEach((p) => publish(p, on));
      L.toast(on ? [`نُشر في هذه المعاينة: ${list.length}`, `Published in this preview: ${list.length}`] : [`أُخفي في هذه المعاينة: ${list.length}`, `Hidden in this preview: ${list.length}`]);
    });
    count();
    $("main h1").tabIndex = -1;
    if (frame === "v054") details(PRODUCTS[0]);
  };
  K.show({ title: ["المنتجات", "Products"], height: frame === "v054" ? 1130 : 1220, current: 2, cls: `p-${frame}`, body: body(), ready });
})();
