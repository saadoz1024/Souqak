"use client";
// A new account: W016 to W018 for a shopper, V003 and V004 for a business. The steps are one page, because the password and the
// ticket must stay in its memory. Nothing here tells whether an address has an account. W019 to W021 at the end are pages of
// their own: whoever opens them is signed in, and each can be left out.
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import {
  applyAs, askRegistration, birthDate, counted, emailFits, fieldWords, interestWords, isProblem, openAccount, passEmail, problemWords, recoveryCode, saudiPhone, saveDetails, statusPage,
  takeEmail, whoIsIn, type Answer, type Applicant, type Doing, type Kind, type Problem, type Rules,
} from "../../lib/register";
import type { ShortRule } from "../../lib/short-address";
import { AddressForm } from "./address-form";
import {
  BirthField, Card, CodeField, CountryField, EmailField, Forward, Hint, LanguageField, Links, LongCodeField, Mark, Onward, Pair, PasswordField, PhoneField, Press, SendAgain,
  SentTo, SplitPage, StepPage, TextField, Trouble, useStep,
} from "./register-steps";
import css from "./register.module.css";

type Begin<Step> = { step: Step; email: string; password: string };
type Faults = Record<string, string | false>;
const nameFault = (name: string) => !name.trim() ? "required" : name.trim().length > 200 && "too_long";

/** What both ways of registering share: the email, the password, the code of the mail and the open account. `start` is the step
 * with the email and `form` the one with the password. `keep` saves the rest for the account and answers with the next page. */
