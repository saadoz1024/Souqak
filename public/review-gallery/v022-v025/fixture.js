"use strict";

const views = {
  categories: {
    code: "V022",
    label: ["الفئات", "Categories"],
    title: ["قائمة الفئات", "Category list"],
    description: ["إدارة فئات متجرك بسهولة", "Manage your store categories"],
    add: ["إضافة فئة", "Add category"],
    filters: ["status"],
    columns: ["id", "image", "category", "date", "status", "actions"],
  },
  attributes: {
    code: "V023",
    label: ["السمات", "Attributes"],
    title: ["قائمة السمات", "Attribute list"],
    description: ["إدارة سمات متجرك بسهولة", "Manage your store attributes"],
    add: ["إضافة سمة", "Add attribute"],
    filters: ["status", "variant"],
    columns: [
      "id",
      "attribute",
      "value",
      "option",
      "date",
      "status",
      "actions",
    ],
  },
  brands: {
    code: "V024",
    label: ["العلامات التجارية", "Brands"],
    title: ["قائمة العلامات التجارية", "Brand list"],
    description: [
      "إدارة العلامات التجارية لمتجرك بسهولة",
      "Manage your store brands",
    ],
    add: ["إضافة علامة تجارية", "Add brand"],
    filters: [],
  },
  tags: {
    code: "V025",
    label: ["العلامات", "Tags"],
    title: ["قائمة العلامات", "Tag list"],
    description: ["إدارة علامات متجرك بسهولة", "Manage your store tags"],
    add: ["إضافة علامة", "Add tag"],
    filters: ["date", "category"],
    columns: ["id", "tag", "category", "date", "actions"],
  },
};

const words = {
  id: ["المعرّف", "ID"],
  image: ["أيقونة / صورة", "Icon / image"],
  category: ["اسم الفئة", "Category name"],
  attribute: ["اسم السمة", "Attribute name"],
  value: ["القيمة", "Value"],
  option: ["الخيار", "Option"],
  date: ["تاريخ الطلب", "Order date"],
  status: ["الحالة", "Status"],
  actions: ["الإجراءات", "Actions"],
  tag: ["اسم العلامة", "Tag name"],
  variant: ["متغير", "Variant"],
  edit: ["تعديل", "Edit"],
  delete: ["حذف", "Delete"],
};

const examples = [
  [
    ["أدوات الرسم", "Drawing tools"],
    ["ألوان الحبر", "Ink color"],
    ["بنفسجي، رمادي، أخضر", "Lilac, gray, green"],
    ["إصدار الربيع", "Spring edition"],
    "published",
  ],
  [
    ["ملحقات المكتب", "Desk accessories"],
    ["الحجم", "Size"],
    ["S, M, L, XL", "S, M, L, XL"],
    ["خفيف", "Lightweight"],
    "draft",
  ],
  [
    ["مستلزمات الحديقة", "Garden supplies"],
    ["الخامة", "Material"],
    ["خشب، فلين", "Wood, cork"],
    ["معاد التدوير", "Recycled"],
    "out",
  ],
  [
    ["أكواب السفر", "Travel mugs"],
    ["السعة", "Capacity"],
    ["٣٠٠، ٥٠٠ مل", "300, 500 mL"],
    ["للسفر", "Travel"],
    "published",
  ],
  [
    ["دفاتر الجيب", "Pocket notebooks"],
    ["نوع الورق", "Paper type"],
    ["مسطر، منقط", "Ruled, dotted"],
    ["جيب", "Pocket"],
    "published",
  ],
  [
    ["مصابيح القراءة", "Reading lamps"],
    ["درجة الإضاءة", "Light tone"],
    ["دافئ، محايد", "Warm, neutral"],
    ["للقراءة", "Reading"],
    "out",
  ],
  [
    ["مستلزمات التطريز", "Embroidery supplies"],
    ["طول الخيط", "Thread length"],
    ["٢، ٤ أمتار", "2, 4 meters"],
    ["يدوي", "Handmade"],
    "draft",
  ],
  [
    [
      "علب لحفظ أدوات الأشغال اليدوية الصغيرة",
      "Storage boxes for miniature craft supplies",
    ],
    ["شكل الغطاء", "Lid shape"],
    ["مستدير، مربع", "Round, square"],
    ["تخزين", "Storage"],
    "published",
  ],
];

