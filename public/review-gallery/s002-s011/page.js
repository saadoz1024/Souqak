// S002 quotes, S009 inventory, S010 orders, S011 order drawer. Sample data only.
"use strict";
{
  const { L, icon, figures, head, badge, person, status, table, num, money } = Kit;
  const { code, mainButton, search, choice, advanced, filters, tabs, actions, pages, empty, wire } = List;
  const frames = ["s002", "s009", "s010", "s011"];
  const asked = (Frame.params.get("frame") || "").toLowerCase();
  const frame = frames.includes(asked) ? asked : "s002";

  const trader = (n) => L(`تاجر تجريبي ${n}`, `Sample trader ${n}`);
  const months = { 10: L("أكتوبر", "October"), 11: L("نوفمبر", "November"), 12: L("ديسمبر", "December") };
  const date = ([day, month]) => `${day} ${months[month]} 2024`;
  const places = [L("نجران", "Najran"), L("حائل", "Hail"), L("تبوك", "Tabuk"), L("المدينة المنورة", "Madinah"), L("مكة المكرمة", "Makkah"), L("القصيم", "Qassim"), L("المنطقة الشرقية", "Eastern Province")];
  const ids = ["847392", "958673", "957382", "295873", "104958", "385769", "284759"];
  const days = [["15", 11], ["18", 11], ["27", 10], ["03", 12], ["18", 11], ["22", 12], ["03", 12]];
  const states = ["new", "working", "done", "done", "working", "cancelled", "done"];
  const stateNames = [["new", L("جديد", "New")], ["working", L("قيد التنفيذ", "In progress")], ["done", L("مكتمل", "Completed")], ["cancelled", L("ملغى", "Cancelled")]];
  const all = ["", L("الكل", "All")];
  const statusChoice = (options) => choice({ id: "status", name: L("الحالة", "Status"), label: L("الحالة:", "Status:"), options: [all, ...options] });
  const monthChoice = () => choice({ id: "month", name: L("الفترة", "Period"), pic: "period", options: [["", L("كل الفترات", "All periods")], ...Object.entries(months).map(([key, text]) => [key, `${text} 2024`])] });
  const tabList = (first) => tabs(L("حسب الحالة", "By status"), [["new", first, 12], ["working", L("قيد التنفيذ", "In progress"), 16], ["done", L("مكتمل", "Completed"), 40], ["cancelled", L("ملغى", "Cancelled"), 23]]);
  const actionsColumn = { label: L("الإجراءات", "Actions"), wide: true };

  const quotes = () => {
    const kinds = { sent: [L("تم التحويل لطلب", "Turned into an order"), "", "done"], waiting: [L("بانتظار الرد", "Awaiting reply"), "k-orange", "working"], ended: [L("منتهية", "Expired"), "", "cancelled"] };
    const list = ["sent", "waiting", "sent", "sent", "waiting", "ended", "sent"];
    const values = [220, 300, 190, 170, 300, 250, 170];
    const ends = { 1: ["18", 11], 5: ["22", 12] };
    return {
      current: "quotes", height: 1060, title: { ar: "عروض الأسعار", en: "Quotes" },
      rows: ids.map((id, i) => ({ find: `#${id} ${trader(i + 1)}`, status: list[i], month: `${days[i][1]}`, tab: kinds[list[i]][2] })),
      body: `${head(L("عروض الأسعار", "Quotes"), L("إدارة جميع عروض الأسعار التي قمت بإرسالها للتجار", "Manage every quote you have sent to traders"), mainButton(L("إنشاء عرض سعر", "Create a quote"), L("إنشاء العرض غير متاح هنا.", "Creating a quote is unavailable here.")))}
        ${figures(L("أرقام عروض الأسعار", "Quote figures"), [
          { label: L("بانتظار الرد", "Awaiting reply"), value: "12", icon: "tone-timer", tone: "k-amber", gold: true, mark: "cross" },
          { label: L("تم القبول", "Accepted"), value: "124", icon: "tone-check", tone: "k-green", gold: true, mark: "check" },
          { label: L("تم التحويل لطلب", "Turned into orders"), value: "2567", icon: "tone-cart", mark: "cart" },
          { label: L("تحتاج متابعة", "Need follow-up"), value: "23", icon: "tone-users", tone: "k-rose", gold: true, mark: "check" },
        ])}
        ${filters(search(L("ابحث باسم التاجر أو رقم العرض ...", "Search by trader or quote number ...")) + statusChoice(Object.entries(kinds).map(([key, k]) => [key, k[0]])) + monthChoice(), L("عرض تفاصيل العروض وخياراتها غير متاح في المعاينة.", "Quote details and options are unavailable in this preview."))}
        <div class="l-rows l-card">${tabList(L("جديد", "New"))}<div id="rows" role="tabpanel" aria-labelledby="tab-new" class="quotes">
        ${table(L("عروض الأسعار", "Quotes"), [{ label: L("رقم العرض", "Quote number") }, { label: L("التاجر", "Trader") }, { label: L("قيمة العرض", "Quote value") }, { label: L("الحالة", "Status") }, { label: L("تاريخ الإرسال", "Sent on") }, { label: L("تاريخ الانتهاء", "Ends on"), cls: "ends" }, actionsColumn],
          ids.map((id, i) => [code(`#${id}`), person(trader(i + 1), places[i]), `<span class="l-strong">${money(values[i])}</span>`, badge(...kinds[list[i]].slice(0, 2)), date(days[i]), ends[i] ? date(ends[i]) : `<span class="none"><span aria-hidden="true">-</span><span class="vf-sr">${L("لا يوجد", "None")}</span></span>`, actions(`#${id}`)]))}${empty()}</div></div>${pages()}`,
    };
  };

  const orders = () => {
    const counts = [3, 4, 2, 5, 4, 2, 3];
    const values = [num("24,500"), money(350), money(200), money(180), money(320), money(270), money(270)];
    return {
      current: "orders", height: 998, title: { ar: "الطلبات", en: "Orders" },
      rows: ids.map((id, i) => ({ find: `#${id} ${trader(i + 1)}`, status: states[i] })),
      body: `${head(L("الطلبات", "Orders"), L("إدارة الطلبات القادمة من التجار ومتابعة حالتها", "Manage orders coming from traders and follow their status"), mainButton(L("تصدير", "Export"), L("التصدير غير متاح في المعاينة.", "Export is unavailable in this preview."), "download", "l-outline"))}
        ${figures(L("أرقام الطلبات", "Order figures"), [
          { label: L("قيد التجهيز", "Being prepared"), value: "320", icon: "tone-timer", tone: "k-amber", gold: true, mark: "truck" },
          { label: L("جاهز للشحن", "Ready to ship"), value: "25", icon: "tone-box", tone: "k-blue", gold: true, mark: "cross" },
          { label: L("تم الشحن", "Shipped"), value: "18", icon: "tone-truck", mark: "square" },
          { label: L("الطلبات المكتملة", "Completed orders"), value: "240", icon: "tone-bag-check", tone: "k-green", gold: true, mark: "check" },
        ])}
        ${filters(search(L("ابحث برقم الطلب أو اسم التاجر ...", "Search by order number or trader ...")) + statusChoice(stateNames) + advanced("rows-note"), L("التصفية المتقدمة وخيارات الطلب غير متاحة في المعاينة.", "Advanced filter and order options are unavailable in this preview."))}
        <div class="l-rows orders" id="rows">
        ${table(L("الطلبات", "Orders"), [{ label: L("رقم الطلب", "Order number") }, { label: L("التاجر", "Trader") }, { label: L("المنتجات", "Products") }, { label: L("الكمية المطلوبة", "Quantity") }, { label: L("الحالة", "Status") }, { label: L("القيمة", "Value"), cls: "k-small" }, { label: L("تاريخ الطلب", "Order date") }, actionsColumn],
          ids.map((id, i) => [code(`#${id}`), person(trader(i + 1), places[i]), L(`${counts[i]} منتجات`, `${counts[i]} products`), L("350 قطعة", "350 pieces"), status[states[i]](), values[i], date(days[i]), actions(`#${id}`, i)]))}${empty()}</div>${pages()}`,
    };
  };

  const inventory = () => {
    const kinds = { ok: [L("متوفر", "In stock"), ""], low: [L("منخفض", "Low"), "k-orange"], out: [L("نفذ من المخزون", "Out of stock"), "red"] };
    const drive = (name) => L(`محرك أقراص الحالة الصلبة ${name}`, `${name} solid state drive`);
    const list = [
      [L("لوحة مفاتيح الألعاب الميكانيكية Corsair K95 RGB", "Corsair K95 RGB mechanical gaming keyboard"), "cg-123456", "123", "1234567890123", L("أجهزة الكمبيوتر", "Computers"), 250, 420, "ok", 10],
      [L("سماعة رأس للألعاب Logitech G Pro X", "Logitech G Pro X gaming headset"), "lg-654789", "345", "8901234567890", L("الالكترونيات", "Electronics"), 350, 420, "low", 8],
      [drive("Crucial P5 Plus 1TB"), "cr-987321", "789", "6543210987654", L("أجهزة منزلية", "Home appliances"), 200, 420, "ok", 15],
      [drive("Western Digital Black 1TB"), "wd-369258", "678", "5678901234567", L("ملابس رجالية", "Men's clothing"), 180, 0, "out", 20],
      [drive("Kingston KC3000 1TB"), "kg-741852", "456", "9876543210987", L("ملابس حريمي", "Women's clothing"), 320, 120, "low", 5],
      [L("معالج AMD Ryzen 9 5900X", "AMD Ryzen 9 5900X processor"), "ad-456123", "012", "3210987654321", L("ألعاب الفيديو", "Video games"), 270, 420, "ok", 25],
    ];
    const pieces = (n) => L(`${n} ${n > 10 || !n ? "قطعة" : "قطع"}`, `${n} pieces`);
    return {
      current: "products", height: 986, title: { ar: "المنتجات والمخزون", en: "Products and inventory" },
      rows: list.map((p) => ({ find: `${p[0]} SKU: ${p[1]} PRD-${p[2]} ${p[3]}`, status: p[7] })),
      body: `${head(L("المنتجات", "Products"), L("إدارة منتجاتك ومخزونك في مكان واحد", "Manage your products and stock in one place"), mainButton(L("إضافة منتج", "Add a product"), L("إضافة منتج غير متاحة هنا.", "Adding a product is unavailable here.")))}
        ${figures(L("أرقام المخزون", "Inventory figures"), [
          { label: L("إجمالي المخزون", "Total stock"), value: "2,850", icon: "tone-layers", tone: "k-green", gold: true, mark: "check" },
          { label: L("إجمالي المنتجات", "Total products"), value: "128", icon: "tone-parcel", mark: "cart" },
          { label: L("منخفض المخزون", "Low stock"), value: "12", icon: "tone-info", tone: "k-amber", gold: true, mark: "cross" },
          { label: L("نفذ من المخزون", "Out of stock"), value: "23", icon: "tone-parcel-stop", tone: "k-rose", gold: true, mark: "check" },
        ])}
        ${filters(search(L("ابحث عن منتج SKU أو باركود ...", "Search by product, SKU or barcode ...")) + statusChoice(Object.entries(kinds).map(([key, k]) => [key, k[0]])) + advanced("rows-note"), L("التصفية المتقدمة وعرض المنتج وخياراته غير متاحة في المعاينة.", "Advanced filter, product view and options are unavailable in this preview."))}
        <div class="l-rows l-card inventory" id="rows">
        ${table(L("المنتجات", "Products"), [{ label: L("المنتج", "Product"), wide: true }, { label: L("باركود", "Barcode"), cls: "k-small" }, { label: L("الفئة", "Category") }, { label: L("سعر الجملة (SAR)", "Wholesale price (SAR)"), cls: "k-small" }, { label: L("المخزون", "Stock"), cls: "k-small" }, { label: L("الحالة", "Status") }, { label: L("الحد الأدنى للطلب", "Minimum order"), cls: "k-small" }, actionsColumn],
          list.map((p) => [`<span class="product"><span class="k-art"></span><span><span class="name">${p[0]}</span><span class="short" aria-hidden="true">${p[0].length > 39 ? `${p[0].slice(0, 38).trim()}...` : p[0]}</span><small>${num(`SKU: ${p[1]}`)}</small></span></span>`, `<bdi dir="ltr">PRD-${p[2]}</bdi><br><bdi dir="ltr">${p[3]}</bdi>`, p[4], money(p[5]), `<span class="stock-${p[6] ? p[7] : "out"}">${pieces(p[6])}</span>`, badge(...kinds[p[7]]), pieces(p[8]), actions(p[0])]))}${empty()}</div>${pages()}`,
    };
  };

  // The page behind S011: the vendor's own order list, as the original draws it.
  const phone = '<bdi dir="ltr">(+00) 000 - 0000 - 0000</bdi>';
  const prices = [220, 300, 190, 170, 300, 250, 170];
  const vendorOrders = () => ({
    menu: "vendor", homeTint: false, current: "orders", height: 1060, title: { ar: "تفاصيل الطلب", en: "Order details" },
    rows: ids.map((id, i) => ({ find: `#${id} ${trader(i + 1)}`, status: states[i], month: `${days[i][1]}`, tab: states[i] })),
    body: `${head(L("الطلبات", "Orders"), L("إدارة ومتابعة جميع طلباتك من مكان واحد", "Manage and follow all your orders in one place"))}
      <div class="three">${figures(L("أرقام الطلبات", "Order figures"), [
        { label: L("الطلبات الجديدة", "New orders"), value: "320", icon: "tone-bag-down", mark: "truck" },
        { label: L("طلبات مكتملة", "Completed orders"), value: "240", icon: "tone-bag-check", tone: "k-green", gold: true, mark: "check" },
        { label: L("قيد التنفيذ", "In progress"), value: "320", icon: "tone-timer", tone: "k-amber", gold: true, mark: "cross" },
      ])}</div>
      ${filters(choice({ id: "status", name: L("الطلبات", "Orders"), pic: "sliders", options: [["", L("كل الطلبات", "All orders")], ...stateNames] }) + search(L("ابحث برقم الطلب أو اسم العميل...", "Search by order number or customer...")) + monthChoice(), L("خيارات الطلب غير متاحة في المعاينة.", "Order options are unavailable in this preview."))}
      <div class="l-rows l-card">${tabList(L("جديدة", "New"))}<div id="rows" role="tabpanel" aria-labelledby="tab-new" class="vendor">
      ${table(L("الطلبات", "Orders"), [{ label: L("رقم الطلب", "Order number") }, { label: L("العميل", "Customer"), wide: true }, { label: L("السعر", "Price") }, { label: L("الحالة", "Status") }, { label: L("تاريخ الطلب", "Order date") }, actionsColumn],
        ids.map((id, i) => [code(`#${id}`), person(trader(i + 1), phone), `<span class="l-strong">${money(prices[i])}</span>`, status[states[i]](), date(days[i]), actions(`#${id}`, i)]))}${empty()}</div></div>${pages()}`,
  });

  const drawer = (i) => {
    const dollars = (arabic, english) => `<bdi>${L(`${arabic} دولار`, `USD ${english}`)}</bdi>`;
    const box = (label, value, cls = "") => `<div class="d-box ${cls}"><dt>${label}</dt><dd>${value}</dd></div>`;
    const line = (label, value, cls = "") => `<div class="d-line ${cls}"><dt>${label}</dt><dd>${value}</dd></div>`;
    const dots = '<span class="d-dots" aria-hidden="true">•••• •••• ••••</span>';
    const product = `<li class="d-product"><span class="k-art"></span><div><span class="d-pill"><i></i>${L("أزرق سماوي", "Sky blue")}</span><strong>${L("فأرة لوجيتك MX Master 3", "Logitech MX Master 3 mouse")}</strong><span class="d-row"><span class="d-pill">${L("الكمية:", "Quantity:")} <b>1</b></span><span class="d-price">${dollars("849", "849")}</span></span></div></li>`;
    // The first order carries the original's own price and date; the others show their row.
    const day = i ? date(days[i]) : L("18 يونيو 2024", "18 June 2024");
    const price = frame === "s011" || !i ? prices[i] : [0, 350, 200, 180, 320, 270, 270][i];
    return `<section class="k-drawer" role="dialog" aria-modal="true" aria-labelledby="d-title">
      <header class="d-head"><h2 id="d-title">${L("تفاصيل الطلب", "Order details")}<bdi dir="ltr">#${ids[i]}</bdi></h2><span class="d-state">${stateNames.find(([key]) => key === states[i])[1]}</span><button type="button" class="d-close" data-close aria-label="${L("إغلاق", "Close")}">${icon("close")}</button></header>
      <div class="d-store"><span class="k-avatar"></span><p class="d-name">${L("المتجر الرسمي التجريبي", "Sample official store")}<svg class="d-verified" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="m12 1 3 2.2 3.7-.1 1.1 3.5 3 2.2L21.6 12l1.2 3.2-3 2.2-1.1 3.5-3.7-.1L12 23l-3-2.2-3.7.1-1.1-3.5-3-2.2L2.4 12 1.2 8.8l3-2.2 1.1-3.5 3.7.1Z"/><path fill="none" stroke="#fff" stroke-width="2.2" d="m8 12.3 2.7 2.7L16 9.5"/></svg><span class="vf-sr">${L("موثّق", "Verified")}</span></p><p class="d-kind">${L("شركة استثمارية سعودية", "Saudi investment company")}</p>
        <p class="d-facts"><span class="d-flag"></span>${L("السعودية", "Saudi Arabia")}<svg class="d-star" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9Z"/></svg><span><b>4.8</b> ${L("التقييم", "rating")}</span></p></div>
      <h3>${L("تفاصيل الطلب", "Order details")}</h3>
      <dl class="d-grid">${box(L("القيمة", "Value"), money(price))}${box(L("تاريخ الطلب", "Order date"), day)}${box(L("عنوان الشحن", "Delivery address"), L("حي تجريبي. 0000 شارع المثال<br>الرياض 00000. المملكة العربية السعودية", "0000 Example Street, Sample District<br>Riyadh 00000, Saudi Arabia"), "d-wide")}${box(L("ملاحظات التاجر", "Trader's notes"), L("يرجى التغليف بعناية", "Please pack with care"), "d-wide")}</dl>
      <h3>${L("المنتجات (2)", "Products (2)")}</h3><ul class="d-products">${product}${product}</ul>
      <h3>${L("ملخص الطلب", "Order summary")}</h3>
      <dl class="d-sum">${line(L("المجموع الفرعي (3 عناصر)", "Subtotal (3 items)"), dollars("١٬٨٤٤٫٢٥", "1,844.25"))}${line(`${L("التوفير", "Savings")}<svg class="d-info" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor"/><path stroke="#fff" stroke-width="2.2" stroke-linecap="round" d="M12 11v6M12 7.2h.01"/></svg>`, dollars("-٩٥٫٢٧", "-95.27"), "d-good")}${line(L("الشحن", "Shipping"), `<bdi>${L("٠ دولار (مجاني)", "USD 0 (free)")}</bdi>`, "d-good d-rule")}${line(L("الإجمالي المقدر", "Estimated total"), dollars("١٬٧٤٨٫٩٨", "1,748.98"), "d-total d-rule")}</dl>
      <h3>${L("طريقة الدفع", "Payment method")}</h3>
      <div class="d-card"><span class="k-art"></span><p><strong>${L("حامل بطاقة تجريبي", "Sample cardholder")}</strong><span><span class="vf-sr">${L("بطاقة تنتهي بالرقم", "Card ending in")}</span>${L(`<bdi>9980</bdi> ${dots}`, `${dots} <bdi>9980</bdi>`)}</span></p></div>
      <footer class="d-foot"><p class="vf-note" id="d-note">${L("تغيير الحالة ورفض الطلب غير متاحين في المعاينة.", "Changing the status and rejecting are unavailable in this preview.")}</p><button type="button" class="d-main" disabled aria-describedby="d-note">${L("تغيير الحالة", "Change status")}${icon("down")}</button><button type="button" class="d-reject" disabled aria-describedby="d-note">${icon("close")}${L("رفض الطلب", "Reject order")}</button></footer>
    </section>`;
  };

  const page = { s002: quotes, s009: inventory, s010: orders, s011: vendorOrders }[frame]();
  Frame.page({ menu: "supplier", ...page });
  wire(page.rows);
  document.querySelectorAll("[data-open]").forEach((button) => button.addEventListener("click", () => Overlay.open(drawer(+button.dataset.open), { from: button })));
  if (frame === "s011") Overlay.open(drawer(0), { from: document.querySelector("[data-open]") });
}
