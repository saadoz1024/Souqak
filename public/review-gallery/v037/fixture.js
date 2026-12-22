"use strict";

const words = {
  title: ["شركات الشحن", "Shipping companies"],
  subtitle: ["إدارة وربط شركات الشحن المتاحة لمتجرك", "Manage and connect the shipping companies available to your store"],
  help: ["كيف أربط شركة شحن؟", "How do I connect a shipping company?"],
  add: ["إضافة شركة شحن جديدة", "Add shipping company"],
  unavailable: ["غير متاحتين في هذه المعاينة", "Unavailable in this preview"],
  searchLabel: ["بحث باسم الشركة", "Search by company name"],
  search: ["بحث باسم الشركة...", "Search by company name..."],
  statusLabel: ["الحالة:", "Status:"],
  caption: ["شركات الشحن التجريبية", "Sample shipping companies"],
  empty: ["لا توجد شركات مطابقة. غيّر البحث أو اختر «الكل».", "No companies match. Change the search or choose All."],
  actionsUnavailable: ["التفعيل وقائمة الإجراءات غير متاحين في هذه المعاينة", "Turning companies on or off and the actions menu are unavailable in this preview"],
  sample: ["بيانات خيالية للمعاينة المحلية", "Fictional data for a local preview"],
  results: ["عدد النتائج: ", "Results: "],
  filters: ["تصفية حسب الحالة", "Filter by status"],
};

const statuses = {
  all: ["الكل", "All"],
  active: ["نشطة", "Active"],
  inactive: ["غير نشطة", "Inactive"],
  setup: ["تحتاج إعداد", "Needs setup"],
};

const columns = [["الشركة", "Company"], ["الحالة", "Status"], ["المزايا", "Features"], ["آخر تحديث", "Last update"], ["الإجراءات", "Actions"]];
const features = [["تتبع الشحنات", "Shipment tracking"], ["حساب التكلفة التلقائي", "Automatic cost calculation"], ["طباعة الباركود", "Barcode printing"]];

const companies = [
  { mark: "MR", color: "#b42318", name: ["مدار السريع", "Orbit Express"], status: "active", on: true, has: [true, false, false], age: ["منذ يومين", "2 days ago"], date: ["24 مايو 2024", "24 May 2024"], fresh: false },
  { mark: "NS", color: "#3e0f8c", name: ["نسيم للشحن", "Breeze Cargo"], status: "setup", on: true, has: [true, true, true], age: ["منذ 10 دقائق", "10 minutes ago"], date: ["24 مايو 2024", "24 May 2024"], fresh: true },
  { mark: "QF", color: "#8a5a00", name: ["قافلة النخيل", "Palm Caravan"], status: "inactive", on: false, has: [true, true, false], age: ["منذ 10 دقائق", "10 minutes ago"], date: ["24 مايو 2024", "24 May 2024"], fresh: true },
  { mark: "SJ", color: "#175cd3", name: ["سهم الجنوب", "Southern Arrow"], status: "active", on: true, has: [true, false, true], age: ["منذ يومين", "2 days ago"], date: ["24 مايو 2024", "24 May 2024"], fresh: false },
];

const cards = [
  { icon: "tag", label: ["تكلفة الشحن المتوسطة", "Average shipping cost"], value: ["5.75 ر.س", "SAR 5.75"] },
  { icon: "clock", label: ["متوسط وقت التوصيل", "Average delivery time"], value: ["2.4 يوم", "2.4 days"] },
  { icon: "bag", label: ["إجمالي الطلبات اليوم", "Total orders today"], value: ["128", "128"] },
  { icon: "bolt", label: ["الشركات النشطة", "Active companies"], value: Array(2).fill(String(companies.filter((c) => c.status === "active").length)) },
];

