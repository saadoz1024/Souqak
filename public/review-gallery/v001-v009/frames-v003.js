/* V003 merchant account details */
(() => {
  "use strict";
  const { t, flag, stepPage, input, password, select, button, heading } = Auth;
  Auth.frame("v003", {
    title: ["التسجيل: بيانات حساب التاجر", "Registration: merchant account"],
    render: () => stepPage(`<form class="card wide" data-next="v004" novalidate>
      ${heading(t("ابدأ رحلتك كتاجر", "Start your journey as a merchant"), t("أنشئ حسابك لبدء تقديم طلب الانضمام كتاجر", "Create an account to start your merchant application."))}
      ${input("name", t("الاسم الكامل", "Full name"), { placeholder: t("مثال: اسم تجريبي", "Example: Sample name") })}
      ${input("phone", t("رقم الهاتف", "Phone number"), { placeholder: t("أدخل رقمك", "Enter your number"), mode: "tel", plain: true, before: `<span class="prefix">${flag("id")}<bdi dir="ltr">+62</bdi></span>` })}
      ${select("preferred", t("اللغة المفضلة", "Preferred language"), [["en", t("الإنجليزية", "English")], ["ar", t("العربية", "Arabic")]], { value: "en", pale: true, tight: true })}
      ${password("password", t("كلمة المرور", "Password"), { placeholder: t("أدخل كلمة المرور الخاصة بك", "Enter your password") })}
      <div class="form-end">${button(Reg.forward(t("استمرار", "Continue")), { cls: "end-button" })}</div></form>`, { steps: [2, 7] }),
  });
})();
