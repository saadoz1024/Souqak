import { realpathSync } from "node:fs";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

const copy = {
  ar: {
    title: "طلباتي", profile: "الملف الشخصي", home: "الرئيسية", store: "سوقك", language: "English",
    utility: "أكواد خصم · اتصل بنا · من نحن · عضويتنا · مول",
    search: "ابحث عن منتج أو علامة تجارية", categories: "جميع الفئات",
    menu: ["حسابي", "طريقة الدفع", "عنواني", "المساعدة والدعم", "تسجيل الخروج"],
    navigation: "وجهات الحساب الأخرى غير متاحة في المعاينة.",
    intro: "تابع حالة طلباتك ومواعيد التوصيل.",
    preview: "طلبات تجريبية للعرض فقط. إجراءات الطلب غير متاحة.",
    filter: "تصفية حسب الحالة",
    statuses: { all: "جميع الطلبات", confirmed: "مؤكد", packing: "قيد التغليف", shipped: "جارٍ التوصيل", completed: "مكتمل", cancelled: "ملغى", pending: "قيد الانتظار" },
    id: "رقم الطلب", expected: "التوصيل المتوقع", delivered: "تم التوصيل في",
    total: "الإجمالي", shipTo: "الشحن إلى", details: "عرض التفاصيل",
    cancel: "إلغاء الطلب", support: "اتصل بالمسؤول", driver: "اتصل بالسائق", review: "أضف تقييمًا",
    empty: "لا توجد طلبات بعد.", noMatches: "لا توجد طلبات بهذه الحالة.",
    products: ["حقيبة قماشية للاستخدام اليومي", "مصباح مكتب قابل للتعديل", "طقم أكواب خزفية", "منظّم مكتب خشبي"],
    merchants: ["متجر تجريبي للمنسوجات", "متجر تجريبي للإضاءة", "متجر تجريبي للأدوات المنزلية", "متجر تجريبي للمكتب"],
    cities: ["الرياض", "جدة", "الدمام", "الرياض"],
  },
  en: {
    title: "My orders", profile: "Profile", home: "Home", store: "Souqak", language: "العربية",
    utility: "Discount codes · Contact us · About us · Membership · Mall",
    search: "Search for a product or brand", categories: "All categories",
    menu: ["My account", "Payment method", "My address", "Help and support", "Sign out"],
    navigation: "Other account destinations are unavailable in the preview.",
    intro: "Track your order status and delivery dates.",
    preview: "Sample orders are read-only. Order actions are unavailable.",
    filter: "Filter by status",
    statuses: { all: "All orders", confirmed: "Confirmed", packing: "Packing", shipped: "Out for delivery", completed: "Completed", cancelled: "Cancelled", pending: "Pending" },
    id: "Order number", expected: "Expected delivery", delivered: "Delivered on",
    total: "Total", shipTo: "Shipping to", details: "View details",
    cancel: "Cancel order", support: "Contact support", driver: "Contact driver", review: "Leave a review",
    empty: "No orders yet.", noMatches: "No orders with this status.",
    products: ["Everyday canvas tote", "Adjustable desk lamp", "Ceramic cup set", "Wooden desk organizer"],
    merchants: ["Sample Textiles", "Sample Lighting", "Sample Homewares", "Sample Office"],
    cities: ["Riyadh", "Jeddah", "Dammam", "Riyadh"],
  },
};

const filters = ["all", "confirmed", "packing", "shipped", "completed", "cancelled"];
const orders = [
  { id: "DEMO-104", status: "pending", action: "cancel", date: "2026-12-27", total: 49 },
  { id: "DEMO-103", status: "packing", action: "support", date: "2026-12-25", total: 129 },
  { id: "DEMO-102", status: "completed", action: "review", date: "2026-12-19", total: 85 },
  { id: "DEMO-101", status: "shipped", action: "driver", date: "2026-12-22", total: 75 },
].map((order, index) => ({ ...order, index }));

function fixtureHref(lang, filter, empty) {
  return `/?lang=${lang}&amp;status=${filter}${empty ? "&amp;state=empty" : ""}`;
}

function orderCard(order, t, dateFormat, moneyFormat) {
  const { id, status, action, date, total, index } = order;
  return `<li>
    <article class="order" aria-labelledby="${id}">
      <header class="order-header">
        <span class="status ${status}">${t.statuses[status]}</span>
        <h2 id="${id}">${t.id} <bdi>#${id}</bdi></h2>
        <p>${status === "completed" ? t.delivered : t.expected} <time datetime="${date}">${dateFormat.format(new Date(date))}</time></p>
      </header>
      <div class="order-item">
        <span class="parcel" aria-hidden="true"></span>
        <div>
          <p class="merchant">${t.merchants[index]}</p>
          <p class="product">${t.products[index]}</p>
          <dl class="total"><dt>${t.total}</dt><dd><bdi>${moneyFormat.format(total)}</bdi></dd></dl>
        </div>
      </div>
      <footer class="order-footer">
        <p>${t.shipTo} · ${t.cities[index]}</p>
        <div class="actions">
          <button disabled aria-describedby="preview-scope">${t.details}</button>
          <button disabled aria-describedby="preview-scope">${t[action]}</button>
        </div>
      </footer>
    </article>
  </li>`;
}