const icons = {
  tag: "M3 12V4h8l10 10-7 7L3 12ZM7.5 8h.01",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7v5l3 2",
  bag: "M5 8h14l-1 13H6L5 8ZM9 8V6a3 3 0 0 1 6 0v2",
  bolt: "M13 2 5 14h6l-1 8 9-13h-6V2Z",
  search: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM16 16l5 5",
  yes: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM8 12l3 3 5-6",
  no: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM8 12h8",
  arrow: "M4 12h16M14 6l6 6-6 6",
  store: "M4 10v10h16V10M3 10l2-6h14l2 6H3Z",
  card: "M3 6h18v12H3V6ZM3 10h18",
  truck: "M2 6h12v10H2V6ZM14 10h5l3 3v3h-8M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM18 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  bell: "M6 17V11a6 6 0 0 1 12 0v6l2 1H4l2-1ZM10 21h4",
  cart: "M3 4h3l2 11h10l3-8H7M10 20h.01M17 20h.01",
  shield: "M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6l-8-3ZM9 12l2 2 4-4",
  palette: "M12 3a9 9 0 1 0 0 18c2 0 1-3 3-4s6 1 6-5c0-5-4-9-9-9ZM7 12h.01M9 8h.01M14 7h.01",
  out: "M10 4H4v16h6M9 12h11M16 8l4 4-4 4",
  down: "M6 9l6 6 6-6",
  user: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM5 21c1-7 13-7 14 0",
};

const $ = (id) => document.getElementById(id);
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]}"/></svg>`;

const params = new URLSearchParams(location.search);
let locale = params.get("lang") === "en" ? 1 : 0;
let filter = "all";

function renderChrome() {
  const t = (pair) => pair[locale];
  document.documentElement.lang = locale ? "en" : "ar";
  document.documentElement.dir = locale ? "ltr" : "rtl";
  document.title = t(words.title);
  for (const node of document.querySelectorAll("[data-t]")) node.textContent = t(words[node.dataset.t]);
  const language = $("language");
  language.querySelector("span").textContent = locale ? "عربي" : "EN";
  language.lang = locale ? "ar" : "en";
  $("logo").textContent = t(["سوقك", "Souqak"]);

  const links = [["مول", "Mall"], ["عضويتنا", "Membership"], ["من نحن", "About"], ["اتصل بنا", "Contact"], ["اكواد خصم", "Discount codes"]];
  $("site-links").innerHTML = links.map((link) => `<li>${t(link)}</li>`).join("");
  $("categories").innerHTML = `<span>${t(["جميع الفئات", "All categories"])}</span>${icon("down")}`;
  $("site-search").innerHTML = `${icon("search")}<span>${t(["ابحث عن منتج أو علامة تجارية هنا", "Search for a product or brand"])}</span>`;
  $("tools").innerHTML = `<span>${icon("user")}</span><span>${icon("bell")}<b>0</b></span><span>${icon("cart")}<b>0</b></span>`;
  $("search-icon").innerHTML = icon("search");
  $("search").placeholder = t(words.search);

  const item = (name, label, extra = "", tail = "") => `<p class="item ${extra}">${icon(name)}<span>${t(label)}</span>${tail}</p>`;
  const later = `<small>${t(["غير متاحة في هذه المعاينة", "Unavailable in this preview"])}</small>`;
  $("sidebar").setAttribute("aria-label", t(["أقسام المتجر (غير مفعلة في المعاينة)", "Store sections (inactive in this preview)"]));
  $("sidebar").innerHTML =
    item("arrow", ["العودة للوحة التحكم", "Back to dashboard"], "back") +
    item("store", ["بيانات المتجر", "Store details"]) +
    item("card", ["الباقات والدفع", "Plans and payment"]) +
    item("truck", ["الشحن", "Shipping"], "group", icon("down")) +
    `<ul class="sub"><li aria-disabled="true">${t(["إعدادات الشحن", "Shipping settings"])}${later}</li>` +
    `<li aria-current="page">${t(["إدارة شركات الشحن", "Manage shipping companies"])}</li>` +
    `<li>${t(["مناطق الشحن", "Shipping zones"])}</li></ul>` +
    item("bell", ["الإشعارات", "Notifications"]) +
    item("shield", ["الأمان", "Security"]) +
    item("palette", ["تخصيص المظهر", "Appearance"]) +
    item("out", ["تسجيل الخروج", "Sign out"], "logout");

  $("cards").innerHTML = cards
    .map((card) => `<li class="card"><span class="ghost" aria-hidden="true">${icon(card.icon)}</span><i>${icon(card.icon)}</i><div><p>${t(card.label)}</p><strong>${t(card.value)}</strong></div></li>`)
    .join("");
  $("columns").innerHTML = columns.map((column) => `<th scope="col">${t(column)}</th>`).join("");
  $("status").innerHTML = Object.entries(statuses).map(([key, label]) => `<option value="${key}">${t(label)}</option>`).join("");
  $("tabs").setAttribute("aria-label", t(words.filters));
  $("tabs").innerHTML = Object.entries(statuses)
    .map(([key, label]) => {
      const count = companies.filter((c) => key === "all" || c.status === key).length;
      return `<button type="button" data-status="${key}">${t(label)} <b>${count}</b></button>`;
    })
    .join("");
}

