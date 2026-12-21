"use client";

import Image from "next/image";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import styles from "./registration.module.css";

type Locale = "ar" | "en";
type Copy = readonly [string, string];

const roles = [
  [
    "customer",
    ["سجل كعميل", "Register as a customer"],
    [
      "تسوق منتجاتك المفضلة، تتبع الطلبات، واحصل على توصيات مخصصة.",
      "Shop your favorite products, track orders, and get personalized recommendations.",
    ],
    ["تابع كعميل", "Continue as a customer"],
    123,
  ],
  [
    "seller",
    ["سجل كبائع", "Register as a seller"],
    [
      "ابدأ ببيع منتجاتك لملايين العملاء حول العالم.",
      "Start selling your products to customers around the world.",
    ],
    ["تابع كبائع", "Continue as a seller"],
    131,
  ],
  [
    "investor",
    ["سجل كمستثمر", "Register as an investor"],
    [
      "اكتشف فرصًا استثمارية واعدة في الأسواق العالمية.",
      "Discover investment opportunities in global markets.",
    ],
    ["تابع كمستثمر", "Continue as an investor"],
    106,
  ],
] as const;

const interests = [
  ["electronics", ["الإلكترونيات", "Electronics"]],
  ["fashion", ["الأزياء والإكسسوارات", "Fashion and accessories"]],
  ["home", ["المنزل والمعيشة", "Home and living"]],
  ["sports", ["الرياضة في الهواء الطلق", "Outdoor sports"]],
  ["beauty", ["الجمال والصحة", "Beauty and health"]],
  ["grocery", ["البقالة", "Grocery shopping"]],
  ["food", ["Groceries", "Groceries"]],
  ["toys", ["Toys & Baby", "Toys & Baby"]],
] as const;

const dateParts = [
  ["day", ["التاريخ", "Day"]],
  ["month", ["الشهر", "Month"]],
  ["year", ["السنة", "Year"]],
] as const;

type Birthday = Record<(typeof dateParts)[number][0], string>;

function daysInMonth({ year, month }: Birthday) {
  return month
    ? new Date(Number(year || 2000), Number(month), 0).getDate()
    : 31;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      {children}
    </label>
  );
}

