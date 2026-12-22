/* W013 code, W014 new password, W015 password changed */
(() => {
  "use strict";
  const { t, url, svg, art, stepPage, password, button, link, heading } = Auth;
  const grey = { tinted: true };
  const status = (id) => `<p class="reason form-status" id="${id}" role="status"></p>`;

  Auth.frame("w013", {
    title: ["استعادة كلمة المرور: رمز التحقق", "Password recovery: enter the code"],
    render: () => stepPage(`<form class="card" novalidate>
      ${heading(t("أدخل رمز <bdi>OTP</bdi>", "Enter the OTP code"), t("سنرسل رمز <bdi>OTP</bdi> إلى بريدك الإلكتروني لإعادة تعيين كلمة المرور الخاصة بك.", "We will send an OTP code to your email to reset your password."), 264)}
      <div class="mail">${svg(20, '<rect x="3" y="5" width="18" height="15" rx="4"/><path d="m7 9.5 5 3.5 5-3.5"/>')}<bdi dir="ltr">shopper@example.com</bdi>
        <a href="${url("w011")}" aria-label="${t("تغيير البريد الإلكتروني", "Change the email")}">${svg(20, '<path d="M4 20l1-5L16 4a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L9 19l-5 1Z"/><path d="m14 6 4 4"/>')}</a></div>
      <fieldset class="code" aria-describedby="code-status"><legend class="sr">${t("رمز التحقق من 5 أرقام", "Five-digit code")}</legend>
        ${["9", "4", "0", "", ""].map((digit, i) => `<label class="digit${i === 3 ? " next" : ""}"><input type="text" inputmode="numeric" autocomplete="off" maxlength="1" placeholder=" " value="${digit}" aria-label="${t(`الرقم ${i + 1} من 5`, `Digit ${i + 1} of 5`)}"></label>`).join("")}
      </fieldset>
      <div class="under code-status">${status("code-status")}</div>
      ${button(t("تسجيل الدخول", "Sign in"))}
      ${button(t("إعادة إرسال الرمز", "Send the code again"), { id: "resend", type: "button", soft: true, by: "code-status" })}</form>`, grey),
    ready: (root) => {
      const digits = [...root.querySelectorAll(".digit input")], note = document.getElementById("code-status");
      const mark = () => {
        const next = digits.findIndex((d) => !d.value);
        digits.forEach((d, i) => d.parentElement.classList.toggle("next", i === next));
      };
      digits.forEach((d, i) => {
        d.addEventListener("input", () => { d.value = d.value.replace(/\D/g, ""); note.textContent = ""; mark(); if (d.value && digits[i + 1]) digits[i + 1].focus(); });
        d.addEventListener("keydown", (e) => { if (e.key === "Backspace" && !d.value && i) digits[i - 1].focus(); });
        d.addEventListener("focus", () => d.select());
        d.addEventListener("paste", (e) => {
          e.preventDefault();
          const text = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 5 - i);
          [...text].forEach((n, k) => { digits[i + k].value = n; });
          mark();
          digits[Math.min(i + text.length, 4)].focus();
        });
      });
      root.querySelector("form").addEventListener("submit", () => {
        const empty = digits.find((d) => !d.value);
        if (!empty) return Auth.go("w014");
        empty.focus();
        note.textContent = t("اكتب الأرقام الخمسة.", "Enter all five digits.");
      });
      document.getElementById("resend").addEventListener("click", () => { note.textContent = t("معاينة فقط: لم يُرسل رمز.", "Preview only: no code was sent."); });
    },
  });

  const rules = [
    [t("يجب أن يحتوي على حرف كبير واحد", "At least one capital letter"), /[A-Z]/],
    [t("يجب أن يحتوي على رمز واحد", "At least one symbol"), /[^A-Za-z0-9\s]/],
    [t("يجب استخدام رقم واحد", "At least one number"), /[0-9]/],
    [t("حد أدنى 8 أحرف", "At least 8 characters"), /.{8}/],
  ];
  const needNumber = t("يجب أن تحتوي كلمة المرور الخاصة بك على رقم واحد على الأقل", "Your password must contain at least one number");
  Auth.frame("w014", {
    title: ["استعادة كلمة المرور: كلمة مرور جديدة", "Password recovery: new password"],
    render: () => stepPage(`<form class="card new-password" novalidate>
      ${heading(t("إنشاء كلمة مرور جديدة", "Create a new password"), t("قم بإنشاء كلمة مرور قوية ولا تنسها مرة أخرى، حسنًا؟", "Create a strong password and do not forget it again, okay?"), t(212, 240))}
      ${password("password", t("كلمة المرور", "Password"), { value: "Sample-word", shown: true, eyeStart: true, error: needNumber, by: "rules" })}
      <div class="rules" id="rules"><div class="strength"><span class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span><b id="strength" role="status"></b></div>
        <ul>${rules.map(([text]) => `<li><span class="mark"></span><span>${text}</span></li>`).join("")}</ul></div>
      ${password("again", t("أعد الإدخال", "Enter it again"), { value: "Sample-wd", active: true, by: "again-status" })}
      <div class="form-end under"><p class="reason before" id="again-status" role="status"></p>${button(t("تأكيد", "Confirm"))}</div></form>`, grey),
    ready: (root) => {
      const [first, again, word, note] = ["password", "again", "strength", "again-status"].map((id) => document.getElementById(id));
      const error = document.getElementById("password-error"), items = [...root.querySelectorAll(".rules li")];
      const names = [t("ضعيفة", "Weak"), t("ضعيفة", "Weak"), t("متوسطة", "Fair"), t("قوية", "Strong"), t("قوية", "Strong")];
      const update = () => {
        const met = rules.map(([, test]) => test.test(first.value)), count = met.filter(Boolean).length;
        items.forEach((item, i) => {
          item.classList.toggle("met", met[i]);
          item.firstElementChild.innerHTML = `${svg(10, met[i] ? '<path d="m5 12 5 5 9-10" stroke-width="3"/>' : '<path d="m7 7 10 10M17 7 7 17" stroke-width="3"/>')}<span class="sr">${met[i] ? t("تم:", "Done:") : t("ناقص:", "Missing:")}</span>`;
        });
        /* The design draws all four bars at "strong" while one rule is still open. */
        root.querySelectorAll(".bars i").forEach((bar, i) => bar.classList.toggle("on", i < (count >= 3 ? 4 : count)));
        word.textContent = names[count];
        word.classList.toggle("strong", count >= 3);
        const missing = met.indexOf(false), wrong = missing >= 0;
        error.firstElementChild.textContent = !wrong ? "" : missing === 2 ? needNumber : t(`كلمة المرور ينقصها شرط: ${rules[missing][0]}`, `One rule is missing: ${rules[missing][0]}`);
        error.classList.toggle("quiet", !wrong);
        first.parentElement.classList.toggle("wrong", wrong);
        first.setAttribute("aria-invalid", wrong);
        return !wrong;
      };
      update();
      [first, again].forEach((e) => e.addEventListener("input", () => { note.textContent = ""; update(); }));
      root.querySelector("form").addEventListener("submit", () => {
        if (!update()) return first.focus();
        if (first.value !== again.value) { note.textContent = t("كلمتا المرور غير متطابقتين.", "The two passwords do not match."); return again.focus(); }
        Auth.go("w015");
      });
    },
  });

  Auth.frame("w015", {
    title: ["استعادة كلمة المرور: تم التغيير", "Password recovery: password changed"],
    render: () => stepPage(`<div class="card done">${art("rocket")}
      ${heading(t("تم التغيير بنجاح", "Password changed"), t("الآن يمكنك تسجيل الدخول مرة أخرى باستخدام كلمة المرور الجديدة الخاصة بك.", "You can now sign in again with your new password."), 268)}
      ${link(t("سجل الدخول مرة أخرى", "Sign in again"), "w011")}</div>`, grey),
  });
})();
