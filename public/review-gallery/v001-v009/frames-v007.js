/* V007 delivery address */
(() => {
  "use strict";
  const { t, stepPage, input, area, select, heading } = Auth;
  Auth.frame("v007", {
    title: ["التسجيل: وجهة التسليم", "Registration: delivery address"],
    render: () => stepPage(`<form class="card wide" data-next="v008" novalidate>
      ${heading(t("حدد وجهة التسليم", "Set your delivery address"), t("يساعدنا في التحقق وتحديد نطاق الخدمة", "This helps us verify your address and determine your service area."))}
      ${select("country", t("الدولة/المنطقة", "Country or region"), [["id", t("إندونيسيا", "Indonesia")], ["sa", t("السعودية", "Saudi Arabia")], ["ae", t("الإمارات", "United Arab Emirates")]], { value: "id", tight: true })}
      <div class="row">
        ${input("postal", t("الرمز البريدي", "Postal code"), { placeholder: t("أدخل الرمز", "Enter the code"), mode: "numeric", tight: true })}
        ${select("city", t("المدينة", "City"), [["one", t("مدينة تجريبية 1", "Sample city 1")], ["two", t("مدينة تجريبية 2", "Sample city 2")]], { placeholder: t("اختر المدينة", "Select a city"), tight: true })}
      </div>
      ${select("building", t("نوع المبنى", "Building type"), [["house", t("منزل", "House")], ["flat", t("شقة", "Apartment")], ["office", t("مكتب", "Office")]], { value: "house", tight: true })}
      ${input("number", t("رقم المبنى", "Building number"), { placeholder: t("أدخل الرقم إذا كان موجودًا", "Enter the number if available"), tight: true })}
      ${area("address", t("العنوان الكامل", "Full address"), { placeholder: t("أدخل عنوانك الكامل", "Enter your full address"), tight: true })}
      ${Reg.steps("v006", Reg.forward(t("التالي", "Next")))}</form>`, { steps: [6, 7] }),
  });
})();