function useRegistering<Step extends string>({ lang, rules, begin, start, form, fields, signIn = "/sign-in", owner = null, doing, keep }: {
  lang: Locale; rules: Rules; begin: Begin<Step | "code">; start: Step; form: Step;
  /** Their names from top to bottom. */
  fields: readonly string[];
  /** For somebody who has an account. */
  signIn?: string;
  /** The account that is signed in already. */
  owner?: string | null;
  /** What `keep` does, for its words. */
  doing: Doing; keep: (account: string) => Promise<Answer<{ next: string }>>;
}) {
  const [asked, go, moved] = useStep<Step | "code">(begin.step);
  const [email, setEmail] = useState(begin.email);
  const [password, setPassword] = useState(begin.password);
  const [ticket, setTicket] = useState<string | null>(null);
  const [code, setCode] = useState("");
  /** When the last mail went out. */
  const [sent, setSent] = useState(0);
  /** By field: the code of the error, so that it follows the language. */
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [trouble, setTrouble] = useState<{ problem: Problem; doing: Doing } | null>(null);
  const [busy, setBusy] = useState(false);
  /** The number of the account, once it is open. Empty when nobody could tell the number. */
  const [account, setAccount] = useState(owner);
  /** The account is open and the rest is not saved, so the steps before it make no sense any more. */
  const [inside, setInside] = useState(owner !== null);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  useEffect(() => {
    // A page kept for the Back button must not keep a password or a code. The details stay.
    const forget = () => { setPassword(""); setCode(""); setTicket(null); setBusy(false); };
    // The finished page is drawn again by the server, which knows by now who is signed in.
    const again = (event: PageTransitionEvent) => { if (event.persisted && account !== null) location.reload(); };
    addEventListener("pagehide", forget);
    addEventListener("pageshow", again);
    return () => { removeEventListener("pagehide", forget); removeEventListener("pageshow", again); };
  }, [account]);

  // The Back and Forward buttons can ask for a step whose password was forgotten since.
  const step = !email ? start : asked === "code" && !password && account === null ? form : asked;
  const clear = () => { setErrors({}); setTrouble(null); };
  const open = (next: Step | "code") => { clear(); if (next !== step) go(next); };
  const wrong = (found: Record<string, string>) => {
    setErrors(found);
    // The error under the field is drawn first, so that it is read together with the field.
    requestAnimationFrame(() => document.getElementById(fields.find(name => found[name]) ?? "")?.focus());
  };
  const said = (name: string) => errors[name] && fieldWords(name, errors[name], lang, rules.passwordLength);
  const correct = (name: string) => { if (errors[name]) setErrors({ ...errors, [name]: "" }); };
  const words = trouble && problemWords(trouble.problem, trouble.doing, lang);

  /** `faults` are those of the fields that only one way of registering has. */
  function submit(faults: Faults) {
    const found = Object.fromEntries(Object.entries({
      ...faults, ...(!inside && {
        email: !email.trim() ? "required" : !emailFits(email) && "invalid",
        password: !password ? "required" : password.length < rules.passwordLength && "too_short",
      }),
    }).filter((one): one is [string, string] => Boolean(one[1])));
    if (Object.keys(found).length) wrong(found);
    else void (inside ? save() : send());
  }

  async function send() {
    if (busy) return;
    clear();
    setBusy(true);
    const answer = await askRegistration(email, password);
    setBusy(false);
    if (!isProblem(answer)) {
      setTicket(answer.ticket);
      setCode("");
      setSent(Date.now());
      return open("code");
    }
    const { fields: found } = answer.problem;
    if (found) { open(found.email ? start : form); wrong(found); }
    setTrouble({ problem: answer.problem, doing: "register" });
  }

  async function confirm() {
    if (busy) return;
    const whole = rules.codeDigits === null ? recoveryCode(code) : code.length === rules.codeDigits ? code : "";
    if (!whole) return wrong({ code: "invalid" });
    clear();
    setBusy(true);
    const answer = await openAccount({ email, password, code: whole, ticket });
    if (isProblem(answer)) {
      setBusy(false);
      setTrouble({ problem: answer.problem, doing: "code" });
      if (answer.problem.code === "refused") document.getElementById("code")?.focus();
      return;
    }
    setAccount(answer.accountId);
    setPassword("");
    setCode("");
    setTicket(null);
    await store(answer.accountId);
  }

  /** The account is open whatever happens here. */
  async function store(known: string) {
    clear();
    setBusy(true);
    const own = known || await whoIsIn();
    if (own) setAccount(own);
    const answer = own ? await keep(own) : { problem: { code: "failed" } as Problem };
    // A normal navigation: every page is drawn again for the signed-in person. The code step is not worth coming back to.
    if (!isProblem(answer)) return asked === "code" ? location.replace(answer.next) : location.assign(answer.next);
    setBusy(false);
    setTrouble({ problem: answer.problem, doing });
    setInside(true);
    if (answer.problem.fields) wrong(answer.problem.fields);
  }
  const save = () => { if (!busy) void store(account ?? ""); };

  return {
    step, moved, open, inside, busy, words, problem: trouble?.problem.code, email, setEmail, said, correct, wrong, submit, save,
    emailField: { lang, value: email, error: said("email"), onChange: (value: string) => { setEmail(value); correct("email"); } },
    passwordField: {
      lang, value: password, error: said("password"), onChange: (value: string) => { setPassword(value); correct("password"); },
      note: t(`${counted(rules.passwordLength, "letters", lang)} على الأقل.`, `At least ${counted(rules.passwordLength, "letters", lang)}.`),
    },
    codeStep: {
      lang, digits: rules.codeDigits, email, code, error: errors.code, trouble: words, busy, sent, moved, signIn,
      onCode: (value: string) => { setCode(value); clear(); }, onSubmit: confirm, onSend: send, onEdit: () => open(start),
    },
  };
}

type Person = { fullName: string; country: string; language: Locale | ""; birth: { year: string; month: string; day: string } };
const after = "/register/address";