function row(company) {
  const t = (pair) => pair[locale];
  const label = (index) => `<span class="cell-label" aria-hidden="true">${t(columns[index])}</span>`;
  const badge = {
    active: ["enabled", ["مفعل", "Enabled"], "good", ["متصل", "Connected"]],
    setup: ["setup", ["تحتاج إعداد", "Needs setup"], "warn", ["غير متصل", "Not connected"]],
    inactive: ["", ["غير مفعل", "Disabled"], "", ["غير متصل", "Not connected"]],
  }[company.status];
  const list = features
    .map((feature, i) => `<li class="${company.has[i] ? "yes" : ""}">${icon(company.has[i] ? "yes" : "no")}<span>${t(feature)}<span class="hidden-text">: ${t(company.has[i] ? ["متاح", "included"] : ["غير متاح", "not included"])}</span></span></li>`)
    .join("");
  return `<tr>
    <td><div class="company"><span class="mark" style="background:${company.color}" aria-hidden="true">${company.mark}</span><div><b dir="ltr">${company.name[1]}</b><span dir="rtl" lang="ar">${company.name[0]}</span></div></div></td>
    <td>${label(1)}<div class="state"><span class="badge ${badge[0]}">${t(badge[1])}</span><span class="dot ${badge[2]}">${t(badge[3])}</span></div></td>
    <td>${label(2)}<ul class="features">${list}</ul></td>
    <td>${label(3)}<span class="updated dot ${company.fresh ? "good" : "warn"}">${t(company.age)}</span><br>${t(company.date)}</td>
    <td>${label(4)}<div class="row-actions">
      <button type="button" class="switch" role="switch" aria-checked="${company.on}" aria-label="${t(["تفعيل ", "Enable "])}${t(company.name)}" aria-describedby="action-note" disabled><span></span></button>
      <button type="button" class="more" aria-label="${t(["إجراءات ", "Actions for "])}${t(company.name)}" aria-describedby="action-note" disabled>⋮</button>
    </div></td>
  </tr>`;
}

function renderList() {
  const query = $("search").value.trim().toLocaleLowerCase();
  const visible = companies.filter(
    (company) => (filter === "all" || company.status === filter) && company.name.some((name) => name.toLocaleLowerCase().includes(query)),
  );
  $("rows").innerHTML = visible.map(row).join("");
  $("empty").hidden = visible.length > 0;
  $("result").textContent = words.results[locale] + visible.length;
  $("status").value = filter;
  for (const button of $("tabs").children) button.setAttribute("aria-pressed", String(button.dataset.status === filter));
}

$("search").addEventListener("input", renderList);
$("status").addEventListener("change", (event) => {
  filter = event.target.value;
  renderList();
});
$("tabs").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  filter = button.dataset.status;
  renderList();
});
$("language").addEventListener("click", () => {
  locale = 1 - locale;
  renderChrome();
  renderList();
});

renderChrome();
renderList();
