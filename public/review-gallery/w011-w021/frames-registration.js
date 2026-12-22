/* W017 account type, W018 registration details */
(() => {
  "use strict";
  const { t, art, flag, stepPage, input, password, select, button, link, heading } = Auth;
  const type = (size, max, title, text, action) => `<section class="type"><span class="art" data-size="${size}"></span><h2>${title}</h2><p data-max="${max}">${text}</p>${link(action, "w018")}</section>`;
  Auth.frame("w017", {
    title: ["التسجيل: نوع الحساب", "Registration: account type"],
    render: () => stepPage(`<div class="types"><h1>${t("ابدأ رحلتــــك مــــع التجــــارة الإلكترونيــــة", "Start your e-commerce journey")}</h1>
      <p class="lead">${t("سواء كنت عميلاً تبحث عن أفضل المنتجات، أو بائعًا ترغب في تنمية تجارتك، أو مستثمرًا تبحث عن فرص — كل ما تحتاجه متاح هنا في مكان واحد", "Whether you are a shopper looking for the best products, a seller growing a business or an investor looking for opportunities, everything you need is here in one place.")}</p>
      <div class="type-grid">
      ${type("106x133", t(190, 277), t("سجل كمستثمر", "Register as an investor"), t("اكتشف فرصًا استثمارية واعدة في الأسواق العالمية.", "Discover promising investments in global markets."), t("تابع كمستثمر", "Continue as an investor"))}
      ${type("131x133", t(196, 277), t("سجل كبائع", "Register as a seller"), t("ابدأ ببيع منتجاتك لملايين العملاء حول العالم.", "Start selling to millions of customers worldwide."), t("تابع كبائع", "Continue as a seller"))}
      ${type("123x133", 277, t("سجل كعميل", "Register as a shopper"), t("تسوق منتجاتك المفضلة، تتبع الطلبات، واحصل على توصيات مخصصة.", "Shop your favourites, track orders and get personal recommendations."), t("تابع كعميل", "Continue as a shopper"))}
      </div></div>`, { steps: [1, 4] }),
  });
  const countries = [["sa", t("السعودية", "Saudi Arabia")], ["id", t("إندونيسيا", "Indonesia")], ["ae", t("الإمارات", "United Arab Emirates")]];
  const part = (id, text, max) => `<input type="text" id="${id}" inputmode="numeric" maxlength="${max}" autocomplete="off" aria-label="${text}" placeholder="${text}">`;
  Auth.frame("w018", {
    title: ["التسجيل: بيانات الحساب", "Registration: account details"],
    render: () => stepPage(`<form class="card details" data-next="w019" novalidate>
      ${heading(t("أنشئ حسابك", "Create your account"), t("يرجى ملء النموذج أدناه", "Please fill in the form below"))}
      ${input("name", t("الاسم الكامل", "Full name"), { placeholder: t("مثال: عميل تجريبي", "Example: Sample Shopper") })}
      ${input("phone", t("رقم الهاتف", "Phone number"), { placeholder: t("أدخل رقمك", "Enter your number"), mode: "tel", plain: true, before: `<span class="prefix">${flag("id")}<bdi dir="ltr">+62</bdi></span>` })}
      ${select("country", t("الدولة/المنطقة", "Country/region"), countries, { placeholder: t("اختر الدولة", "Choose a country"), tight: true })}
      ${select("preferred", t("اللغة المفضلة", "Preferred language"), [["en", t("الإنجليزية", "English")], ["ar", t("العربية", "Arabic")]], { value: "en", pale: true, tight: true })}
      <fieldset><legend class="group-label">${t("تاريخ الميلاد", "Date of birth")}</legend><div class="date">${part("year", t("السنة", "Year"), 4)}${part("month", t("الشهر", "Month"), 2)}${part("day", t("التاريخ", "Day"), 2)}</div></fieldset>
      ${password("password", t("كلمة المرور", "Password"), { placeholder: t("أدخل كلمة المرور الخاصة بك", "Enter your password") })}
      <div class="form-end">${button(t("تأكيد", "Confirm"))}</div></form>`, { steps: [2, 4] }),
  });
})();