/** W016 to W018. `begin` is for a drawing without a browser, which cannot type its way to a later step. */
export function Register({ lang, rules, countries, begin = { step: "email", email: "", password: "" } }: {
  lang: Locale; rules: Rules; countries: readonly string[]; begin?: Begin<"email" | "kind" | "details" | "code">;
}) {
  const [person, setPerson] = useState<Person>({ fullName: "", country: "", language: "", birth: { year: "", month: "", day: "" } });
  const { birth } = person, born = birthDate(birth.year, birth.month, birth.day);
  const { step, moved, open, said, busy, words, ...way } = useRegistering({
    lang, rules, begin, start: "email", form: "details", fields: ["fullName", "country", "birthDate", "password", "email", "code"], doing: "profile",
    keep: async account => {
      const answer = await saveDetails(account, {
        fullName: person.fullName.trim(), country: person.country, language: person.language || lang, ...(born && { birthDate: born }),
      });
      return isProblem(answer) ? answer : { next: after };
    },
  });
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const set = (change: Partial<Person>, name: string) => { setPerson({ ...person, ...change }); way.correct(name); };

  if (way.inside) return (
    <StepPage lang={lang} steps={[2, 4]}>
      <Card key="unsaved" moved onSubmit={way.save} title={t("حسابك جاهز", "Your account is ready")}
        lead={t("أنت الآن مسجّل الدخول، لكن بياناتك لم تُحفظ بعد.", "You are signed in, but your details are not saved yet.")}>
        <Trouble>{words}</Trouble>
        <Press busy={busy}>{busy ? t("جارٍ الحفظ…", "Saving…") : t("احفظ مرة أخرى", "Save again")}</Press>
        <Onward soft href={after}>{t("تابع بدون حفظها", "Go on without saving them")}</Onward>
      </Card>
    </StepPage>
  );

  if (step === "email") return (
    <SplitPage>
      <Card key={step} size="entry" moved={moved} width={318} picture={<Mark lang={lang} />} title={t("مرحبًا بعودتك !", "Welcome back!")}
        onSubmit={() => emailFits(way.email) ? open("kind") : way.wrong({ email: way.email.trim() ? "invalid" : "required" })}
        lead={t("قم بتسجيل الدخول الآن واشتري العناصر التي قمت بحفظها في سلة التسوق الخاصة بك.", "Sign in now and buy the items you saved in your shopping cart.")}>
        {/* Google and Apple are in the approved picture. They wait for the owner's decision. */}
        <EmailField {...way.emailField} />
        <Trouble>{!rules.open && problemWords({ code: "closed" }, "register", lang)}</Trouble>
        <Press disabled={!rules.open}>{t("استمرار", "Continue")}</Press>
        <Links><span>{t("هل لديك حساب بالفعل؟", "Already have an account?")}</span><a href="/sign-in">{t("تسجيل الدخول", "Sign in")}</a></Links>
      </Card>
    </SplitPage>
  );

  if (step === "kind") return (
    <StepPage lang={lang} steps={[1, 4]}>
      <Types lang={lang} moved={moved} onShop={() => open("details")} onLeave={() => passEmail(way.email)} />
    </StepPage>
  );

  if (step === "details") return (
    <StepPage lang={lang} steps={[2, 4]}>
      <Card key={step} moved={moved} title={t("أنشئ حسابك", "Create your account")} lead={t("يرجى ملء النموذج أدناه", "Please fill in the form below")}
        onSubmit={() => way.submit({ fullName: nameFault(person.fullName), country: !person.country && "required", birthDate: born === undefined && "invalid" })}>
        <TextField id="fullName" label={t("الاسم الكامل", "Full name")} autoComplete="name" placeholder={t("مثال: عميل تجريبي", "Example: Sample Shopper")}
          value={person.fullName} error={said("fullName")} onChange={fullName => set({ fullName }, "fullName")} />
        {/* The approved phone number needs a code by SMS before the profile takes it, and nothing sends one yet. The delivery address asks for the phone. */}
        <CountryField lang={lang} codes={countries} value={person.country} error={said("country")} onChange={country => set({ country }, "country")} />
        <LanguageField lang={lang} value={person.language || lang} onChange={language => set({ language: language as Locale }, "language")} />
        <BirthField lang={lang} value={birth} error={said("birthDate")} onChange={changed => set({ birth: changed }, "birthDate")} />
        <PasswordField {...way.passwordField} />
        <Trouble>{words}</Trouble>
        <Press busy={busy}>{busy ? t("جارٍ إرسال الرمز…", "Sending the code…") : t("تأكيد", "Confirm")}</Press>
      </Card>
    </StepPage>
  );

  return <StepPage lang={lang} steps={[2, 4]}><CodeStep {...way.codeStep} confirm={t("تأكيد", "Confirm")} /></StepPage>;
}

