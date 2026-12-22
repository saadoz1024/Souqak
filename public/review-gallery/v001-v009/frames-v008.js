/* V008 documents. The two rows are samples: no file is read, sent, downloaded or deleted. */
(() => {
  "use strict";
  const { t, svg, stepPage, button, heading } = Auth;
  const trash = svg(22, '<path d="M3.5 6.5h17M5.5 6.5l1 12A2.5 2.5 0 0 0 9 21h6a2.5 2.5 0 0 0 2.5-2.5l1-12M9 6.5V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5M10 11v5.5m4-5.5v5.5"/>', 'class="bin"');
  const download = svg(18, '<path d="M7 18a5 5 0 0 1-1-9.9 6 6 0 0 1 11.7 0A4.5 4.5 0 0 1 18 17M12 11v10m-3-3 3 3 3-3"/>');
  const paper = `<span class="paper" aria-hidden="true">${svg(36, '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Zm0 0v5h5"/>')}<b>PDF</b></span>`;
  const action = (icon, text, cls = "") => `<button type="button" class="file-action ${cls}" disabled aria-label="${text}" aria-describedby="file-reason">${icon}</button>`;
  Auth.frame("v008", {
    title: ["التسجيل: رفع المستندات", "Registration: documents"],
    render: () => {
      const name = t("اسم الملف.pdf", "Sample file.pdf");
      const small = t("<bdi>32</bdi> كيلو بايت", "32 KB"), large = t("<bdi>32</bdi> ميجابايت", "32 MB");
      return stepPage(`<form class="card wide" data-next="v009">
      ${heading(t("رفع المستندات", "Upload documents"), t("أضف المستندات المطلوبة لإتمام مراجعة طلبك", "Add the documents required to review your application."))}
      <div class="files">
        <button type="button" class="drop" disabled aria-describedby="file-reason">${svg(20, '<path d="M12.5 3H17a3 3 0 0 1 3 3v9l-6 6H8a3 3 0 0 1-3-3v-5M20 15h-3a3 3 0 0 0-3 3v3M7 10V3M4 6l3-3 3 3"/>')}<span class="drop-title">${t("قم بإسقاط ملفاتك هنا، أو انقر للتصفح", "Drop your files here, or click to browse")}</span><span class="drop-limit">${t("ملفات غير محدودة، الحد الإجمالي <bdi>5</bdi> جيجابايت", "Unlimited files, 5 GB in total")}</span></button>
        <ul>
          <li class="file first">${paper}<div class="file-body"><p><strong>${name}</strong><span aria-hidden="true">·</span><span class="size">${small}</span></p>
            <div class="upload-progress"><span class="bar" role="progressbar" aria-label="${t("تقدم الرفع النموذجي", "Sample upload progress")}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="90"><span data-width="88.1"></span></span><bdi dir="ltr">90%</bdi></div></div>
            ${action(trash, t("حذف الملف الأول", "Delete the first file"))}</li>
          <li class="file">${paper}<div class="file-body"><p><strong>${name}</strong></p><p class="size">${large}</p></div>
            ${action(download, t("تنزيل الملف الثاني", "Download the second file"))}${action(trash, t("حذف الملف الثاني", "Delete the second file"), "round")}</li>
        </ul>
      </div>
      <p class="reason files-reason" id="file-reason">${t("رفع الملفات وتنزيلها وحذفها غير متاح في هذه المعاينة، والملفان نموذجيان.", "Uploading, downloading and deleting are not available here; both files are samples.")}</p>
      ${Reg.steps("v007", t("إرسال الطلب", "Send request"))}</form>`, { steps: [7, 7] });
    },
  });
})();
