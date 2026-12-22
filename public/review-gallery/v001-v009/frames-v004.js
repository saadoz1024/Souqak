/* V004 account confirmation. No code is sent or checked, and none is kept beyond the boxes on the page. */
(() => {
  "use strict";
  const { t, svg, stepPage, button, heading } = Auth;
  const sample = ["", "", "0", "4", "9"];
  const box = (value, i) => `<span class="digit${i === 1 ? " waiting" : ""}"><input type="text" inputmode="numeric" autocomplete="off" size="1" placeholder=" " value="${value}" aria-label="${t(`الرقم ${i + 1} من 5`, `Digit ${i + 1} of 5`)}"><i aria-hidden="true"></i></span>`;
  Auth.frame("v004", {
    title: ["التسجيل: تأكيد الحساب", "Registration: confirm your account"],
    render: () => stepPage(`<div class="under-card"><form class="card confirm" data-next="v005" novalidate>
      ${heading(t("تأكيد الحساب", "Verify your account"), t("سنرسل رمز <bdi>OTP</bdi> إلى بريدك الإلكتروني لإعادة تعيين كلمة المرور الخاصة بك.", "We will send an OTP code to your email to reset your password."), 270)}
      <div class="address">${svg(16, '<rect x="2" y="4" width="20" height="16" rx="4"/><path d="m3 8 9 6 9-6"/>')}<bdi dir="ltr">shopper@example.com</bdi>
        <button type="button" class="edit" disabled aria-label="${t("تعديل البريد الإلكتروني", "Edit email")}" aria-describedby="code-note">${svg(16, '<path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>')}</button></div>
      <div class="code" dir="ltr" role="group" aria-label="${t("رمز التأكيد", "Verification code")}" aria-describedby="code-note">${sample.map(box).join("")}</div>
      ${button(t("تأكيد واستمرار", "Confirm and continue"))}
      ${button(t("إعادة إرسال الرمز", "Resend code"), { type: "button", soft: true, off: true, by: "code-note", cls: "resend" })}
    </form>
    <p class="reason" id="code-note">${t("هذه معاينة: لا يُرسل أي رمز، وأي أرقام تكفي للمتابعة. إعادة الإرسال وتعديل البريد غير متاحين.", "This is a preview: no code is sent and any digits continue. Resending and editing the email are not available.")}</p></div>`, { steps: [3, 7] }),
    ready: (node) => {
      const group = node.querySelector(".code"), boxes = [...group.querySelectorAll("input")];
      /* Arabic-Indic digits are digits too. */
      const digits = (text) => text.replace(/[٠-٩۰-۹]/g, (d) => d.charCodeAt(0) & 15).replace(/\D/g, "");
      const fill = (from, text) => {
        [...text].slice(0, boxes.length - from).forEach((d, i) => { boxes[from + i].value = d; });
        boxes[Math.min(from + text.length, boxes.length - 1)].focus();
      };
      group.addEventListener("focusin", (e) => { group.querySelector(".waiting")?.classList.remove("waiting"); e.target.select(); });
      boxes.forEach((input, i) => {
        input.addEventListener("input", () => {
          const typed = digits(input.value);
          input.value = "";
          if (typed) fill(typed.length >= boxes.length ? 0 : i, typed);
        });
        input.addEventListener("paste", (e) => {
          e.preventDefault();
          const pasted = digits(e.clipboardData.getData("text"));
          if (pasted) fill(pasted.length >= boxes.length ? 0 : i, pasted);
        });
        input.addEventListener("keydown", (e) => {
          if (e.key === "Backspace" && !input.value && i) { e.preventDefault(); boxes[i - 1].value = ""; boxes[i - 1].focus(); }
          if (e.key === "ArrowLeft" && i) { e.preventDefault(); boxes[i - 1].focus(); }
          if (e.key === "ArrowRight" && i < boxes.length - 1) { e.preventDefault(); boxes[i + 1].focus(); }
        });
      });
    },
  });
})();