const brandNames = [
  ["مدار الورق", "Paper Orbit"],
  ["صنوبر الصباح", "Morning Pine"],
  ["خط الرمل", "Sandline"],
  ["نول الغيم", "Cloud Loom"],
  ["ظل النعناع", "Mint Shade"],
  ["حجر الندى", "Dewstone"],
  ["مرفأ الخشب", "Timber Harbor"],
  ["خيط الفجر", "Dawn Thread"],
  ["بتلة زرقاء", "Blue Petal"],
  ["كوب البندق", "Hazel Cup"],
  ["نقطة ضوء", "Light Dot"],
  ["مرسم الوادي", "Valley Studio"],
  ["موجة الحبر", "Ink Wave"],
  ["رف القمر", "Moon Shelf"],
  ["ورق الصفصاف", "Willow Leaf"],
  ["ركن الطين", "Clay Corner"],
  ["جسر القصب", "Reed Bridge"],
  ["حلقة النحاس", "Copper Loop"],
  ["بستان اللافندر", "Lavender Grove"],
  ["صندوق الليمون", "Lemon Box"],
];

const params = new URLSearchParams(location.search);
const picker = document.querySelector("#appearance");
const language = document.querySelector("#language");
picker.value = Object.hasOwn(views, params.get("view"))
  ? params.get("view")
  : "categories";
let locale = params.get("lang") === "en" ? 1 : 0;

function t(ar, en) {
  return locale ? en : ar;
}

function disabled(label, glyph = "") {
  return `<button type="button" disabled aria-label="${label}">${glyph || label}</button>`;
}

function search(label) {
  return `<div class="search"><span aria-hidden="true">⌕</span>${label}</div>`;
}

function renderShell(view) {
  const top = t(
    ["مول", "عضويتنا", "من نحن", "اتصل بنا", "أكواد خصم"],
    ["Mall", "Membership", "About", "Contact", "Coupons"],
  );
  document.querySelector("#masthead").innerHTML = `
    <div class="store-bar"><ul>${top.map((label) => `<li>${label}</li>`).join("")}</ul><span>${t("EN", "العربية")}</span></div>
    <div class="store-tools">
      <strong>${t("سوقك", "Souqak")}</strong>
      ${search(t("ابحث عن منتج أو علامة تجارية", "Search for a product or brand"))}
      <span>${t("جميع الفئات", "All categories")}</span>
    </div>`;
  const before = t(
    [
      "الرئيسية",
      "الطلبات",
      "المنتجات",
      "الموردين",
      "الاستثمار",
      "المصانع",
      "المنتجات الرقمية",
    ],
    [
      "Home",
      "Orders",
      "Products",
      "Suppliers",
      "Investment",
      "Factories",
      "Digital products",
    ],
  );
  const after = t(
    [
      "العملاء",
      "المحفظة",
      "شراء من متاجر أخرى",
      "إعدادات المتجر",
      "تسجيل الخروج",
    ],
    [
      "Customers",
      "Wallet",
      "Buy from other stores",
      "Store settings",
      "Sign out",
    ],
  );
  document.querySelector("#sidebar").innerHTML = `
    <h2>${t("لوحة التحكم", "Dashboard")}</h2>
    <ul>${before.map((label) => `<li>${label}</li>`).join("")}
      <li class="group">${t("الفئات والسمات", "Categories and attributes")}
        <ul>${["categories", "attributes", "tags", "brands"]
          .map(
            (key) =>
              `<li${views[key] === view ? ' aria-current="page"' : ""}>${views[key].title[locale]}</li>`,
          )
          .join("")}</ul>
      </li>${after.map((label) => `<li>${label}</li>`).join("")}
    </ul>`;
}

