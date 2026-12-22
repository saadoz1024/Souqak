/* W019 delivery address, W020 interests, W021 registration done */
(() => {
  "use strict";
  const { t, svg, art, stepPage, input, area, select, button, heading } = Auth;

  Auth.frame("w019", {
    title: ["التسجيل: وجهة التسليم", "Registration: delivery address"],
    render: () => stepPage(`<form class="card address" data-next="w020" novalidate>
      ${heading(t("حدد وجهة التسليم", "Choose the delivery address"), t("دعنا نتأكد من أن عناصر المفضلة لديك تصل إليك بشكل أسرع.", "Let us make sure your favourite items reach you faster."), 264)}
      ${select("country", t("الدولة/المنطقة", "Country/region"), [["id", t("إندونيسيا", "Indonesia")], ["sa", t("السعودية", "Saudi Arabia")], ["ae", t("الإمارات", "United Arab Emirates")]], { value: "id", tight: true })}
      <div class="row">${input("postcode", t("الرمز البريدي", "Postal code"), { placeholder: t("أدخل الرمز", "Enter the code"), mode: "numeric" })}
      ${select("city", t("المدينة", "City"), [["1", t("مدينة نموذجية 1", "Sample city 1")], ["2", t("مدينة نموذجية 2", "Sample city 2")]], { placeholder: t("اختر المدينة", "Choose a city") })}</div>
      ${select("building", t("نوع المبنى", "Building type"), [["home", t("منزل", "House")], ["flat", t("شقة", "Apartment")], ["office", t("مكتب", "Office")]], { value: "home", tight: true })}
      ${input("number", t("رقم المبنى", "Building number"), { placeholder: t("أدخل الرقم إذا كان موجودًا", "Enter the number, if there is one"), tight: true })}
      ${area("address", t("العنوان الكامل", "Full address"), { placeholder: t("أدخل عنوانك الكامل", "Enter your full address"), tight: true })}
      <div class="form-end">${button(t("تأكيد", "Confirm"))}</div></form>`, { steps: [3, 4] }),
  });

  /* Lucide shapes */
  const interests = [
    ["electronics", t("الإلكترونيات", "Electronics"), '<rect x="3" y="7" width="18" height="14" rx="3"/><path d="m8 3 4 4 4-4M8 15l2.5-2.5 2.5 2.5L16 12"/>'],
    ["fashion", t("الأزياء والإكسسوارات", "Fashion and accessories"), '<path d="M8 3v3l1.5 4L5 21h14l-4.5-11L16 6V3c-1.2 2-2.7 2.5-4 2.5S9.2 5 8 3ZM9.5 10h5"/>', true],
    ["home", t("المنزل والمعيشة", "Home and living"), '<path d="M3 10.5 12 3l9 7.5M5 9v12h14V9"/><path d="M10 21v-6h4v6"/>'],
    ["sports", t("الرياضة في الهواء الطلق", "Outdoor sports"), '<circle cx="12" cy="12" r="9.5"/><path d="M12 2.5c-2 6 0 9.5 7.5 15.5M2.8 10c6-1 10 1 12.2 11M4.5 6c5 0 10.5 2 17 6"/>', true],
    ["beauty", t("الجمال والصحة", "Beauty and health"), '<circle cx="15.5" cy="8.5" r="6"/><path d="m11 12.5-7.5 7a1.5 1.5 0 0 0 2 2l7-7.5"/>', true],
    ["grocery", t("البقالة", "Groceries"), '<path d="M8 3h4v3l2 3M8 6 5 10v9a2 2 0 0 0 2 2h4M8 6h4"/><path d="M11 13h10a5 5 0 0 1-10 0ZM13 21h6"/>'],
    ["toys", t("ألعاب الأطفال", "Toys and baby"), '<circle cx="12" cy="13" r="7"/><circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M9.5 12h.01M14.5 12h.01M10 16c1.3 1 2.7 1 4 0"/>'],
  ];
  Auth.frame("w020", {
    title: ["التسجيل: الاهتمامات", "Registration: interests"],
    render: () => stepPage(`<form class="card interests" novalidate>
      ${heading(t("ما هو تخصصك", "What are you interested in?"), t("لنخصص تجربة التسوق الخاصة بك، اختر 3 خيارات", "Choose 3 options so we can tailor your shopping"), 320)}
      <fieldset class="options" aria-describedby="interest-status"><legend class="sr">${t("الاهتمامات، اختر 3", "Interests, choose 3")}</legend>
      <div class="option-list">${interests.map(([id, text, shape, on]) => `<label class="option"><span class="option-icon">${svg(20, shape)}</span><span class="option-text">${text}</span><span class="check"><input type="checkbox" id="${id}" ${on ? "checked" : ""}></span></label>`).join("")}</div></fieldset>
      <p class="reason interest-status" id="interest-status" role="status"></p>
      <div class="pair"><a class="button soft auto" href="${Auth.url("w021")}">${t("تخطي", "Skip")}</a>${button(t("تأكيد", "Confirm"), { cls: "auto" })}</div></form>`, { steps: [4, 4] }),
    ready: (root) => {
      const boxes = [...root.querySelectorAll(".option input")], note = document.getElementById("interest-status");
      const count = () => boxes.filter((b) => b.checked).length;
      boxes.forEach((b) => b.addEventListener("change", () => {
        const over = count() > 3;
        if (over) b.checked = false;
        note.textContent = over ? t("اخترت 3 خيارات. أزل واحدًا لتختار غيره.", "You chose 3 options. Remove one to choose another.") : "";
      }));
      root.querySelector("form").addEventListener("submit", () => {
        if (count() === 3) return Auth.go("w021");
        note.textContent = t("اختر 3 خيارات، أو اضغط تخطي.", "Choose 3 options, or skip.");
      });
    },
  });

  Auth.frame("w021", {
    title: ["التسجيل: اكتمل الحساب", "Registration: account ready"],
    render: () => stepPage(`<div class="card done">${art("diamond")}
      ${heading(t("أنت جاهز تمامًا !", "You are all set!"), t("استكشف العروض، واكتشف العلامات التجارية، واستمتع بتجربة تسوق مصممة من أجلك.", "Explore offers, discover brands and enjoy shopping made for you."), 306)}
      <div class="under finish">${button(t("ابدأ التسوق", "Start shopping"), { type: "button", by: "finish-status" })}
      ${button(t("اذهب إلى الصفحة الرئيسية", "Go to the home page"), { type: "button", soft: true, by: "finish-status" })}<p class="reason" id="finish-status" role="status"></p></div></div>`),
    ready: (root) => root.querySelectorAll(".finish button").forEach((b) => b.addEventListener("click", () => {
      document.getElementById("finish-status").textContent = t("معاينة فقط: المتجر ليس جزءًا منها.", "Preview only: the shop is not part of it.");
    })),
  });
})();
