/* V001 registration entry */
(() => {
  "use strict";
  const { t, lang, art, splitPage, input, button, heading } = Auth;
  const providers = [
    ["google", t("تسجيل الدخول باستخدام جوجل", "Sign in with Google")],
    ["apple", t("تسجيل الدخول باستخدام آبل", "Sign in with Apple")],
    ["nafath", t("تسجيل الدخول باستخدام نفاذ", "Sign in with Nafath")],
  ];
  Auth.frame("v001", {
    title: ["التسجيل", "Sign up"],
    render: () => splitPage(`<form class="card signin" data-next="v002" novalidate>
      <div class="app-mark">${art("", t("سوقك", "Souqak"))}</div>
      ${heading(t("مرحبًا بعودتك !", "Welcome back!"), t("قم بتسجيل الدخول الآن واشتري العناصر التي قمت بحفظها في سلة التسوق الخاصة بك.", "Sign in now and buy the items you saved in your shopping cart."), 318)}
      <div class="social">
        ${providers.map(([id, text]) => `<button type="button" class="button soft small" disabled aria-describedby="social-reason">${art(`provider ${id}`)}${text}</button>`).join("")}
        <p class="reason" id="social-reason">${t("الدخول عبر جوجل وآبل ونفاذ غير متاح في هذه المعاينة.", "Google, Apple and Nafath sign-in are not available in this preview.")}</p>
      </div>
      <p class="or">${t("أو تابع مع", "Or continue with")}</p>
      ${input("email", t("البريد الإلكتروني", "Email"), { placeholder: t("أدخل بريدك الإلكتروني", "Enter your email"), mode: "email" })}
      <div class="entry-end">${button(Reg.forward(t("استمرار", "Continue")))}</div>
      <p class="switch-line"><span>${t("ليس لديك حساب؟", "No account yet?")}</span><a href="?frame=v002&amp;lang=${lang}">${t("إنشاء حساب", "Create account")}</a></p>
    </form>`),
  });
})();