function cell(key, example, index, view) {
  const [category, attribute, value, tag, state] = example;
  if (key === "id") return `<bdi>#EX-${101 + index}</bdi>`;
  if (key === "image")
    return `<span class="mark" aria-hidden="true">${["✦", "✚", "◆", "◈"][index % 4]}</span>`;
  if (key === "date") {
    const date = new Date(Date.UTC(2026, 3, 10 + index));
    return `<time datetime="${date.toISOString().slice(0, 10)}">${new Intl.DateTimeFormat(t("ar", "en-GB"), { dateStyle: "medium", timeZone: "UTC" }).format(date)}</time>`;
  }
  if (key === "status") {
    const status = view === views.attributes ? "published" : state;
    const label = {
      published: t("منشور", "Published"),
      draft: t("غير منشور", "Unpublished"),
      out: t("نفد المخزون", "Out of stock"),
    };
    return `<span class="status ${status}">${label[status]}</span>`;
  }
  if (key === "option") {
    return [
      t("قائمة منسدلة", "Dropdown"),
      t("زر اختيار", "Radio button"),
      t("مربع اختيار", "Checkbox"),
    ][Math.min(index, 3) % 3];
  }
  if (key === "actions") {
    const item =
      view === views.attributes
        ? attribute
        : view === views.tags
          ? tag
          : category;
    const name = (action) => `${words[action][locale]} ${item[locale]}`;
    return `<div class="row-actions">${disabled(name("edit"), "✎")}${disabled(name("delete"), "×")}</div>`;
  }
  return { category, attribute, value, tag }[key][locale];
}

function results(view) {
  if (view === views.brands) {
    return `<ul class="brand-grid" aria-label="${view.title[locale]}">${brandNames
      .map(
        (name, index) =>
          `<li><span class="mark" aria-hidden="true">${name[locale][0]}</span><strong>${name[locale]}</strong>
        <p>${t("عدد العناصر:", "Items:")} ${new Intl.NumberFormat(t("ar", "en")).format((index + 2) * 5)}</p></li>`,
      )
      .join("")}</ul>`;
  }
  return `<table aria-label="${view.title[locale]}">
    <thead><tr>${view.columns.map((key) => `<th scope="col">${words[key][locale]}</th>`).join("")}</tr></thead>
    <tbody>${examples
      .map(
        (example, index) =>
          `<tr>${view.columns
            .map(
              (key) =>
                `<td><span class="row-label" aria-hidden="true">${words[key][locale]}</span>${cell(key, example, index, view)}</td>`,
            )
            .join("")}</tr>`,
      )
      .join("")}</tbody>
  </table>`;
}

function render() {
  const view = views[picker.value];
  const lang = t("ar", "en");
  document.documentElement.lang = lang;
  document.documentElement.dir = t("rtl", "ltr");
  document.title = `${view.code} · ${view.title[locale]}`;
  document.querySelector("#appearance-label").textContent = t(
    "عرض المقارنة",
    "Comparison view",
  );
  for (const option of picker.options) {
    const item = views[option.value];
    option.textContent = `${item.code} · ${item.label[locale]}`;
  }
  language.textContent = t("English", "العربية");
  language.lang = t("en", "ar");
  document
    .querySelector("#masthead")
    .setAttribute("aria-label", t("رأس المتجر", "Store header"));
  renderShell(view);
  document.querySelector("#heading").innerHTML = `
    <div><h1 id="screen-title">${view.title[locale]}</h1><p class="subtitle">${view.description[locale]}</p></div>
    <button type="button" class="add" disabled>${view.add[locale]} <span aria-hidden="true">＋</span></button>`;
  document.querySelector("#availability").textContent = t(
    "مقارنة ببيانات تجريبية. إجراءات المتجر غير متاحة.",
    "Comparison with sample data. Store actions are unavailable.",
  );
  const count = view === views.brands ? brandNames.length : examples.length;
  const filters = view.filters.map((key) =>
    disabled(
      key === "date"
        ? t("التاريخ", "Date")
        : `${words[key][locale]} · ${t("الكل", "All")} ⌄`,
    ),
  );
  if (view === views.categories || view === views.attributes)
    filters.push(disabled(t("تصفية متقدمة", "Advanced filters")));
  document.querySelector("#catalog").innerHTML = `
    <div class="filters">${filters.join("")}${search(t("بحث…", "Search…"))}</div>
    ${results(view)}
    <div class="pages">
      <span>${t("النتائج المعروضة:", "Results shown:")} ${new Intl.NumberFormat(lang).format(count)}</span>
      <div>
        ${disabled(t("السابق", "Previous"))}
        ${disabled("1")}<span aria-hidden="true">…</span>${disabled("5")}
        <button type="button" aria-current="page" disabled>6</button>
        ${disabled("7")}<span aria-hidden="true">…</span>${disabled("200")}
        ${disabled(t("التالي", "Next"))}
      </div>
      ${disabled(t("حجم الصفحة: ١٠", "Page size: 10"))}
    </div>`;
}

picker.addEventListener("change", render);
language.addEventListener("click", () => {
  locale = 1 - locale;
  render();
});
render();
