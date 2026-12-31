import { createServer } from "node:http";

const copy = {
  ar: {
    title: "طلباتي", profile: "الملف الشخصي", home: "الرئيسية", store: "سوقك", language: "English",
    utility: "أكواد خصم · اتصل بنا · من نحن · عضويتنا · مول",
    search: "ابحث عن منتج أو علامة تجارية", categories: "جميع الفئات",
    menu: ["حسابي", "طريقة الدفع", "عنواني", "المساعدة والدعم", "تسجيل الخروج"],
    statuses: { packing: "قيد التغليف", shipped: "جارٍ التوصيل", completed: "مكتمل", pending: "في انتظار التأكيد" },
    id: "رقم الطلب", expected: "التوصيل المتوقع",
    cancel: "إلغاء الطلب", driver: "اتصل بالسائق",
    products: ["حقيبة قماشية للاستخدام اليومي", "مصباح مكتب قابل للتعديل", "طقم أكواب خزفية", "منظّم مكتب خشبي"],
    merchants: ["متجر تجريبي للمنسوجات", "متجر تجريبي للإضاءة", "متجر تجريبي للأدوات المنزلية", "متجر تجريبي للمكتب"],
    cities: ["الرياض", "جدة", "الدمام", "الرياض"],
  },
  en: {
    title: "My orders", profile: "Profile", home: "Home", store: "Souqak", language: "العربية",
    utility: "Discount codes · Contact us · About us · Membership · Mall",
    search: "Search for a product or brand", categories: "All categories",
    menu: ["My account", "Payment method", "My address", "Help and support", "Sign out"],
    statuses: { packing: "Packing", shipped: "Out for delivery", completed: "Completed", pending: "Awaiting confirmation" },
    id: "Order number", expected: "Expected delivery",
    cancel: "Cancel order", driver: "Call driver",
    products: ["Everyday canvas tote", "Adjustable desk lamp", "Ceramic cup set", "Wooden desk organizer"],
    merchants: ["Sample Textiles", "Sample Lighting", "Sample Homewares", "Sample Office"],
    cities: ["Riyadh", "Jeddah", "Dammam", "Riyadh"],
  },
};

const detail = {
  en: {
    title: "Order details", completed: "Completed order view", switchLabel: "Fixture view switch",
    unavailable: "Order actions and account destinations are unavailable in this sample.",
    about: "About the order", current: "Current status", placed: "Order placed",
    progress: "Order progress", items: "Order items", quantity: "Quantity", summary: "Order summary",
    subtotal: "Subtotal", savings: "Savings", shipping: "Shipping", free: "Free", discount: "Discount", discountApplied: "Applied",
    taxes: "Taxes", taxNote: "Shown at checkout", estimate: "Estimated total", payment: "Payment method",
    card: "Sample card", address: "Shipping address", recipient: "Sample recipient",
    chat: "Chat with store", cancelNote: "Orders can be cancelled before the seller confirms.",
    shipment: "Your order has shipped.", shipmentNote: "Check that the items arrived as ordered before confirming receipt.",
    receipt: "Order received", driver: "Driver", driverName: "Sample driver", driverChat: "Chat with driver",
    variants: ["Natural · Medium", "Silver · Adjustable", "Blue · Two pieces", "Light wood"],
  },
  ar: {
    title: "تفاصيل الطلب", completed: "عرض الطلب المكتمل", switchLabel: "تبديل العرض التجريبي",
    unavailable: "الإجراءات ووجهات الحساب غير متاحة في هذا العرض التجريبي.",
    about: "حول الطلب", current: "الحالة الحالية", placed: "تاريخ الطلب",
    progress: "مراحل الطلب", items: "عناصر الطلب", quantity: "الكمية", summary: "ملخص الطلب",
    subtotal: "المجموع الفرعي", savings: "التوفير", shipping: "الشحن", free: "مجاني", discount: "الخصم", discountApplied: "مطبّق",
    taxes: "الضرائب", taxNote: "تُعرض عند الدفع", estimate: "الإجمالي المقدر", payment: "طريقة الدفع",
    card: "بطاقة تجريبية", address: "عنوان الشحن", recipient: "مستلم تجريبي",
    chat: "الدردشة مع المتجر", cancelNote: "يمكن إلغاء الطلب قبل تأكيد البائع.",
    shipment: "تم شحن طلبك.", shipmentNote: "تحقق من وصول العناصر كما طلبت قبل تأكيد الاستلام.",
    receipt: "تم استلام الطلب", driver: "السائق", driverName: "سائق تجريبي", driverChat: "دردش مع السائق",
    variants: ["طبيعي · متوسط", "فضي · قابل للتعديل", "أزرق · قطعتان", "خشب فاتح"],
  },
};