function presentation(lang, filter, empty) {
  const t = copy[lang];
  const alternate = lang === "ar" ? "en" : "ar";
  const locale = lang === "ar" ? "ar-SA" : "en-SA";
  const dateFormat = new Intl.DateTimeFormat(locale, { calendar: "gregory", dateStyle: "medium", timeZone: "UTC" });
  const moneyFormat = new Intl.NumberFormat(locale, { style: "currency", currency: "SAR" });
  const rows = empty ? [] : orders.filter(order => filter === "all" || filter === order.status);
  return `<!doctype html>
<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" href="data:,">
  <title>${t.title} · ${t.store}</title>
  <style>
    :root { color: #1f242e; background: white; font: 16px/1.5 Arial, sans-serif; --line: #e1e4eb; --quiet: #50586a; --subtle: #f1f3f7; --surface: #f9fafc; --accent: #7444a4; --selected: #efe8f6; }
    :root:lang(ar) { font-family: Tahoma, Arial, sans-serif; }
    * { box-sizing: border-box; }
    body, h1, h2, p, dl, dd, ul { margin: 0; }
    h1, h2 { font-size: 1.25rem; }
    a { color: var(--accent); }
    a:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
    button, input { font: inherit; min-height: 44px; border: 1px solid var(--line); border-radius: 8px; color: var(--quiet); background: var(--surface); }
    button:disabled, input:disabled { opacity: 1; }
    button { padding: 8px 14px; }
    input::placeholder { color: var(--quiet); opacity: 1; }
    .storefront { border-bottom: 1px solid var(--line); }
    .utility, .store-row, .shell { max-width: 1440px; margin-inline: auto; padding-inline: clamp(16px, 3.34vw, 48px); }
    .utility, .store-row { display: flex; gap: 16px; align-items: center; justify-content: space-between; }
    .utility { min-height: 60px; border-bottom: 1px solid var(--line); color: var(--quiet); }
    .utility a { display: inline-flex; align-items: center; min-height: 44px; min-width: 44px; }
    .store-row { min-height: 100px; }
    .wordmark { font-weight: 800; font-size: 1.75rem; color: var(--accent); }
    .search { display: flex; width: min(100%, 840px); min-width: 0; }
    .search button { flex: none; }
    .search input { width: 100%; min-width: 0; padding-inline: 12px; }
    .breadcrumbs { display: flex; align-items: center; gap: 10px; min-height: 100px; color: var(--quiet); }
    .breadcrumbs strong { color: var(--accent); }
    .layout { display: grid; grid-template-columns: minmax(164px, 240px) minmax(0, 1fr); gap: 24px; padding-bottom: 48px; }
    .order-list { grid-column: -2 / -1; grid-row: 1; }
    .sidebar h2 { margin-bottom: 20px; }
    .sidebar ul, .filters, .orders { padding: 0; list-style: none; }
    .sidebar li + li { margin-top: 8px; }
    .sidebar button, .current { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 48px; padding-inline: 12px; text-align: start; }
    .sidebar button { border-color: transparent; background: white; }
    .current { background: var(--subtle); border-radius: 8px; font-weight: 700; }
    .count { padding-inline: 7px; border-radius: 16px; background: var(--selected); color: #542c7c; font-size: .8rem; }
    .sidebar small { display: block; margin: 12px; color: var(--quiet); }
    .list-header { padding: 22px 24px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }
    .list-header p { margin-top: 6px; color: var(--quiet); }
    .filters { display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 12px 0; border-bottom: 1px solid var(--line); }
    .filters a { display: flex; align-items: center; justify-content: center; min-height: 44px; padding-inline: 10px; border-bottom: 3px solid transparent; color: var(--quiet); text-decoration: none; }
    .filters a[aria-current] { border-color: var(--accent); font-weight: 700; color: #542c7c; }
    .scope, .empty { margin-block: 12px; color: var(--quiet); }
    .scope { font-size: .875rem; }
    .orders { display: grid; gap: 16px; }
    .order { border: 1px solid var(--line); border-radius: 12px; }
    .order-header, .order-item, .order-footer { padding: 16px; }
    .order-header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; min-height: 76px; border-radius: 11px 11px 0 0; background: var(--surface); }
    .order-header h2 { font-size: 1rem; }
    .order-header p { margin-inline-start: auto; color: var(--quiet); font-size: .9rem; }
    .status { display: inline-block; padding: 4px 10px; border-radius: 6px; color: #542c7c; background: var(--selected); font-size: .875rem; font-weight: 700; }
    .status.pending { color: #754800; background: #fff2d7; }
    .status.completed { color: #195834; background: #e7f4ec; }
    .order-item { display: flex; align-items: center; gap: 16px; min-height: 128px; border-block: 1px solid var(--line); overflow-wrap: anywhere; }
    .parcel { display: grid; place-items: center; flex: 0 0 64px; height: 64px; border-radius: 8px; background: var(--subtle); }
    .parcel::before { content: ""; width: 23px; height: 19px; border: 2px solid #776b85; border-top: 5px double #776b85; border-radius: 3px; }
    .merchant { color: var(--quiet); font-size: .875rem; }
    .product { font-weight: 700; }
    .total { display: flex; gap: 8px; margin-top: 6px; }
    .total dd { font-weight: 700; }
    .order-footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; }
    .order-footer p { color: var(--quiet); font-size: .9rem; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .actions button:first-child { background: var(--selected); color: #542c7c; }
    @media (max-width: 820px) {
      .layout { grid-template-columns: minmax(0, 1fr); }
      .sidebar { grid-row: 2; }
      .breadcrumbs { min-height: 64px; }
    }
    @media (max-width: 540px) {
      .utility { min-height: 44px; }
      .utility span, .search button { display: none; }
      .store-row { gap: 8px; min-height: 68px; }
      .wordmark { font-size: 1.25rem; }
      .list-header { padding: 16px; }
      .filters { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 2px; }
      .filters a { padding-inline: 4px; text-align: center; font-size: .875rem; }
      .order-header p { flex-basis: 100%; margin-inline-start: 0; }
      .order-header, .order-item, .order-footer { padding: 12px; }
      .order-item { min-height: 0; }
    }
  </style>
</head>
<body>
  <header class="storefront">
    <div class="utility">
      <span>${t.utility}</span>
      <a id="language" lang="${alternate}" hreflang="${alternate}" href="${fixtureHref(alternate, filter, empty)}">${t.language}</a>
    </div>
    <div class="store-row">
      <span class="wordmark">${t.store}</span>
      <div class="search">
        <button disabled>${t.categories}</button>
        <input type="search" aria-label="${t.search}" placeholder="${t.search}" disabled>
      </div>
    </div>
  </header>
  <main class="shell">
    <div class="breadcrumbs">
      <span>${t.home}</span><span aria-hidden="true">/</span><strong>${t.profile}</strong>
    </div>
    <div class="layout">
      <section aria-labelledby="orders-title" class="order-list">
        <header class="list-header">
          <h1 id="orders-title">${t.title}</h1>
          <p>${t.intro}</p>
        </header>
        <nav aria-label="${t.filter}">
          <ul class="filters">${filters.map(key => `<li><a href="${fixtureHref(lang, key, empty)}"${key === filter ? ' aria-current="page"' : ""}>${t.statuses[key]}</a></li>`).join("")}</ul>
        </nav>
        <p class="scope" id="preview-scope">${t.preview}</p>
        ${rows.length ? `<ul class="orders">${rows.map(row => orderCard(row, t, dateFormat, moneyFormat)).join("")}</ul>` : `<p class="empty">${empty ? t.empty : t.noMatches}</p>`}
      </section>
      <aside class="sidebar" aria-labelledby="profile-menu">
        <h2 id="profile-menu">${t.profile}</h2>
        <ul>
          <li><button disabled aria-describedby="navigation-status">${t.menu[0]}</button></li>
          <li class="current" aria-current="page">${t.title} <span class="count">${new Intl.NumberFormat(locale).format(empty ? 0 : orders.length)}</span></li>
          ${t.menu.slice(1).map(item => `<li><button disabled aria-describedby="navigation-status">${item}</button></li>`).join("")}
        </ul>
        <small id="navigation-status">${t.navigation}</small>
      </aside>
    </div>
  </main>
</body>
</html>`;
}

const server = createServer((request, response) => {
  const host = `127.0.0.1:${server.address().port}`;
  const [path, query] = (request.url ?? "").split("?", 2);
  response.setHeader("Cache-Control", "private, no-store");
  if (request.headers.host !== host || request.method !== "GET" || path !== "/") {
    response.writeHead(404).end();
    return;
  }

  const params = new URLSearchParams(query);
  const lang = params.get("lang") === "en" ? "en" : "ar";
  const status = params.get("status");
  const filter = filters.includes(status) ? status : "all";
  response.writeHead(200, {
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
    "Content-Type": "text/html; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  }).end(presentation(lang, filter, params.get("state") === "empty"));
});

// Listen only when run directly, so importing the fixture opens no port.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  server.listen(0, "127.0.0.1", () => {
    console.log(`http://127.0.0.1:${server.address().port}/`);
  });
}
