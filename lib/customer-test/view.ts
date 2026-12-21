import { createHash } from "node:crypto";

export type Flow = "welcome" | "register" | "confirm" | "complete" | "signIn" | "account" | "signOut"
  | "recoveryRequest" | "recovery" | "recoveryComplete";
export type Notice = "expired" | "sessionEnded" | "registration" | "confirmation" | "signIn" | "signedOut"
  | "passwordMismatch" | "recoveryRejected" | "recoveryInboxEmpty";

type View = {
  flow: Flow;
  notice?: Notice;
  language: "en" | "ar";
  csrf: string;
  email: string;
  inboxCode?: string;
  recoveryCode?: string;
};

const text = {
  en: {
    brand: "Souqak",
    test: "Local customer test. Use a made-up password.",
    language: "العربية",
    welcome: "Welcome to Souqak",
    choose: "Continue as a customer",
    back: "Back",
    register: "Create a test account",
    email: "Test email",
    password: "Password",
    passwordHint: "Use 12 to 256 characters.",
    confirm: "Confirm your email",
    confirmHint: "Open the test inbox to get your confirmation code.",
    inbox: "Open test inbox",
    code: "Confirmation code",
    submitCode: "Confirm email",
    complete: "Your test account is confirmed",
    signIn: "Sign in",
    recovery: "Recover access",
    recoveryRequest: "Request recovery code",
    recoveryAccepted: "If a code is available for this test account, it will appear in the test inbox.",
    recoveryCode: "Recovery code",
    recoveryInboxEmpty: "No recovery code is available. You can request another code.",
    newPassword: "New password",
    confirmPassword: "Confirm new password",
    resetPassword: "Reset password",
    resetComplete: "Password reset",
    resetCompleteHint: "Sign in with your new password.",
    passwordMismatch: "Enter the same new password in both fields.",
    recoveryRejected: "Could not reset the password. Check the code and password, or request another code.",
    account: "Your profile",
    review: "Sign out",
    signOut: "Sign out of this browser?",
    cancel: "Stay signed in",
    expired: "That code expired. Register again for a new code.",
    sessionEnded: "Your session ended. Sign in again.",
    registration: "Could not register. Check your password and try again.",
    confirmation: "That code did not work. Check the test inbox and try again.",
    signedOut: "You signed out.",
    signInError: "Could not sign in. Check your password and try again.",
  },
  ar: {
    brand: "سوقك",
    test: "اختبار محلي للعميل. استخدم كلمة مرور وهمية.",
    language: "English",
    welcome: "مرحباً بك في سوقك",
    choose: "المتابعة كعميل",
    back: "رجوع",
    register: "إنشاء حساب اختبار",
    email: "البريد الإلكتروني التجريبي",
    password: "كلمة المرور",
    passwordHint: "استخدم من 12 إلى 256 حرفاً.",
    confirm: "تأكيد بريدك الإلكتروني",
    confirmHint: "افتح صندوق الاختبار للحصول على رمز التأكيد.",
    inbox: "فتح صندوق الاختبار",
    code: "رمز التأكيد",
    submitCode: "تأكيد البريد الإلكتروني",
    complete: "تم تأكيد حساب الاختبار",
    signIn: "تسجيل الدخول",
    recovery: "استعادة الوصول",
    recoveryRequest: "طلب رمز الاستعادة",
    recoveryAccepted: "إذا توفر رمز لهذا الحساب التجريبي، فسيظهر في صندوق الاختبار.",
    recoveryCode: "رمز الاستعادة",
    recoveryInboxEmpty: "لا يوجد رمز استعادة متاح. يمكنك طلب رمز آخر.",
    newPassword: "كلمة المرور الجديدة",
    confirmPassword: "تأكيد كلمة المرور الجديدة",
    resetPassword: "إعادة تعيين كلمة المرور",
    resetComplete: "تمت إعادة تعيين كلمة المرور",
    resetCompleteHint: "سجّل الدخول بكلمة المرور الجديدة.",
    passwordMismatch: "أدخل كلمة المرور الجديدة نفسها في الحقلين.",
    recoveryRejected: "تعذّرت إعادة تعيين كلمة المرور. تحقق من الرمز وكلمة المرور، أو اطلب رمزاً آخر.",
    account: "ملفك الشخصي",
    review: "تسجيل الخروج",
    signOut: "هل تريد تسجيل الخروج من هذا المتصفح؟",
    cancel: "البقاء في الحساب",
    expired: "انتهت صلاحية الرمز. سجّل مجدداً للحصول على رمز جديد.",
    sessionEnded: "انتهت جلستك. سجّل الدخول مجدداً.",
    registration: "تعذّر التسجيل. تحقق من كلمة المرور وحاول مجدداً.",
    confirmation: "الرمز غير صالح. تحقق من صندوق الاختبار وحاول مجدداً.",
    signedOut: "تم تسجيل الخروج.",
    signInError: "تعذّر تسجيل الدخول. تحقق من كلمة المرور وحاول مجدداً.",
  },
} as const;