const businesses: Record<Kind, readonly [ar: string, en: string]> = {
  vendor: ["تاجر", "merchant"], supplier: ["مورّد", "supplier"], factory: ["مصنع", "factory"], investor: ["مستثمر", "investor"],
};

/** V003 and V004: an account for a business and the start of its application. Somebody who is signed in has the account already,
 * so only the three fields of the application are left. */
export function BusinessAccount({ lang, rules, kind, chosen = true, owner = null, known = {}, begin = { step: "account", email: "", password: "" } }: {
  lang: Locale; rules: Rules; kind: Kind;
  /** The address named the kind. When it did not, an open application keeps its own, also after signing in. */
  chosen?: boolean;
  /** The account that is signed in. */
  owner?: string | null;
  /** What it said about itself before. */
  known?: Partial<Applicant>;
  begin?: Begin<"account" | "code">;
}) {
  const [person, setPerson] = useState<{ fullName: string; phone: string; language: Locale | "" }>({
    fullName: known.fullName ?? "", phone: known.phone?.replace(/^\+966/, "") ?? "", language: known.language ?? "",
  });
  const signIn = "/sign-in?next=" + encodeURIComponent("/vendor/register/account" + (chosen ? "?kind=" + kind : ""));
  const { step, moved, said, busy, words, inside, setEmail, ...way } = useRegistering({
    lang, rules, begin, start: "account", form: "account", fields: ["email", "fullName", "phone", "password", "code"], signIn, owner, doing: "application",
    keep: async account => {
      const answer = await applyAs(account, kind, { fullName: person.fullName.trim(), phone: saudiPhone(person.phone), language: person.language || lang }, fetch, chosen);
      if (isProblem(answer)) return answer;
      // The staff have it already, so there is nothing left to fill in.
      return { next: ["draft", "more"].includes(answer.application.status) ? "/vendor/register/activity" : statusPage(answer.application.kind) };
    },
  });
  // Typed on W016 before somebody chose to be a seller or an investor.
  useEffect(() => { const email = takeEmail(); if (email) setEmail(email); }, [setEmail]);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const set = (change: Partial<typeof person>, name: string) => { setPerson({ ...person, ...change }); way.correct(name); };
  const [ar, en] = businesses[kind], closed = !inside && !rules.open;

  if (step === "code" && !inside) return (
    <StepPage lang={lang} steps={[3, 7]}><CodeStep {...way.codeStep} confirm={t("تأكيد واستمرار", "Confirm and continue")} /></StepPage>
  );

  return (
    <StepPage lang={lang} steps={[2, 7]}>
      <Card key={inside ? "inside" : "new"} size="wide" moved={moved} title={t(`ابدأ رحلتك ك${ar}`, `Start your journey as ${kind === "investor" ? "an" : "a"} ${en}`)}
        lead={!inside ? t(`أنشئ حسابك لبدء تقديم طلب الانضمام ك${ar}`, `Create an account to start your ${en} application.`)
          : t(`أنت مسجّل الدخول. أكمل بياناتك لبدء تقديم طلب الانضمام ك${ar}`, `You are signed in. Fill in your details to start your ${en} application.`)}
        onSubmit={() => way.submit({ fullName: nameFault(person.fullName), phone: !person.phone.trim() ? "required" : !saudiPhone(person.phone) && "invalid" })}>
        {!inside && <EmailField {...way.emailField} />}
        <TextField id="fullName" label={t("الاسم الكامل", "Full name")} autoComplete="name" placeholder={t("مثال: اسم تجريبي", "Example: Sample name")}
          value={person.fullName} error={said("fullName")} onChange={fullName => set({ fullName }, "fullName")} />
        <PhoneField lang={lang} value={person.phone} error={said("phone")} onChange={phone => set({ phone }, "phone")} />
        <LanguageField lang={lang} value={person.language || lang} onChange={language => set({ language: language as Locale }, "language")} />
        {!inside && <PasswordField {...way.passwordField} />}
        <Trouble>{closed ? problemWords({ code: "closed" }, "application", lang) : words}</Trouble>
        <Press end busy={busy} disabled={closed}>{!busy ? <Forward>{t("استمرار", "Continue")}</Forward>
          : inside ? t("جارٍ الحفظ…", "Saving…") : t("جارٍ إرسال الرمز…", "Sending the code…")}</Press>
        {(!inside || way.problem === "signed_out" || way.problem === "other_account") && (
          <Links>{!inside && <span>{t("هل لديك حساب بالفعل؟", "Already have an account?")}</span>}<a href={signIn}>{t("تسجيل الدخول", "Sign in")}</a></Links>
        )}
      </Card>
    </StepPage>
  );
}