export function RegistrationDemo({ initialLocale }: { initialLocale: Locale }) {
  const [locale, setLocale] = useState(initialLocale);
  const [step, setStep] = useState(0);
  const [email, setEmail] = useState("");
  const [details, setDetails] = useState({
    name: "",
    phone: "",
    country: "",
    language: "en",
    password: "",
  });
  const [birthday, setBirthday] = useState<Birthday>({
    day: "",
    month: "",
    year: "",
  });
  const [delivery, setDelivery] = useState({
    city: "",
    post: "",
    building: "house",
    number: "",
    address: "",
  });
  const [selected, setSelected] = useState<number[]>([]);
  const [interestFeedback, setInterestFeedback] = useState<"error" | "complete" | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const ar = locale === "ar";
  const t = ([arabic, english]: Copy) => (ar ? arabic : english);

  function go(next: number) {
    setStep(next);
    setInterestFeedback(null);
    requestAnimationFrame(() => heading.current?.focus());
  }

  function next(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    go(step + 1);
  }

  function confirmInterests(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInterestFeedback(selected.length === 3 ? "complete" : "error");
  }

  const confirm = t(["تأكيد", "Confirm"]);
  const back = t(["رجوع", "Back"]);
  const availableAfter = t([
    "مسارا البائع والمستثمر غير متاحين في العرض التجريبي.",
    "The seller and investor paths are unavailable in the demo.",
  ]);
  const year = new Date().getFullYear();
  const dateOptions = {
    day: Array.from({ length: daysInMonth(birthday) }, (_, index) => index + 1),
    month: Array.from({ length: 12 }, (_, index) => index + 1),
    year: Array.from({ length: 121 }, (_, index) => year - index),
  };

  if (step === 0) {
    return (
      <main
        className={`${styles.demo} ${styles.entry}`}
        lang={locale}
        dir={ar ? "rtl" : "ltr"}
      >
        <div className={styles.entryContent} dir={ar ? "rtl" : "ltr"}>
          <div className={styles.entryPanel}>
            <span className={styles.entryMark}>
              <Image
                src="/design/registration/entry-mark.webp"
                alt=""
                width={32}
                height={36}
                unoptimized
              />
            </span>
            <h1 ref={heading} tabIndex={-1}>
              {t(["مرحبًا بعودتك!", "Welcome back!"])}
            </h1>
            <p className={styles.intro}>
              {t([
                "قم بتسجيل الدخول الآن واشتري العناصر التي قمت بحفظها في سلة التسوق الخاصة بك.",
                "Sign in to buy the items you saved in your cart.",
              ])}
            </p>
            <p className={styles.demoNote}>
              {t([
                "عرض تجريبي. استخدم بيانات وهمية فقط.",
                "Demo. Use sample information only.",
              ])}
            </p>
            <div className={styles.providers}>
              <button className={styles.secondary} disabled>
                <Image
                  src="/design/registration/entry-google.webp"
                  alt=""
                  width={20}
                  height={20}
                  unoptimized
                />
                {t(["تسجيل الدخول باستخدام جوجل", "Sign in with Google"])}
              </button>
              <button className={styles.secondary} disabled>
                <Image
                  src="/design/registration/entry-apple.webp"
                  alt=""
                  width={20}
                  height={20}
                  unoptimized
                />
                {t(["تسجيل الدخول باستخدام آبل", "Sign in with Apple"])}
              </button>
              <small className={styles.providerNote}>
                {t([
                  "متابعة الحسابات الخارجية غير متاحة في العرض التجريبي.",
                  "Provider sign-in is unavailable in the demo.",
                ])}
              </small>
            </div>
            <p className={styles.divider}>
              {t(["أو تابع مع", "Or continue with"])}
            </p>
            <form className={styles.form} onSubmit={next} autoComplete="off">
              <Field label={t(["البريد الإلكتروني", "Email address"])}>
                <input
                  required
                  type="email"
                  dir="ltr"
                  placeholder={t([
                    "أدخل بريدك الإلكتروني",
                    "Enter your email address",
                  ])}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </Field>
              <button className={styles.primary}>
                {t(["استمرار", "Continue"])}
              </button>
            </form>
            <p className={styles.entryFooter}>
              {t(["هل لديك حساب بالفعل؟", "Already have an account?"])}{" "}
              <button className={styles.textButton} type="button" disabled>
                {t(["تسجيل الدخول", "Sign in"])}
              </button>
              <small className={styles.entrySignInNote}>
                {t([
                  "تسجيل الدخول غير متاح في هذا العرض.",
                  "Sign-in is unavailable in this demo.",
                ])}
              </small>
            </p>
            <button
              className={`${styles.secondary} ${styles.entryLanguage}`}
              type="button"
              onClick={() => setLocale(ar ? "en" : "ar")}
              lang={ar ? "en" : "ar"}
            >
              {ar ? "English" : "العربية"}
            </button>
          </div>
        </div>
        <div className={styles.entryArt} aria-hidden="true" />
      </main>
    );
  }

  return (
    <div className={styles.demo} lang={locale} dir={ar ? "rtl" : "ltr"}>
      <header className={styles.header}>
        <a href="/" aria-label={t(["الصفحة الرئيسية لسوقك", "Souqak home"])}>
          <Image src="/design/logo.svg" alt="" width={115} height={40} />
        </a>
        <span>{t([`الخطوة ${step} من 4`, `Step ${step} of 4`])}</span>
        <button
          type="button"
          onClick={() => setLocale(ar ? "en" : "ar")}
          lang={ar ? "en" : "ar"}
        >
          {ar ? "English" : "العربية"}
        </button>
      </header>
      <div className={styles.track} aria-hidden="true">
        <div style={{ inlineSize: `${step * 25}%` }} />
      </div>
      <main className={styles.main}>
        <div className={step === 1 ? styles.roleScreen : styles.panel}>
          <p className={styles.demoNote}>
            {t([
              "عرض تجريبي. استخدم بيانات وهمية فقط.",
              "Demo. Use sample information only.",
            ])}
          </p>

          {step === 1 && (
            <>
              <h1 ref={heading} tabIndex={-1}>
                {t([
                  "ابدأ رحلتــــك مــــع التجــــارة الإلكترونيــــة",
                  "Start your e-commerce journey",
                ])}
              </h1>
              <p className={styles.intro}>
                {t([
                  "سواء كنت عميلاً تبحث عن أفضل المنتجات، أو بائعًا ترغب في تنمية تجارتك، أو مستثمرًا تبحث عن فرص — كل ما تحتاجه متاح هنا في مكان واحد",
                  "Find the products, tools, and opportunities you need as a customer, seller, or investor.",
                ])}
              </p>
              <div className={styles.roles}>
                {roles.map(([role, title, description, action, width]) => (
                  <section
                    className={styles.role}
                    key={role}
                    dir={ar ? "rtl" : "ltr"}
                  >
                    <Image
                      src={`/design/registration/${role}.webp`}
                      alt=""
                      width={width}
                      height={133}
                      unoptimized
                    />
                    <h2>{t(title)}</h2>
                    <p>{t(description)}</p>
                    <button
                      className={styles.primary}
                      type="button"
                      disabled={role !== "customer"}
                      aria-describedby={
                        role !== "customer" ? "unavailable-roles" : undefined
                      }
                      onClick={() => go(2)}
                    >
                      {t(action)}
                    </button>
                  </section>
                ))}
              </div>
              <div className={styles.roleSupport}>
                <p id="unavailable-roles" className={styles.availability}>
                  {availableAfter}
                </p>
                <button
                  className={styles.secondary}
                  type="button"
                  onClick={() => go(0)}
                >
                  {back}
                </button>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <h1 ref={heading} tabIndex={-1}>
                {t(["أنشئ حسابك", "Create your account"])}
              </h1>
              <p className={styles.intro}>
                {t(["يرجى ملء النموذج أدناه", "Fill in the form below."])}
              </p>
              <form className={styles.form} onSubmit={next} autoComplete="off">
                <Field label={t(["الاسم الكامل", "Full name"])}>
                  <input
                    required
                    value={details.name}
                    onChange={(event) =>
                      setDetails({ ...details, name: event.target.value })
                    }
                  />
                </Field>
                <Field label={t(["رقم الهاتف", "Phone number"])}>
                  <span className={styles.phoneInput}>
                    <span dir="ltr" aria-hidden="true">
                      +62
                    </span>
                    <input
                      type="tel"
                      required
                      dir="ltr"
                      placeholder={t(["أدخل رقمك", "Enter your number"])}
                      value={details.phone}
                      onChange={(event) =>
                        setDetails({ ...details, phone: event.target.value })
                      }
                    />
                  </span>
                </Field>
                <Field label={t(["الدولة/المنطقة", "Country or region"])}>
                  <select
                    required
                    value={details.country}
                    onChange={(event) =>
                      setDetails({ ...details, country: event.target.value })
                    }
                  >
                    <option value="">
                      {t(["اختر الدولة", "Choose a country"])}
                    </option>
                    <option value="id">{t(["إندونيسيا", "Indonesia"])}</option>
                  </select>
                </Field>
                <Field label={t(["اللغة المفضلة", "Preferred language"])}>
                  <select
                    required
                    value={details.language}
                    onChange={(event) =>
                      setDetails({ ...details, language: event.target.value })
                    }
                  >
                    <option value="">
                      {t(["اختر اللغة", "Choose a language"])}
                    </option>
                    <option value="ar">العربية</option>
                    <option value="en">{t(["الإنجليزية", "English"])}</option>
                  </select>
                </Field>
                <fieldset className={styles.birthday}>
                  <legend>{t(["تاريخ الميلاد", "Date of birth"])}</legend>
                  <div className={styles.dateFields}>
                    {dateParts.map(([field, copy]) => (
                      <select
                        key={field}
                        required
                        aria-label={t(copy)}
                        value={birthday[field]}
                        onChange={(event) => {
                          const next = {
                            ...birthday,
                            [field]: event.target.value,
                          };
                          setBirthday(
                            Number(next.day) > daysInMonth(next)
                              ? { ...next, day: "" }
                              : next,
                          );
                        }}
                      >
                        <option value="">{t(copy)}</option>
                        {dateOptions[field].map((number) => (
                          <option key={number} value={number}>
                            {number}
                          </option>
                        ))}
                      </select>
                    ))}
                  </div>
                </fieldset>
                <Field label={t(["كلمة المرور التجريبية", "Sample password"])}>
                  <input
                    required
                    type="password"
                    autoComplete="new-password"
                    value={details.password}
                    onChange={(event) =>
                      setDetails({ ...details, password: event.target.value })
                    }
                  />
                </Field>
                <button className={styles.primary}>{confirm}</button>
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() => go(1)}
                >
                  {back}
                </button>
              </form>
            </>
          )}

          {step === 3 && (
            <>
              <h1 ref={heading} tabIndex={-1}>
                {t(["حدد وجهة التسليم", "Set your delivery destination"])}
              </h1>
              <p className={styles.intro}>
                {t([
                  "دعنا نتأكد من أن عناصر المفضلة لديك تصل إليك بشكل أسرع.",
                  "Help us make sure your favorite items get to you faster.",
                ])}
              </p>
              <form className={styles.form} onSubmit={next} autoComplete="off">
                <Field label={t(["الدولة/المنطقة", "Country or region"])}>
                  <select disabled defaultValue="id">
                    <option value="id">{t(["إندونيسيا", "Indonesia"])}</option>
                  </select>
                </Field>
                <div className={styles.fields}>
                  <Field label={t(["المدينة", "City"])}>
                    <select
                      required
                      value={delivery.city}
                      onChange={(event) =>
                        setDelivery({ ...delivery, city: event.target.value })
                      }
                    >
                      <option value="">
                        {t(["اختر المدينة", "Choose a city"])}
                      </option>
                      <option value="jakarta">
                        {t(["جاكرتا", "Jakarta"])}
                      </option>
                    </select>
                  </Field>
                  <Field label={t(["الرمز البريدي", "Postal code"])}>
                    <input
                      required
                      inputMode="numeric"
                      value={delivery.post}
                      onChange={(event) =>
                        setDelivery({ ...delivery, post: event.target.value })
                      }
                    />
                  </Field>
                </div>
                <Field label={t(["نوع المبنى", "Building type"])}>
                  <select
                    required
                    value={delivery.building}
                    onChange={(event) =>
                      setDelivery({ ...delivery, building: event.target.value })
                    }
                  >
                    <option value="">
                      {t(["اختر نوع المبنى", "Choose a building type"])}
                    </option>
                    <option value="house">{t(["منزل", "House"])}</option>
                  </select>
                </Field>
                <Field label={t(["رقم المبنى", "Building number"])}>
                  <input
                    value={delivery.number}
                    onChange={(event) =>
                      setDelivery({ ...delivery, number: event.target.value })
                    }
                  />
                </Field>
                <Field label={t(["العنوان الكامل", "Full address"])}>
                  <textarea
                    required
                    rows={3}
                    value={delivery.address}
                    onChange={(event) =>
                      setDelivery({ ...delivery, address: event.target.value })
                    }
                  />
                </Field>
                <button className={styles.primary}>{confirm}</button>
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() => go(2)}
                >
                  {back}
                </button>
              </form>
            </>
          )}

          {step === 4 && (
            <>
              <h1 ref={heading} tabIndex={-1}>
                {t(["ما هو تخصصك", "What are your interests?"])}
              </h1>
              <p className={styles.intro}>
                {t([
                  "لنخصص تجربة التسوق الخاصة بك، اختر 3 خيارات.",
                  "Choose three interests to personalize your shopping experience.",
                ])}
              </p>
              <form
                className={styles.form}
                onSubmit={confirmInterests}
                autoComplete="off"
              >
                <fieldset
                  className={styles.interests}
                  aria-label={t(["الاهتمامات", "Interests"])}
                  aria-describedby="interest-feedback"
                >
                  {interests.map(([icon, interest], index) => (
                    <label className={styles.interest} key={icon}>
                      <span className={styles.interestIcon}>
                        <Image
                          src={`/design/registration/interest-${icon}.webp`}
                          alt=""
                          width={20}
                          height={20}
                          unoptimized
                        />
                      </span>
                      <span
                        className={styles.interestLabel}
                        lang={index > 5 ? "en" : undefined}
                      >
                        {t(interest)}
                      </span>
                      <input
                        type="checkbox"
                        checked={selected.includes(index)}
                        onChange={(event) => {
                          setInterestFeedback(null);
                          setSelected(
                            event.target.checked
                              ? [...selected, index]
                              : selected.filter((item) => item !== index),
                          );
                        }}
                      />
                    </label>
                  ))}
                </fieldset>
                <p
                  id="interest-feedback"
                  role={interestFeedback === "error" ? "alert" : "status"}
                >
                  {interestFeedback === "complete"
                    ? t([
                        "اكتمل التحقق التجريبي دون إنشاء حساب.",
                        "Demo validation complete. No account was created.",
                      ])
                    : interestFeedback === "error"
                      ? t([
                          "اختر ثلاثة اهتمامات أو تخطَّ هذه الخطوة.",
                          "Choose three interests or skip this step.",
                        ])
                      : t([
                          `تم اختيار ${selected.length} من 3`,
                          `${selected.length} of 3 selected`,
                        ])}
                </p>
                <div className={styles.actions}>
                  <button className={styles.primary}>{confirm}</button>
                  <button
                    type="button"
                    className={styles.secondary}
                    onClick={() => setInterestFeedback("complete")}
                  >
                    {t(["تخطي", "Skip"])}
                  </button>
                  <button
                    type="button"
                    className={styles.secondary}
                    onClick={() => go(3)}
                  >
                    {back}
                  </button>
                </div>
              </form>
            </>
          )}

        </div>
      </main>
    </div>
  );
}
