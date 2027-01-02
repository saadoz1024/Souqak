(() => {
  "use strict";

  const english = new URLSearchParams(location.search).get("lang") === "en";
  const text = (ar, en) => (english ? en : ar);
  const unavailable = text(
    "غير متاح في المعاينة",
    "Unavailable in this preview",
  );
  const title = text(
    "المنتجات الرقمية والخدمات",
    "Digital products and services",
  );
  const viewAll = text("عرض الكل", "View all");
  const icon = (symbol) =>
    `<span class="mark" aria-hidden="true">${symbol}</span>`;
  const bidi = (value) => `<bdi>${value}</bdi>`;
  const money = (value) => bidi(text(`${value} ر.س`, `SAR ${value}`));
  const badge = (label, warning) =>
    `<span class="pill ${warning ? "warning" : ""}">${label}</span>`;

  document.documentElement.lang = english ? "en" : "ar";
  document.documentElement.dir = english ? "ltr" : "rtl";
  document.title = title;

  const metrics = [
    [text("إجمالي الطلبات", "Total orders"), bidi("2,458"), "▤"],
    [
      text("نسبة نجاح الطلبات", "Order success rate"),
      bidi("98.7%"),
      "✓",
      "tall",
    ],
    [
      text("متوسط وقت التسليم", "Average delivery time"),
      text("2.4 دقيقة", "2.4 min"),
      "◷",
      "tall",
    ],
    [
      text("المنتجات الرقمية النشطة", "Active digital products"),
      bidi("156"),
      "◇",
    ],
  ];
  const quickActions = [
    [
      text("خدمة رقمية عبر API", "Digital service via API"),
      text(
        "ربط مزودي الخدمة وتنفيذ الطلبات عبر API",
        "Connect service providers and fulfill orders through an API.",
      ),
      "⌘",
    ],
    [
      text("شحن رصيد وباقات", "Top-ups and bundles"),
      text(
        "خدمات شحن الرصيد وباقات الإنترنت",
        "Offer balance top-ups and internet bundles.",
      ),
      "ϟ",
    ],
    [
      text("منتج رقمي (أكواد)", "Digital product (codes)"),
      text("بيع أكواد متجر نجم للألعاب", "Sell codes for Nova Games."),
      "▧",
    ],
  ];
  const products = [
    [text("اشتراك مدار", "Orbit subscription"), "164", "14,000.00", "◉"],
    [text("باقة سحاب 30 يومًا", "Cloud 30-day bundle"), "151", "12,410.00", "≈"],
    [text("شحن رصيد أفق", "Horizon top-up"), "123", "8,520.00", "ϟ"],
    [text("بطاقة نجم للألعاب", "Nova Games card"), "104", "7,900.00", "◇"],
    [text("اشتراك مدار بلس", "Orbit Plus subscription"), "92", "6,100.00", "◉"],
  ];
  const orders = [
    [
      "#710142",
      3,
      text("عميل تجريبي أ", "Sample buyer A"),
      "50.00",
      false,
      text("3 ديسمبر 2024", "3 Dec 2024"),
    ],
    [
      "#710139",
      2,
      text("عميل تجريبي ب", "Sample buyer B"),
      "25.00",
      true,
      text("18 نوفمبر 2024", "18 Nov 2024"),
    ],
    [
      "#710125",
      0,
      text("عميل تجريبي ج", "Sample buyer C"),
      "70.00",
      false,
      text("15 نوفمبر 2024", "15 Nov 2024"),
    ],
    [
      "#710113",
      1,
      text("عميل تجريبي د", "Sample buyer D"),
      "35.00",
      false,
      text("27 أكتوبر 2024", "27 Oct 2024"),
    ],
  ];
  const providers = [
    [text("مسار للدفع", "Circuit Pay"), "57.3%", "365", false],
    [text("مركز أفق للشحن", "Horizon Recharge"), "37.3%", "270", false],
    [text("واجهة وصلة للشحن", "Relay Top-up API"), "77.3%", "260", false],
    [text("نبض للدفع", "Pulse Pay"), "87.3%", "255", true],
  ];
  const navigation = [
    [text("الرئيسية", "Home"), "⌂"],
    [text("الطلبات", "Orders"), "▤"],
    [text("المنتجات", "Products"), "◇"],
    [text("الموردين", "Suppliers"), "♧"],
    [text("الاستثمار", "Investment"), "↗"],
    [text("المصانع", "Factories"), "▥"],
    [text("المنتجات الرقمية", "Digital products"), "▧"],
    [text("الفئات والسمات", "Categories and attributes"), "▦"],
    [text("العملاء", "Customers"), "♙"],
    [text("المدفوعات", "Payments"), "▣"],
    [text("شراء من متاجر أخرى", "Buy from other stores"), "▱"],
    [text("إعدادات المتجر", "Store settings"), "⚙"],
  ];
  const links = [
    text("مول", "Mall"),
    text("عضويتنا", "Membership"),
    text("من نحن", "About"),
    text("اتصل بنا", "Contact"),
    text("أكواد خصم", "Discount codes"),
  ];

  const button = (classes, label) =>
    `<button type="button" class="${classes}" disabled aria-describedby="availability">${label}</button>`;
  const table = (label, headings, rows) => `
    <table aria-labelledby="${label}" role="table">
      <thead role="rowgroup"><tr role="row">${headings.map((heading) => `<th scope="col" role="columnheader">${heading}</th>`).join("")}</tr></thead>
      <tbody role="rowgroup">
        ${rows
          .map(
            (row) =>
              `<tr role="row">${row
                .map(
                  (value, i) => `
          <td role="cell"><span class="cell-label" aria-hidden="true">${headings[i]}</span><span>${value}</span></td>`,
                )
                .join("")}</tr>`,
          )
          .join("")}
      </tbody>
    </table>`;
  const orderHeadings = [
    text("رقم الطلب", "Order number"),
    text("المنتج", "Product"),
    text("العميل", "Customer"),
    text("المبلغ", "Amount"),
    text("الحالة", "Status"),
    text("التاريخ", "Date"),
  ];
  const providerHeadings = [
    text("المزود", "Provider"),
    text("الحالة", "Status"),
    text("نسبة النجاح", "Success rate"),
    text("وقت الاستجابة", "Response time"),
    text("الإجراءات", "Actions"),
  ];

  document.getElementById("screen").innerHTML = `
    <header>
      <div class="top">
        <ul aria-label="${text("روابط المتجر", "Store links")}">${links.map((link) => `<li aria-disabled="true">${link}</li>`).join("")}</ul>
        <a class="language" href="?lang=${english ? "ar" : "en"}" lang="${english ? "ar" : "en"}">${text("EN", "العربية")}</a>
      </div>
      <div class="store">
        <span class="brand">${text("سوقك", "Souqak")}</span>
        <span class="category" aria-disabled="true">${text("جميع الفئات", "All categories")} <span aria-hidden="true">⌄</span></span>
        <span class="search muted" aria-disabled="true"><span aria-hidden="true">⌕</span> ${text("ابحث عن منتج أو علامة تجارية هنا", "Search for a product or brand")}</span>
        <div class="tools" role="group" aria-disabled="true" aria-label="${text("أدوات المتجر", "Store tools")}"><span aria-hidden="true">♡ 0</span><span aria-hidden="true">▱ 0</span></div>
      </div>
    </header>
    <div class="workspace">
      <aside class="sidebar" aria-labelledby="dashboard-title">
        <h2 id="dashboard-title">${text("لوحة التحكم", "Dashboard")}</h2>
        <ul>${navigation
          .map(
            ([label, symbol], i) => `
          <li ${i === 6 ? 'aria-current="page"' : 'aria-disabled="true"'}><span aria-hidden="true">${symbol}</span>${label}${i === 1 ? " <bdi>8</bdi>" : ""}</li>`,
          )
          .join("")}</ul>
        <span class="logout muted" aria-disabled="true">${text("تسجيل الخروج", "Sign out")}</span>
      </aside>
      <main>
        <header class="heading">
          <div>
            <h1>${title}</h1>
            <p class="muted">${text("إدارة الأكواد والاشتراكات وشحن الرصيد من مكان واحد", "Manage codes, subscriptions, and top-ups in one place.")}</p>
          </div>
          <div>
            ${button("sell", `<span aria-hidden="true">⊞</span> ${text("بيع خدمة رقمية", "Sell a digital service")} <span aria-hidden="true">⌄</span>`)}
            <p class="muted action-note" id="availability">${text("إجراءات البيع والتنفيذ والتنقل غير متاحة في هذه المعاينة.", "Selling, fulfillment, and dashboard navigation are unavailable in this preview.")}</p>
          </div>
        </header>

        <ul class="metrics" aria-label="${text("ملخص المنتجات الرقمية", "Digital products summary")}">
          ${metrics.map(([label, value, symbol, size]) => `<li class="metric ${size ?? ""}">${icon(symbol)}<div><span class="muted">${label}</span><b>${value}</b></div></li>`).join("")}
        </ul>

        <section class="panel" aria-labelledby="quick-title">
          <div class="panel-heading"><h2 id="quick-title">${text("إجراءات سريعة", "Quick actions")}</h2></div>
          <ul class="quick">${quickActions.map(([label, description, symbol]) => `<li>${button("", `${icon(symbol)}<span><strong>${label}</strong><small>${description}</small></span><span aria-hidden="true">↗</span>`)}</li>`).join("")}</ul>
        </section>

        <section class="orders" aria-labelledby="orders-title">
          <div class="panel-heading">
            <div><h2 id="orders-title">${text("أحدث الطلبات", "Recent orders")}</h2><p class="muted">${text("أحدث عمليات تحويل الأرباح", "Latest earnings transfers")}</p></div>
            ${button("view", viewAll)}
          </div>
          <div class="table-wrap">
            ${table(
              "orders-title",
              orderHeadings,
              orders.map(([id, product, customer, amount, pending, date]) => [
                bidi(id),
                products[product][0],
                customer,
                money(amount),
                badge(
                  pending
                    ? text("قيد التحويل", "Transfer pending")
                    : text("تم التسليم", "Delivered"),
                  pending,
                ),
                date,
              ]),
            )}
          </div>
        </section>

        <section class="panel" aria-labelledby="products-title">
          <div class="panel-heading"><h2 id="products-title">${text("المنتجات الأكثر مبيعًا", "Best-selling products")}</h2></div>
          <ul class="products">${products
            .map(
              ([name, sales, total, symbol]) => `<li>
            ${icon(symbol)}<h3>${name}</h3>
            <dl><div><dt>${text("مبيعات", "Sales")}</dt><dd>${bidi(sales)}</dd></div><div><dt>${text("إجمالي", "Total")}</dt><dd>${money(total)}</dd></div></dl>
          </li>`,
            )
            .join("")}</ul>
        </section>

        <section class="panel providers" aria-labelledby="providers-title">
          <div class="panel-heading"><h2 id="providers-title">${text("حالة المزودين", "Provider status")}</h2>${button("view", viewAll)}</div>
          ${table(
            "providers-title",
            providerHeadings,
            providers.map(([name, success, response, warning]) => [
              name,
              badge(
                warning ? text("تحذير", "Warning") : text("متصل", "Connected"),
                warning,
              ),
              bidi(success),
              bidi(text(`${response} مللي ثانية`, `${response} ms`)),
              `<button class="more" type="button" disabled aria-label="${text("إجراءات", "Actions for")} ${name} (${unavailable})">⋮</button>`,
            ]),
          )}
        </section>
      </main>
    </div>`;
})();