/** W017. The other two kinds have their own way of registering and take the email with them. */
function Types({ lang, moved, onShop, onLeave }: { lang: Locale; moved: boolean; onShop: () => void; onLeave: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (moved) title.current?.focus(); }, [moved]);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const type = (picture: string, size: [number, number], name: string, text: string, action: ReactNode) => (
    <section className={css.type}><img src={`/design/registration/${picture}.webp`} alt="" width={size[0]} height={size[1]} /><h2>{name}</h2><p>{text}</p>{action}</section>
  );
  return (
    <div className={css.types}>
      <h1 ref={title} tabIndex={-1}>{t("ابدأ رحلتــــك مــــع التجــــارة الإلكترونيــــة", "Start your e-commerce journey")}</h1>
      <p className={css.lead}>{t("سواء كنت عميلاً تبحث عن أفضل المنتجات، أو بائعًا ترغب في تنمية تجارتك، أو مستثمرًا تبحث عن فرص — كل ما تحتاجه متاح هنا في مكان واحد",
        "Whether you are a shopper looking for the best products, a seller growing a business or an investor looking for opportunities, everything you need is here in one place.")}</p>
      <div className={css.grid}>
        {type("investor", [106, 133], t("سجل كمستثمر", "Register as an investor"), t("اكتشف فرصًا استثمارية واعدة في الأسواق العالمية.", "Discover promising investments in global markets."),
          <Onward href="/vendor/register/account?kind=investor" onClick={onLeave}>{t("تابع كمستثمر", "Continue as an investor")}</Onward>)}
        {type("seller", [131, 133], t("سجل كبائع", "Register as a seller"), t("ابدأ ببيع منتجاتك لملايين العملاء حول العالم.", "Start selling to millions of customers worldwide."),
          <Onward href="/vendor/register" onClick={onLeave}>{t("تابع كبائع", "Continue as a seller")}</Onward>)}
        {type("customer", [123, 133], t("سجل كعميل", "Register as a shopper"), t("تسوق منتجاتك المفضلة، تتبع الطلبات، واحصل على توصيات مخصصة.", "Shop your favourites, track orders and get personal recommendations."),
          <Press type="button" onClick={onShop}>{t("تابع كعميل", "Continue as a shopper")}</Press>)}
      </div>
    </div>
  );
}

/** The code of the mail, for a shopper here and for a business on V004. An address that already has an account gets no mail, and
 * the page cannot know: it says the same to everybody, with both ways on. */
