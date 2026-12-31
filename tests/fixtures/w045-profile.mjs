import { createServer } from "node:http";

const copy = {
  ar: {
    account: "حسابي", profile: "الملف الشخصي", home: "الرئيسية", language: "English",
    intro: "قم بتحرير أو إكمال معلومات حسابك، بما في ذلك أمان بياناتك.",
    name: "عميل تجريبي", initials: "عت", joined: "منذ سبتمبر 2020",
    photo: "تغيير الصورة", paid: "إجمالي المدفوعات", purchases: "المنتجات المشتراة",
    amount: "١٢٥٫٠٠ ر.س.", quantity: "٣ منتجات", forgot: "نسيت كلمة المرور؟",
    recovery: "لا تقلق، يمكنك إنشاء كلمة مرور جديدة لحسابك.",
    resetPassword: "إعادة تعيين كلمة المرور", unavailable: "هذا الإجراء غير متاح في المعاينة.",
    navigationUnavailable: "وجهات الحساب الأخرى غير متاحة في المعاينة.",
    editUnavailable: "بيانات تجريبية للعرض فقط.", fullName: "الاسم الكامل",
    phone: "رقم الهاتف", phoneExample: "أدخل رقمك", country: "الدولة/المنطقة",
    countryValue: "السعودية", preferredLanguage: "اللغة المفضلة", preferredValue: "العربية",
    birthday: "تاريخ الميلاد", date: ["اليوم", "الشهر", "السنة"], dateValues: ["١٨", "سبتمبر", "٢٠٠٠"],
    save: "حفظ التغييرات", reset: "إعادة تعيين الكل",
    menu: ["طلباتي", "طريقة الدفع", "عنواني", "المساعدة والدعم", "تسجيل الخروج"],
    store: "سوقك", search: "ابحث عن منتج أو علامة تجارية هنا", categories: "جميع الفئات",
    utility: "أكواد خصم · اتصل بنا · من نحن · عضويتنا · مول",
  },
  en: {
    account: "My account", profile: "Profile", home: "Home", language: "العربية",
    intro: "Edit or complete your account information, including your security details.",
    name: "Sample Customer", initials: "SC", joined: "Since September 2020",
    photo: "Change photo", paid: "Total payments", purchases: "Products purchased",
    amount: "SAR 125.00", quantity: "3 products", forgot: "Forgot your password?",
    recovery: "You can create a new password for your account.",
    resetPassword: "Reset password", unavailable: "This action is unavailable in the preview.",
    navigationUnavailable: "Other account destinations are unavailable in the preview.",
    editUnavailable: "Read-only sample details.", fullName: "Full name",
    phone: "Phone number", phoneExample: "Enter your number", country: "Country or region",
    countryValue: "Saudi Arabia", preferredLanguage: "Preferred language", preferredValue: "English",
    birthday: "Date of birth", date: ["Day", "Month", "Year"], dateValues: ["18", "September", "2000"],
    save: "Save changes", reset: "Reset all",
    menu: ["My orders", "Payment method", "My address", "Help and support", "Sign out"],
    store: "Souqak", search: "Search for a product or brand", categories: "All categories",
    utility: "Discount codes · Contact us · About us · Membership · Mall",
  },
};

