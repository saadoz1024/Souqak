// S001 Supplier dashboard, sample data only.
"use strict";
{
  const { L, icon, figures, head, badge, person, status, rowButtons, table, num, money } = Kit;
  const trader = (n) => L(`تاجر تجريبي ${n}`, `Sample trader ${n}`);
  const pieces = (n) => L(`${n} منتجات`, `${n} products`);
  const showAll = (reason, of) => `<button type="button" class="k-link" disabled aria-describedby="${reason}">${L("عرض الكل", "Show all")}<span class="vf-sr"> ${of}</span>${icon("left", "k-flip")}</button>`;
  const cardHead = (id, title, note) => `<div class="k-card-head"><h2 id="${id}">${title}</h2><p class="vf-note" id="${id}-note">${note}</p>${showAll(`${id}-note`, title)}</div>`;

  const requests = [
    [1, L("نجران", "Najran"), 3, L("أجهزة الكمبيوتر", "Computers"), "new", num("24,500"), L("15 نوفمبر 2024", "15 November 2024")],
    [2, L("حائل", "Hail"), 4, L("الالكترونيات", "Electronics"), "working", money("350"), L("18 نوفمبر 2024", "18 November 2024")],
    [3, L("تبوك", "Tabuk"), 2, L("أجهزة منزلية", "Home appliances"), "done", money("200"), L("27 أكتوبر 2024", "27 October 2024")],
    [4, L("المدينة المنورة", "Madinah"), 5, L("ملابس رجالية", "Men's clothing"), "done", money("180"), L("03 ديسمبر 2024", "03 December 2024")],
    [5, L("مكة المكرمة", "Makkah"), 4, L("ملابس حريمي", "Women's clothing"), "working", money("320"), L("18 نوفمبر 2024", "18 November 2024")],
    [6, L("القصيم", "Qassim"), 2, L("ألعاب الفيديو", "Video games"), "cancelled", money("270"), L("22 ديسمبر 2024", "22 December 2024")],
    [7, L("المنطقة الشرقية", "Eastern Province"), 3, L("أجهزة منزلية", "Home appliances"), "done", money("270"), L("03 ديسمبر 2024", "03 December 2024")],
  ];
  const best = [
    [L("لوحة مفاتيح ميكانيكية للألعاب HyperX", "HyperX mechanical gaming keyboard"), "sw-987654", 220, "36,800"],
    [L("سماعة رأس للألعاب SteelSeries Arctis 7", "SteelSeries Arctis 7 gaming headset"), "sw-654321", 190, "40,800"],
    [L("محرك أقراص الحالة الصلبة Samsung 970 EVO Plus 1TB", "Samsung 970 EVO Plus 1TB solid state drive"), "sw-445566", 170, "25,800"],
    [L("معالج Intel Core i9-10900K", "Intel Core i9-10900K processor"), "sw-778899", 300, "42,800"],
  ];
  const low = ["Black Dud", "Amber Royal", "Musk", "Black Dud"];
  const quick = [
    ["tone-add-quote", L("إنشاء عرض سعر", "Create a quote"), L("إنشاء عرض سعر جديد", "Create a new price quote")],
    ["tone-bag", L("إضافة منتج جديد", "Add a product"), L("إضافة منتج إلى الكتالوج", "Add a product to the catalog")],
    ["tone-box", L("تحديث المخزون", "Update inventory"), L("تحديث الكميات والأسعار", "Update quantities and prices")],
    ["tone-message", L("الرسائل", "Messages"), L("فتح المحادثات", "Open your chats")],
  ];

  Frame.page({
    menu: "supplier",
    current: "home",
    height: 1459,
    title: { ar: "لوحة المورد", en: "Supplier dashboard" },
    body: `<div class="home">
      ${head(L("أهلاً بك", "Welcome"), L("إدارة أعمال الجملة الخاصة بك بسهولة", "Run your wholesale business with ease"))}
      ${figures(L("أرقام اليوم", "Key figures"), [
        { label: L("طلبات عرض جديدة", "New quote requests"), value: "18", icon: "tone-calendar", tone: "k-green", gold: true, mark: "check" },
        { label: L("عروض أسعار مرسلة", "Quotes sent"), value: "128", icon: "tone-quote", mark: "square" },
        { label: L("طلبات قيد التنفيذ", "Orders in progress"), value: L("2.4 يوم", "2.4 days"), icon: "tone-cart", tone: "k-blue", gold: true, mark: "cross" },
        { label: L("رصيدك المتاح", "Available balance"), value: L("5.75 ر.س", "SAR 5.75"), icon: "tone-wallet", cls: "k-balance", mark: "square" },
      ])}
      <section class="k-card quick" aria-labelledby="quick"><div class="quick-head"><h2 id="quick">${L("اجراءات سريعة", "Quick actions")}</h2><p class="vf-note" id="quick-note">${L("هذه الإجراءات غير متاحة في المعاينة.", "These actions are unavailable in this preview.")}</p></div>
        <ul>${quick.map(([i, title, sub]) => `<li><button type="button" disabled aria-describedby="quick-note"><span class="k-round">${icon(i)}</span><span><strong>${title}</strong><small>${sub}</small></span>${icon("corner", "corner k-flip")}</button></li>`).join("")}</ul></section>
      <section class="k-card requests" aria-labelledby="requests">
        ${cardHead("requests", L("طلبات عرض السعر الجديدة", "New quote requests"), L("فتح الطلبات وخياراتها غير متاح في المعاينة.", "Opening requests and their options is unavailable in this preview."))}
        ${table(L("طلبات عرض السعر الجديدة", "New quote requests"), [
          { label: L("التاجر", "Trader"), wide: true }, { label: L("المنتجات", "Products") }, { label: L("الفئة", "Category") }, { label: L("الحالة", "Status") },
          { label: L("القيمة", "Value"), cls: "k-small" }, { label: L("تاريخ الطلب", "Request date") }, { label: L("الإجراءات", "Actions"), wide: true },
        ], requests.map(([n, place, count, category, state, value, date]) => [person(trader(n), place), pieces(count), category, status[state](), value, date, rowButtons(trader(n), "requests-note")]))}
      </section>
      <div class="lower">
        <section class="k-card best" aria-labelledby="best">
          ${cardHead("best", L("أفضل المنتجات مبيعاً", "Best-selling products"), L("القائمة الكاملة غير متاحة في المعاينة.", "The full list is unavailable in this preview."))}
          ${table(L("أفضل المنتجات مبيعاً", "Best-selling products"), [{ label: L("المنتج", "Product"), wide: true }, { label: L("عدد الطلبات", "Orders") }, { label: L("الإيرادات", "Revenue") }],
            best.map(([name, sku, count, value]) => [`<span class="product"><span class="k-art"></span><span>${name}<small>${num(`SKU: ${sku}`)}</small></span></span>`, count, money(value)]))}
        </section>
        <section class="k-card alerts" aria-labelledby="alerts">
          ${cardHead("alerts", L("تنبيهات المخزون", "Inventory alerts"), L("القائمة غير متاحة.", "List unavailable."))}
          <ul>${low.map((name) => `<li><span class="k-art"></span><div><strong>${L(`عطر ${name}`, `${name} perfume`)}</strong><small>${L("الكمية المتبقية: 15 قطعة", "Quantity left: 15 pieces")}</small></div>${badge(`${icon("info")}${L("منخفض", "Low")}`, "k-red")}</li>`).join("")}</ul>
        </section>
      </div>
    </div>`,
  });
}