export function CodeStep({ lang, digits, email, code, error, trouble, busy, sent, moved, signIn = "/sign-in", onCode, onSubmit, onSend, onEdit, confirm }: {
  lang: Locale; digits: number | null; email: string; code: string; error?: string; trouble: string | null; busy: boolean; sent: number; moved: boolean; signIn?: string;
  onCode: (code: string) => void; onSubmit: () => void; onSend: () => void; onEdit: () => void;
  /** The words of the main button. */
  confirm: string;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <Card key="code" moved={moved} width={320} onSubmit={onSubmit} title={t("تأكيد الحساب", "Verify your account")}
      lead={t("إذا كان هذا البريد جديدًا لدينا، فستصلك رسالة فيها رمز صالح لمدة ساعة.", "If this address is new to us, you get a mail with a code. It works for one hour.")}>
      <SentTo lang={lang} email={email.trim()} onEdit={onEdit} />
      {digits === null
        ? <LongCodeField lang={lang} value={code} error={error && fieldWords("code", "invalid", lang)} onChange={onCode} />
        : <CodeField lang={lang} digits={digits} value={code} error={error && t(`اكتب الأرقام كلها، وعددها ${digits}.`, `Enter all ${digits} digits.`)} onChange={onCode} />}
      <Trouble>{trouble}</Trouble>
      <Press busy={busy}>{busy ? t("جارٍ التأكيد…", "Confirming…") : confirm}</Press>
      <SendAgain lang={lang} busy={busy} sent={sent} onSend={onSend} />
      <Links>
        <span>{t("لم تصلك رسالة؟ قد يكون لديك حساب بالفعل.", "No mail? You may already have an account.")}</span>
        <a href={signIn}>{t("تسجيل الدخول", "Sign in")}</a><a href="/recovery">{t("نسيت كلمة المرور؟", "Forgot password?")}</a>
      </Links>
    </Card>
  );
}

/** W019. The form is the one of the address book. `first`: the book is still empty. `shortAddress`: whether the short National Address is needed. */
export function DeliveryAddress({ lang, owner, first, shortAddress }: { lang: Locale; owner: string; first: boolean; shortAddress: ShortRule }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  useEffect(() => {
    // Coming back with the Back button: that address is saved, and the next one is a new one.
    const again = (event: PageTransitionEvent) => { if (event.persisted) location.reload(); };
    addEventListener("pageshow", again);
    return () => removeEventListener("pageshow", again);
  }, []);
  return (
    <StepPage lang={lang} steps={[3, 4]}>
      <Card width={264} title={t("حدد وجهة التسليم", "Choose the delivery address")}
        lead={t("دعنا نتأكد من أن عناصر المفضلة لديك تصل إليك بشكل أسرع.", "Let us make sure your favourite items reach you faster.")}>
        <AddressForm lang={lang} owner={owner} here={after} first={first} shortAddress={shortAddress} button={t("تأكيد", "Confirm")}
          saved={() => location.assign("/register/interests")} lost={() => location.reload()} />
        {/* We deliver in Saudi Arabia only, and people of every country can register. */}
        <Links><a href="/register/interests">{t("تخطي", "Skip")}</a></Links>
      </Card>
    </StepPage>
  );
}

type Interest = keyof typeof interestWords;
const interestShapes: Record<Interest, ReactNode> = {
  electronics: <><rect x="3" y="7" width="18" height="14" rx="3" /><path d="m8 3 4 4 4-4M8 15l2.5-2.5 2.5 2.5L16 12" /></>,
  fashion: <path d="M8 3v3l1.5 4L5 21h14l-4.5-11L16 6V3c-1.2 2-2.7 2.5-4 2.5S9.2 5 8 3ZM9.5 10h5" />,
  home: <><path d="M3 10.5 12 3l9 7.5M5 9v12h14V9" /><path d="M10 21v-6h4v6" /></>,
  sports: <><circle cx="12" cy="12" r="9.5" /><path d="M12 2.5c-2 6 0 9.5 7.5 15.5M2.8 10c6-1 10 1 12.2 11M4.5 6c5 0 10.5 2 17 6" /></>,
  beauty: <><circle cx="15.5" cy="8.5" r="6" /><path d="m11 12.5-7.5 7a1.5 1.5 0 0 0 2 2l7-7.5" /></>,
  grocery: <><path d="M8 3h4v3l2 3M8 6 5 10v9a2 2 0 0 0 2 2h4M8 6h4" /><path d="M11 13h10a5 5 0 0 1-10 0ZM13 21h6" /></>,
  toys: <><circle cx="12" cy="13" r="7" /><circle cx="6" cy="6" r="2.5" /><circle cx="18" cy="6" r="2.5" /><path d="M9.5 12h.01M14.5 12h.01M10 16c1.3 1 2.7 1 4 0" /></>,
};
const ready = "/register/done";

