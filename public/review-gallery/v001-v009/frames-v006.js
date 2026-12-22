/* V006 store setup. Uploads are not available: nothing is read from the computer. */
(() => {
  "use strict";
  const { t, svg, stepPage, input, area, heading } = Auth;
  const picture = svg(18, '<path d="M13 4H7a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-5M15.5 5.5h6m-3-3v6M5 19c3-5 7-7 14-5"/>');
  const upload = (title, limit) => `<button type="button" class="upload" disabled aria-describedby="upload-reason">${picture}<span class="upload-title">${title}</span><span class="upload-limit">${limit}</span></button>`;
  Auth.frame("v006", {
    title: ["التسجيل: إعداد المتجر", "Registration: store setup"],
    render: () => stepPage(`<form class="card wide" data-next="v007" novalidate>
      ${heading(t("إعداد المتجر", "Set up your store"), t("أضف بيانات وهوية متجرك (خاضعة للموافقة)", "Add your store details and branding for review."))}
      ${input("store", t("اسم المتجر", "Store name"), { placeholder: t("اكتب اسم متجرك", "Enter your store name"), tight: true })}
      ${input("store-url", t("رابط المتجر", "Store URL"), { placeholder: t("رابط متجرك", "Your store link"), plain: true, by: "url-hint", before: '<span class="prefix scheme"><bdi dir="ltr">https://</bdi></span>' })}
      <p class="hint" id="url-hint"><span>${t("سيظهر كرابط:", "It will appear as:")} <bdi dir="ltr">yourplatform.com/yourstore</bdi></span>${svg(14, '<circle cx="12" cy="12" r="10"/><path d="M12 8v5m0 3h.01"/>')}</p>
      <div class="uploads">
        ${upload(t("شعار المتجر", "Store logo"), t("الصيغ: <bdi>JPG، JPEG، PNG، GIF</bdi> — الحد: <bdi>3.1MB</bdi>", "Formats: JPG, JPEG, PNG, GIF — limit: 3.1MB"))}
        ${upload(t("صورة غلاف المتجر", "Store cover"), t("الصيغ: <bdi>JPG، JPEG، PNG، GIF</bdi> — الحد الأقصى: <bdi>3.1MB</bdi>", "Formats: JPG, JPEG, PNG, GIF — maximum: 3.1MB"))}
        <p class="reason" id="upload-reason">${t("رفع الصور غير متاح في هذه المعاينة.", "Image upload is not available in this preview.")}</p>
      </div>
      ${area("description", t("وصف المتجر", "Store description"), { placeholder: t("اكتب وصف مختصر", "Enter a short description"), tight: true })}
      ${Reg.steps("v005", Reg.forward(t("التالي", "Next")))}</form>`, { steps: [5, 7] }),
  });
})();
