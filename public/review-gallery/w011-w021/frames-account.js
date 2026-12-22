/* W011 sign-in, W012 sign-in with an error, W016 registration entry */
(() => {
  "use strict";
  const { t, url, art, splitPage, input, password, button, heading } = Auth;
  const card = (body, frame) => splitPage(`<form class="card signin" data-next="${frame}" novalidate>
    <div class="app-mark">${art("", t("سوقك", "Souqak"))}</div>
    ${heading(t("مرحبًا بعودتك !", "Welcome back!"), t("قم بتسجيل الدخول الآن واشتري العناصر التي قمت بحفظها في سلة التسوق الخاصة بك.", "Sign in now and buy the items you saved in your shopping cart."), 318)}
    <div class="social">
      ${[["google", t("تسجيل الدخول باستخدام جوجل", "Sign in with Google")], ["apple", t("تسجيل الدخول باستخدام آبل", "Sign in with Apple")]].map(([id, text]) => `<button type="button" class="button soft small" disabled aria-describedby="social-reason">${art(`provider ${id}`)}${text}</button>`).join("")}
      <p class="reason" id="social-reason">${t("الدخول عبر جوجل وآبل غير متاح في هذه المعاينة.", "Google and Apple sign-in are not available in this preview.")}</p>
    </div>
    <p class="or">${t("أو تابع مع", "Or continue with")}</p>${body}</form>`);
  const email = (value) => input("email", t("البريد الإلكتروني", "Email"), { placeholder: t("أدخل بريدك الإلكتروني", "Enter your email"), value, mode: "email", ltr: !!value });
  const remember = (on) => `<div class="remember-row"><label class="check"><input type="checkbox" id="remember" ${on ? "checked" : ""}><span>${t("تذكرني", "Remember me")}</span></label><a href="${url("w013")}">${t("نسيت كلمة المرور ؟", "Forgot password?")}</a></div>`;
  const other = (question, text, frame) => `<p class="switch-line"><span>${question}</span><a href="${url(frame)}">${text}</a></p>`;
  const signUp = () => other(t("لم يكن لديك حساب؟", "No account yet?"), t("تسجيل", "Sign up"), "w016");
  const submit = (off) => `<div class="under">${button(t("تسجيل الدخول", "Sign in"), { id: "submit", off, by: "submit-reason" })}<p class="reason" id="submit-reason" role="status">${off ? t("اكتب البريد وكلمة المرور أولًا.", "Enter your email and password first.") : ""}</p></div>`;
  const ready = () => {
    const [mail, secret, send, note] = ["email", "password", "submit", "submit-reason"].map((id) => document.getElementById(id));
    const update = () => {
      send.disabled = !mail.value.trim() || !secret.value;
      note.textContent = send.disabled ? t("اكتب البريد وكلمة المرور أولًا.", "Enter your email and password first.") : "";
    };
    [mail, secret].forEach((e) => e.addEventListener("input", update));
    send.form.addEventListener("submit", () => { note.textContent = t("معاينة فقط: لم يُرسل شيء.", "Preview only: nothing was sent."); });
  };
  Auth.frame("w011", {
    title: ["تسجيل الدخول", "Sign in"],
    render: () => card(email("") + password("password", t("كلمة المرور", "Password"), { placeholder: t("أدخل كلمة المرور الخاصة بك", "Enter your password") }) + remember(false) + submit(true) + signUp(), ""),
    ready,
  });
  Auth.frame("w012", {
    title: ["تسجيل الدخول: كلمة المرور غير صحيحة", "Sign in: wrong password"],
    render: () => card(email("shopper@example.com") + password("password", t("كلمة المرور", "Password"), { value: "sample00023", shown: true, eyeStart: true, error: t("كلمة المرور غير صحيحة. حاول مرة أخرى.", "Wrong password. Try again.") }) + remember(true) + submit(false) + signUp(), ""),
    ready,
  });
  Auth.frame("w016", {
    title: ["إنشاء حساب", "Create an account"],
    render: () => card(email("") + `<div class="entry-end">${button(t("استمرار", "Continue"))}</div>` + other(t("هل لديك حساب بالفعل?", "Already have an account?"), t("تسجيل الدخول", "Sign in"), "w011"), "w017"),
  });
})();