/** W020. The profile takes exactly three. `before` are those that it has already. */
export function Interests({ lang, owner, before }: { lang: Locale; owner: string; before: readonly Interest[] }) {
  const [chosen, setChosen] = useState(before);
  const [hint, setHint] = useState<"" | "full" | "few">("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  useEffect(() => {
    const rest = () => setBusy(false);
    addEventListener("pagehide", rest);
    return () => removeEventListener("pagehide", rest);
  }, []);

  function choose(name: Interest) {
    const on = chosen.includes(name), full = !on && chosen.length === 3;
    setHint(full ? "full" : "");
    if (!full) setChosen(on ? chosen.filter(one => one !== name) : [...chosen, name]);
  }
  async function save() {
    if (busy) return;
    if (chosen.length !== 3) return setHint("few");
    setHint("");
    setProblem(null);
    setBusy(true);
    const answer = await saveDetails(owner, { interests: [...chosen] });
    if (!isProblem(answer)) return location.assign(ready);
    setBusy(false);
    setProblem(answer.problem);
  }
  const elsewhere = problem?.code === "signed_out" || problem?.code === "other_account";

  return (
    <StepPage lang={lang} steps={[4, 4]}>
      <Card width={320} onSubmit={save} title={t("ما هو تخصصك", "What are you interested in?")}
        lead={t("لنخصص تجربة التسوق الخاصة بك، اختر 3 خيارات", "Choose 3 options so we can tailor your shopping")}>
        <fieldset className={css.options} aria-describedby="interests-hint">
          <legend>{t("الاهتمامات، اختر 3", "Interests, choose 3")}</legend>
          {(Object.keys(interestShapes) as Interest[]).map(name => (
            <label key={name} className={css.option}>
              <span className={css.shape}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{interestShapes[name]}</svg></span>
              <span className={css.name}>{t(...interestWords[name])}</span>
              <input type="checkbox" name="interests" value={name} checked={chosen.includes(name)} onChange={() => choose(name)} />
            </label>
          ))}
        </fieldset>
        <div className={css.below}><Hint id="interests-hint">{hint === "full" ? t("اخترت 3 خيارات. أزل واحدًا لتختار غيره.", "You chose 3 options. Remove one to choose another.")
          : hint === "few" ? t("اختر 3 خيارات، أو اضغط تخطي.", "Choose 3 options, or skip.") : ""}</Hint></div>
        <Trouble>{problem && problemWords(problem, "profile", lang)}</Trouble>
        <Pair>
          <Onward soft href={ready}>{t("تخطي", "Skip")}</Onward>
          <Press busy={busy}>{busy ? t("جارٍ الحفظ…", "Saving…") : t("تأكيد", "Confirm")}</Press>
        </Pair>
        {elsewhere && <Links><a href="/sign-in?next=/register/interests">{t("تسجيل الدخول", "Sign in")}</a></Links>}
      </Card>
    </StepPage>
  );
}

/** W021. The approved picture of a diamond is in no folder, so the card has none. */
export function AccountReady({ lang }: { lang: Locale }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <StepPage lang={lang}>
      <Card size="small" width={306} title={t("أنت جاهز تمامًا !", "You are all set!")}
        lead={t("استكشف العروض، واكتشف العلامات التجارية، واستمتع بتجربة تسوق مصممة من أجلك.", "Explore offers, discover brands and enjoy shopping made for you.")}>
        <Onward href="/search">{t("ابدأ التسوق", "Start shopping")}</Onward>
        <Onward soft href="/">{t("اذهب إلى الصفحة الرئيسية", "Go to the home page")}</Onward>
      </Card>
    </StepPage>
  );
}