const styles = `
  * { box-sizing: border-box; }
  body { margin: 0; background: #f7f9f8; color: #172520; font: 1rem/1.55 system-ui, sans-serif; }
  header, main { max-inline-size: 34rem; margin-inline: auto; padding: 1rem; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
  section { background: white; border: 1px solid #d3ded7; border-radius: 1rem; padding: clamp(1rem, 5vw, 2rem); }
  h1 { line-height: 1.25; margin-block: 0 1rem; }
  form { margin-block-start: .75rem; }
  header form { margin: 0; }
  label { display: block; margin-block: .75rem; }
  input:not([type=hidden]) { display: block; inline-size: 100%; min-block-size: 44px; padding: .55rem; border: 1px solid #65786f; border-radius: .4rem; }
  button, input { font: inherit; }
  button { min-block-size: 44px; padding: .5rem 1rem; border: 1px solid #12563e; border-radius: .4rem; background: #12563e; color: white; cursor: pointer; }
  button.secondary { background: white; color: #12563e; }
  :focus-visible { outline: 3px solid #145d93; outline-offset: 3px; }
  code, dd { overflow-wrap: anywhere; margin-inline-start: 0; }
  [role=alert] { color: #992622; }
`;
const styleHash = createHash("sha256").update(styles).digest("base64");
const policy = [
  "default-src 'none'",
  "style-src 'sha256-" + styleHash + "'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

function escape(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

export function renderCustomerTest(view: View): { html: string; policy: string } {
  const t = text[view.language];
  const direction = view.language === "ar" ? "rtl" : "ltr";
  const email = escape(view.email);
  const csrf = escape(view.csrf);

  function form(action: string, label: string, fields = "", secondary = false) {
    return `<form method="post" action="/api/customer-test/${action}">
      <input type="hidden" name="csrf" value="${csrf}">
      ${fields}<button type="submit"${secondary ? ' class="secondary"' : ""}>${label}</button>
    </form>`;
  }

  function credentials(registering: boolean) {
    const hint = registering ? `<small id="password-hint">${t.passwordHint}</small>` : "";
    const account = registering
      ? `<label>${t.email}<input type="email" name="email" value="${email}" dir="ltr" autocomplete="username" readonly></label>`
      : "";
    return `${account}<label>${t.password}<input type="password" name="password" autocomplete="${registering ? "new-password" : "current-password"}"
        minlength="12" maxlength="256" required${registering ? ' aria-describedby="password-hint"' : ""}></label>${hint}`;
  }

  let stage: string;
  let title: string;
  let content: string;
  switch (view.flow) {
    case "welcome":
      stage = "welcome";
      title = t.welcome;
      content = form("choose-customer", t.choose) + form("open-recovery", t.recovery, "", true);
      break;
    case "register":
      stage = "registration";
      title = t.register;
      content = form("register", t.register, credentials(true)) + form("back", t.back, "", true);
      break;
    case "confirm":
      stage = "confirmation";
      title = t.confirm;
      content = view.inboxCode
        ? `<p><code dir="ltr" data-testid="customer-test-inbox-code">${escape(view.inboxCode)}</code></p>`
        : `<p>${t.confirmHint}</p>` + form("open-inbox", t.inbox, "", true);
      content += form("confirm", t.submitCode, `<label>${t.code}
        <input name="code" dir="ltr" spellcheck="false" autocapitalize="off" maxlength="64" required></label>`);
      break;
    case "complete":
      stage = "complete";
      title = t.complete;
      content = form("open-sign-in", t.signIn);
      break;
    case "signIn":
      stage = "sign-in";
      title = t.signIn;
      content = form("sign-in", t.signIn, credentials(false)) + form("open-recovery", t.recovery, "", true);
      break;
    case "account":
      stage = "account";
      title = t.account;
      content = `<dl><dt>${t.email}</dt><dd><bdi dir="ltr">${email}</bdi></dd></dl>`
        + form("review-sign-out", t.review) + form("open-recovery", t.recovery, "", true);
      break;
    case "recoveryRequest":
      stage = "recovery-request";
      title = t.recovery;
      content = form("request-recovery", t.recoveryRequest) + form("leave-recovery", t.back, "", true);
      break;
    case "recovery":
      stage = "recovery";
      title = t.recovery;
      content = `<p role="status">${t.recoveryAccepted}</p>`
        + (view.recoveryCode
          ? `<p><code dir="ltr" data-testid="customer-test-recovery-code">${escape(view.recoveryCode)}</code></p>`
          : form("open-recovery-inbox", t.inbox, "", true))
        + form("reset-password", t.resetPassword, `<label>${t.recoveryCode}
          <input name="code" dir="ltr" spellcheck="false" autocapitalize="off" autocomplete="off" maxlength="64" required></label>
          <label>${t.newPassword}<input type="password" name="password" autocomplete="new-password"
          minlength="12" maxlength="256" aria-describedby="recovery-password-hint" required></label>
          <small id="recovery-password-hint">${t.passwordHint}</small>
          <label>${t.confirmPassword}<input type="password" name="confirmation" autocomplete="new-password"
          minlength="12" maxlength="256" required></label>`)
        + form("request-recovery", t.recoveryRequest, "", true) + form("leave-recovery", t.back, "", true);
      break;
    case "recoveryComplete":
      stage = "recovery-complete";
      title = t.resetComplete;
      content = `<p>${t.resetCompleteHint}</p>` + form("recovery-sign-in", t.signIn);
      break;
    case "signOut":
      stage = "sign-out-review";
      title = t.signOut;
      content = form("cancel-sign-out", t.cancel) +
        form("sign-out", t.review, '<input type="hidden" name="intent" value="confirm">', true);
      break;
  }

  let notice = "";
  if (view.notice === "signedOut" || view.notice === "sessionEnded" || view.notice === "recoveryInboxEmpty") {
    notice = `<p role="status">${t[view.notice]}</p>`;
  } else if (view.notice) {
    const message = view.notice === "signIn" ? t.signInError : t[view.notice];
    notice = `<p role="alert" data-testid="customer-test-error">${message}</p>`;
  }
  const html = `<!DOCTYPE html>
<html lang="${view.language}" dir="${direction}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | ${t.brand}</title><style>${styles}</style></head>
<body><header><strong>${t.brand}</strong>${form("language", t.language, "", true)}</header>
<main><p>${t.test}</p><section data-testid="customer-test-${stage}">
<h1>${title}</h1>${notice}${content}</section></main></body></html>`;
  return { html, policy };
}