function href(lang, state) {
  return `/?lang=${lang}&amp;state=${state}`;
}

function unavailable(label) {
  return `<button disabled aria-describedby="scope">${label}</button>`;
}

function row(label, value, className = "") {
  return `<div class="${className}"><dt>${label}</dt><dd>${value}</dd></div>`;
}

function panel(id, title, body, className = "") {
  return `<section class="panel ${className}" aria-labelledby="${id}"><h2 id="${id}">${title}</h2>${body}</section>`;
}

function render(lang, state) {
  const t = copy[lang];
  const d = detail[lang];
  const completed = state === "completed";
  const alternate = lang === "ar" ? "en" : "ar";
  const locale = lang === "ar" ? "ar-SA" : "en-SA";
  const number = new Intl.NumberFormat(locale);
  const currency = new Intl.NumberFormat(locale, { style: "currency", currency: "SAR" });
  const calendar = new Intl.DateTimeFormat(locale, { calendar: "gregory", dateStyle: "medium", timeZone: "UTC" });
  const money = amount => `<bdi>${currency.format(amount)}</bdi>`;
  const date = iso => `<time datetime="${iso}">${calendar.format(new Date(iso))}</time>`;
  const items = completed ? [[1, 85]] : [[0, 18], [2, 24], [3, 12]];
  const subtotal = items.reduce((sum, [, price]) => sum + price, 0);
  const savings = completed ? 0 : 5;
  const parcel = '<span class="parcel" aria-hidden="true"></span>';
  const stages = ["pending", "packing", "shipped", "completed"];
  const progress = `<ol class="progress" aria-label="${d.progress}">${stages.map((stage, index) =>
    `<li${index === 0 ? ' aria-current="step"' : ""}>${t.statuses[stage]}</li>`).join("")}</ol>`;

  return `<!doctype html>
<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" href="data:,">
  <title>${d.title} · ${t.store}</title>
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
    input::placeholder { color: var(--quiet); }
    button { padding: 8px 14px; }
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
    .layout { display: grid; grid-template-columns: minmax(164px, 240px) minmax(0, 2fr) minmax(0, 1.03fr); gap: 16px; padding-bottom: 48px; }

    .sidebar h2 { margin-bottom: 20px; }
    .sidebar ul { padding: 0; list-style: none; }
    .sidebar li + li { margin-top: 8px; }
    .sidebar button, .current { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 48px; padding-inline: 12px; text-align: start; }
    .sidebar button { border-color: transparent; background: white; }
    .current { background: var(--subtle); border-radius: 8px; font-weight: 700; }
    .parcel { display: grid; place-items: center; flex: 0 0 64px; height: 64px; border-radius: 8px; background: var(--subtle); }
    .parcel::before { content: ""; width: 23px; height: 19px; border: 2px solid #776b85; border-top: 5px double #776b85; border-radius: 3px; }
    .heading { grid-column: 2 / -1; grid-row: 1; }
    .heading h1 { font-size: 1.5rem; }
    .primary, .supporting { display: grid; align-content: start; gap: 16px; min-width: 0; grid-row: 2; }
    .primary { grid-column: 2; }
    .supporting { grid-column: 3; }
    .sidebar { grid-column: 1; grid-row: 2; }
    .panel { min-width: 0; padding: 16px; border: 1px solid var(--line); border-radius: 12px; overflow-wrap: anywhere; }
    .primary .panel { padding: 24px; }
    .panel h2 { margin-bottom: 12px; }
    .switch { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; }
    .switch a { display: inline-flex; align-items: center; min-width: 44px; min-height: 44px; padding-inline: 8px; color: #542c7c; }
    .switch a[aria-current] { font-weight: 700; border-radius: 6px; background: var(--selected); }
    .scope, .muted, .switch span { color: var(--quiet); font-size: .875rem; }
    .progress { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); padding: 0 0 24px; margin: 0 0 24px; border-bottom: 1px solid var(--line); list-style: none; text-align: center; color: var(--quiet); font-size: .875rem; }
    .progress li { position: relative; padding: 18px 4px 0; }
    .progress li::before { content: ""; position: absolute; inset: 0 0 auto; height: 10px; background: #e9ebf0; }
    .progress li:first-child::before { border-start-start-radius: 8px; border-end-start-radius: 8px; }
    .progress li:last-child::before { border-start-end-radius: 8px; border-end-end-radius: 8px; }
    .progress li::after { content: ""; position: absolute; inset-block-start: 2px; inset-inline-start: calc(50% - 3px); width: 6px; height: 6px; border-radius: 50%; background: white; }
    .progress li[aria-current] { color: #1f242e; font-weight: 700; }
    .progress li[aria-current]::after { background: #1f242e; }
    .merchant { margin-bottom: 8px; font-weight: 700; }
    .items { padding: 0; list-style: none; }
    .item, .identity { display: flex; align-items: center; gap: 12px; min-width: 0; }
    .item { min-height: 124px; padding-block: 12px; }
    .item + .item { border-top: 1px solid var(--line); }
    .identity .parcel { flex-basis: 48px; height: 48px; }
    .shipment .parcel { width: 80px; height: 80px; margin-bottom: 12px; background: #e7f4ec; }
    .shipment .parcel::before { border-color: #195834; }
    .rows { display: grid; gap: 10px; }
    .rows div { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 4px 12px; }
    .rows dt { color: var(--quiet); }
    .total { padding-top: 12px; border-top: 1px solid var(--line); font-weight: 700; }
    .metadata, .discount { padding: 10px; border-radius: 8px; background: var(--surface); }
    .metadata { margin-top: 12px; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
    .actions button { flex: 1 1 auto; }
    .stacked button { flex-basis: 100%; }
    .cancel-note { margin-top: 8px; }
    @media (max-width: 1020px) {
      .layout { grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); }
      .heading { grid-column: 1 / -1; }
      .primary { grid-column: 1; }
      .supporting { grid-column: 2; }
      .sidebar { grid-row: 3; }
    }
    @media (max-width: 700px) {
      .layout { grid-template-columns: minmax(0, 1fr); }
      .supporting { grid-column: 1; grid-row: 3; }
      .sidebar { grid-row: 4; }
      .breadcrumbs { min-height: 60px; flex-wrap: wrap; }
      .primary .panel { padding: 16px; }
    }
    @media (max-width: 540px) {
      .utility { min-height: 44px; }
      .utility span, .search button { display: none; }
      .store-row { gap: 8px; min-height: 68px; }
      .wordmark { font-size: 1.25rem; }
      .progress { font-size: .75rem; }
      .progress li { padding-inline: 2px; }
    }
  </style>
</head>
<body>
  <header class="storefront">
    <div class="utility">
      <span>${t.utility}</span>
      <a id="language" lang="${alternate}" hreflang="${alternate}" href="${href(alternate, state)}">${t.language}</a>
    </div>
    <div class="store-row">
      <span class="wordmark">${t.store}</span>
      <div class="search">
        ${unavailable(t.categories)}
        <input type="search" aria-label="${t.search}" placeholder="${t.search}" aria-describedby="scope" disabled>
      </div>
    </div>
  </header>
  <main class="shell">
    <div class="breadcrumbs">
      <span>${t.home}</span><span aria-hidden="true">/</span><span>${t.profile}</span><span aria-hidden="true">/</span><strong>${d.title}</strong>
    </div>
    <div class="layout">
      <header class="heading">
        <h1>${d.title}</h1>
        <nav class="switch" aria-labelledby="switch-label">
          <span id="switch-label">${d.switchLabel}</span>
          <a href="${href(lang, "detail")}"${completed ? "" : ' aria-current="page"'}>${d.title}</a>
          <a href="${href(lang, "completed")}"${completed ? ' aria-current="page"' : ""}>${d.completed}</a>
        </nav>
        <p id="scope" class="scope">${d.unavailable}</p>
      </header>
      <div class="primary">
        <section class="panel" aria-labelledby="items-heading">
          ${progress}
          <h2 id="items-heading">${d.items}${completed ? ` (${number.format(items.length)})` : ""}</h2>
          <p class="merchant">${t.merchants[2]}</p>
          <ul class="items">${items.map(([index, price]) => `<li class="item">
            ${parcel}<div><strong>${t.products[index]}</strong><p class="muted">${d.variants[index]}</p>
            <p>${d.quantity} ${number.format(1)} · ${money(price)}</p></div>
          </li>`).join("")}</ul>
        </section>
        ${panel("summary-heading", d.summary, `<dl class="rows">
          ${row(`${d.subtotal} (${number.format(items.length)})`, money(subtotal))}
          ${completed ? "" : row(d.savings, money(-savings))}
          ${row(d.shipping, d.free)}
          ${completed ? "" : row(d.taxes, d.taxNote) + row(d.discount, d.discountApplied, "discount")}
          ${row(d.estimate, money(subtotal - savings), "total")}
        </dl>`)}
      </div>
      <div class="supporting">
        ${completed ? `<section class="panel shipment" aria-labelledby="shipment-heading">
          ${parcel}<h2 id="shipment-heading">${d.shipment}</h2><p class="muted">${d.shipmentNote}</p>
          <div class="actions">${unavailable(d.receipt)}</div>
        </section>` : ""}
        ${panel("about-heading", d.about, `
          <div class="identity">${parcel}<div><p>${t.id} <bdi>#DEMO-${completed ? "D02" : "D01"}</bdi></p>
            <p class="muted">${t.expected} ${date(completed ? "2026-12-19" : "2026-12-27")}</p></div></div>
          <dl class="rows metadata">${row(d.current, t.statuses.pending)}${row(d.placed, date(completed ? "2026-12-15" : "2026-12-21"))}</dl>
          <div class="actions stacked">${unavailable(d.chat)}${completed ? "" : unavailable(t.cancel)}</div>
          ${completed ? "" : `<p class="muted cancel-note">${d.cancelNote}</p>`}`)}
        ${panel("payment-heading", d.payment, `<div class="identity">${parcel}<p>${d.card}</p></div>`)}
        ${panel("address-heading", d.address, `<div class="identity">${parcel}
          <div><strong>${d.recipient}</strong><p class="muted">${t.cities[0]}</p></div></div>`)}
        ${completed ? panel("driver-heading", d.driver, `<div class="identity">${parcel}<p>${d.driverName}</p></div>
          <div class="actions">${unavailable(d.driverChat)}${unavailable(t.driver)}</div>`, "driver") : ""}
      </div>
      <aside class="sidebar" aria-labelledby="profile-heading">
        <h2 id="profile-heading">${t.profile}</h2>
        <ul>
          <li>${unavailable(t.menu[0])}</li>
          <li class="current">${t.title}</li>
          ${t.menu.slice(1).map(label => `<li>${unavailable(label)}</li>`).join("")}
        </ul>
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
  const state = params.get("state") === "completed" ? "completed" : "detail";
  response.writeHead(200, {
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
    "Content-Type": "text/html; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  }).end(render(lang, state));
});

server.listen(0, "127.0.0.1", () => {
  console.log(`http://127.0.0.1:${server.address().port}/`);
});
