/* V009 request sent */
(() => {
  "use strict";
  const { t, stepPage, link, heading } = Auth;
  Auth.frame("v009", {
    title: ["التسجيل: تم إرسال طلبك", "Registration: request sent"],
    render: () => stepPage(`<div class="under-card sent-wrap"><div class="card done sent">
      <span class="art sent-art" aria-hidden="true"></span>
      ${heading(t("تم إرسال طلبك", "Your request has been sent"), t("جاري مراجعة طلبك وسيتم إشعارك قريبًا", "We are reviewing your request and will notify you soon."))}
      ${link(t("العودة للرئيسية", "Back to home"), "v001")}</div>
      <p class="reason">${t("هذه معاينة: لم يُرسل أي طلب.", "This is a preview: no request was sent.")}</p></div>`),
  });
})();