const server = createServer({ requireHostHeader: false }, (request, response) => {
  const host = `127.0.0.1:${server.address().port}`;
  const url = new URL(`http://${host}/`);
  const [path, query] = (request.url ?? "").split("?", 2);
  if (request.headers.host !== host || request.method !== "GET" || path !== "/") {
    response.writeHead(404, { "Cache-Control": "no-store" }).end();
    return;
  }

  url.search = query ?? "";
  const lang = url.searchParams.get("lang") === "en" ? "en" : "ar";
  const alternate = lang === "ar" ? "en" : "ar";
  const t = copy[lang];

  response.writeHead(200, {
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
    "Content-Type": "text/html; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  }).end(`<!doctype html>
<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" href="data:,">
  <title>${t.account} · ${t.store}</title>
  <style>
    :root { color: #1f242e; background: white; font: 16px/1.5 Arial, sans-serif; --line: #e1e4eb; --quiet: #50586a; --subtle: #f1f3f7; --surface: #f9fafc; --accent: #7444a4; }
    :root:lang(ar) { font-family: Tahoma, Arial, sans-serif; }
    * { box-sizing: border-box; }
    body, h1, h2, p, dl, dd, ol, ul { margin: 0; }
    h1, h2 { font-size: 1.25rem; }
    a { color: var(--accent); }
    a:focus-visible { outline: 3px solid var(--accent); outline-offset: 4px; }
    input::placeholder { color: var(--quiet); opacity: 1; }
    button, input, select { font: inherit; min-height: 44px; border: 1px solid var(--line); border-radius: 8px; color: var(--quiet); background: var(--surface); }
    button:disabled, input:disabled, select:disabled { opacity: 1; }
    button { padding: 8px 14px; }
    small { display: block; color: var(--quiet); }
    .storefront { border-bottom: 1px solid var(--line); }
    .utility, .store-row, .shell { max-width: 1440px; margin-inline: auto; padding-inline: clamp(16px, 3.34vw, 48px); }
    .utility, .store-row { display: flex; gap: 16px; align-items: center; justify-content: space-between; }
    .utility { min-height: 60px; border-bottom: 1px solid var(--line); color: var(--quiet); }
    .utility a { display: inline-flex; align-items: center; justify-content: center; min-width: 44px; min-height: 44px; }
    .store-row { min-height: 100px; }
    .wordmark { font-weight: 800; font-size: 1.75rem; letter-spacing: -.025em; color: var(--accent); }
    .search { display: flex; align-items: stretch; width: min(100%, 840px); min-width: 0; }
    .search button { flex: 0 0 auto; }
    .search input { width: 100%; min-width: 0; padding-inline: 12px; }
    .breadcrumbs { display: flex; align-items: center; gap: 10px; min-height: 100px; color: var(--quiet); }
    .breadcrumbs strong { color: var(--accent); }
    .layout { display: grid; grid-template-columns: minmax(164px, 240px) minmax(0, 1fr); gap: 24px; padding-bottom: 48px; }
    .sidebar { display: flex; flex-direction: column; }
    .sidebar h2 { margin-bottom: 24px; }
    .sidebar ul { display: flex; flex: 1; flex-direction: column; gap: 8px; padding: 0; list-style: none; }
    .sidebar li:last-child { margin-top: auto; }
    .sidebar button, .current { display: flex; align-items: center; justify-content: space-between; gap: 6px; width: 100%; min-height: 48px; padding-inline: 12px; text-align: start; }
    .sidebar button { border-color: transparent; background: white; }
    .sidebar small { margin: 6px 12px 12px; }
    .current { background: var(--subtle); border-radius: 8px; font-weight: 700; }
    .count { display: grid; min-width: 20px; height: 20px; place-items: center; border-radius: 50%; background: #ebe1f4; color: #542c7c; font-size: .75rem; }
    .account { overflow: hidden; border: 1px solid var(--line); border-radius: 12px; }
    .account-header { padding: 22px 24px; min-height: 106px; background: var(--surface); border-bottom: 1px solid var(--line); }
    .account-header p { margin-top: 8px; color: var(--quiet); }
    .account-body { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 37%); }
    .details { min-width: 0; border-inline-start: 1px solid var(--line); }
    .identity, .recovery, .fields { padding: 24px; }
    .identity { min-height: 394px; background: linear-gradient(#eee7f6 0 120px, white 120px); }
    .photo { display: flex; align-items: start; justify-content: space-between; gap: 8px; margin-bottom: 24px; }
    .avatar { display: grid; place-items: center; width: 112px; height: 112px; flex: 0 0 auto; border: 5px solid white; border-radius: 50%; background: #dfccec; color: #542c7c; font-size: 1.65rem; font-weight: 700; }
    .photo button { background: white; }
    .identity p, .recovery p { margin-top: 8px; color: var(--quiet); }
    .identity p { overflow-wrap: anywhere; }
    .stats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); margin-top: 24px; border: 1px solid var(--line); border-radius: 8px; }
    .stats div { padding: 12px; }
    .stats div + div { border-inline-start: 1px solid var(--line); }
    dt { color: var(--quiet); font-size: .875rem; }
    dd { margin-top: 4px; font-weight: 700; }
    .recovery { min-height: 342px; border-top: 1px solid var(--line); }
    .recovery button { width: 100%; margin-top: 16px; }
    .recovery small { margin-top: 4px; }
    .fields { display: flex; flex-direction: column; min-height: 736px; gap: 16px; }
    .fields label { display: grid; gap: 6px; }
    .fields input, .fields select { width: 100%; min-width: 0; padding: 8px 12px; }
    fieldset { min-width: 0; padding: 0; margin: 0; border: 0; }
    legend { padding: 0; margin-bottom: 6px; }
    .date, .phone { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .phone { grid-template-columns: auto minmax(0, 1fr); }
    .phone span { display: grid; place-items: center; padding: 0 12px; background: var(--subtle); border-radius: 8px; }
    .form-end { margin-top: auto; }
    .form-end small { margin-bottom: 8px; }
    .actions { display: flex; justify-content: space-between; gap: 8px; }
    .actions button:first-child { background: #e8d9f2; color: #542c7c; }
    @media (max-width: 820px) {
      .layout { grid-template-columns: minmax(0, 1fr); }
      .sidebar { grid-row: 2; }
      .account-body { display: flex; flex-direction: column; }
      .details { border: 0; border-bottom: 1px solid var(--line); order: -1; }
      .identity, .recovery, .fields { min-height: 0; padding: 20px; }
      .breadcrumbs { min-height: 64px; }
    }
    @media (max-width: 540px) {
      .utility { min-height: 44px; }
      .utility span { display: none; }
      .store-row { gap: 8px; min-height: 68px; }
      .wordmark { font-size: 1.25rem; }
      .search button { display: none; }
      .date { grid-template-columns: minmax(0, 1fr) minmax(0, 1.6fr) minmax(0, 1fr); }
    }
  </style>
</head>
<body>
  <header class="storefront">
    <div class="utility">
      <span>${t.utility}</span>
      <a lang="${alternate}" hreflang="${alternate}" href="/?lang=${alternate}">${t.language}</a>
    </div>
    <div class="store-row">
      <span class="wordmark">${t.store}</span>
      <div class="search">
        <button type="button" disabled>${t.categories}</button>
        <input type="search" aria-label="${t.search}" placeholder="${t.search}" disabled>
      </div>
    </div>
  </header>
  <main class="shell">
    <nav class="breadcrumbs" aria-label="${t.profile}">
      <span>${t.home}</span><span aria-hidden="true">/</span><strong aria-current="page">${t.profile}</strong>
    </nav>
    <div class="layout">
      <aside class="sidebar" aria-labelledby="profile-menu">
        <h2 id="profile-menu">${t.profile}</h2>
        <ul>
          <li class="current" aria-current="page">${t.account}</li>
          ${t.menu.map((item, index) => `<li><button type="button" disabled aria-describedby="navigation-status">${item}${index === 0 ? `<span class="count">${lang === "ar" ? "٢" : "2"}</span>` : ""}</button></li>`).join("")}
        </ul>
        <small id="navigation-status">${t.navigationUnavailable}</small>
      </aside>
      <article class="account">
        <header class="account-header">
          <h1>${t.account}</h1>
          <p>${t.intro}</p>
        </header>
        <div class="account-body">
          <section class="fields" aria-label="${t.account}">
            <label>${t.fullName}<input value="${t.name}" disabled></label>
            <label>${t.phone}<span class="phone" dir="ltr"><span>+966</span><input type="tel" placeholder="${t.phoneExample}" dir="${lang === "ar" ? "rtl" : "ltr"}" disabled></span></label>
            <label>${t.country}<select disabled><option>${t.countryValue}</option></select></label>
            <label>${t.preferredLanguage}<select disabled><option>${t.preferredValue}</option></select></label>
            <fieldset disabled>
              <legend>${t.birthday}</legend>
              <div class="date">
                ${t.date.map((label, index) => `<input aria-label="${label}" value="${t.dateValues[index]}">`).join("")}
              </div>
            </fieldset>
            <div class="form-end">
              <small id="edit-status">${t.editUnavailable}</small>
              <div class="actions">
                <button type="button" disabled aria-describedby="edit-status">${t.save}</button>
                <button type="button" disabled aria-describedby="edit-status">${t.reset}</button>
              </div>
            </div>
          </section>
          <div class="details">
            <section class="identity" aria-labelledby="sample-name">
              <div class="photo">
                <span class="avatar" aria-hidden="true">${t.initials}</span>
                <button type="button" disabled aria-describedby="edit-status">${t.photo}</button>
              </div>
              <h2 id="sample-name">${t.name}</h2>
              <p><bdi>shopper@example.invalid</bdi></p>
              <p>${t.joined}</p>
              <dl class="stats">
                <div><dt>${t.paid}</dt><dd>${t.amount}</dd></div>
                <div><dt>${t.purchases}</dt><dd>${t.quantity}</dd></div>
              </dl>
            </section>
            <section class="recovery" aria-labelledby="recovery-title">
              <h2 id="recovery-title">${t.forgot}</h2>
              <p>${t.recovery}</p>
              <button type="button" disabled aria-describedby="recovery-status">${t.resetPassword}</button>
              <small id="recovery-status">${t.unavailable}</small>
            </section>
          </div>
        </div>
      </article>
    </div>
  </main>
</body>
</html>`);
});

// Node answers these cases itself, without no-store, unless they are handled here.
const rejection = "HTTP/1.1 404 Not Found\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: 0\r\n\r\n";
const reject = (socket) => {
  socket.on("error", () => {});
  if (socket.writable) socket.end(rejection);
  else socket.destroy();
};
server.on("connect", (request, socket) => reject(socket));
server.on("clientError", (error, socket) => reject(socket));
server.on("checkExpectation", (request, response) => response.writeHead(404, { "Cache-Control": "no-store" }).end());

server.listen(0, "127.0.0.1", () => {
  console.log(`http://127.0.0.1:${server.address().port}/`);
});
