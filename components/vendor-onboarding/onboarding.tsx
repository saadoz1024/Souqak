"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { stepArtworkNames, type Artwork } from "./artwork";
import styles from "./onboarding.module.css";
import { PreviewField } from "./preview-field";
import { RadioCard, RadioCardItem } from "./radio-card";
import { SetupSteps } from "./setup-steps";
import {
  initialActivities,
  VerificationSteps,
  type Activity,
} from "./verification-steps";

const nextStage = {
  entry: "account",
  account: "details",
  details: "verification",
  verification: "activity",
  activity: "store",
  store: "address",
  address: "documents",
  documents: "complete",
  complete: null,
} as const;

type Stage = keyof typeof nextStage;

const stepByStage = {
  account: 1,
  details: 2,
  verification: 3,
  activity: 4,
  store: 5,
  address: 6,
  documents: 7,
  complete: null,
} as const;

function isStage(value: unknown): value is Stage {
  return typeof value === "string" && Object.hasOwn(nextStage, value);
}
type RegistrationStep = 1 | 2 | 3 | 4 | 5 | 6 | 7;

const accountTypes = [
  ["customer", "سجل كعميل", "تسوق، تتبع الطلبات، واحصل على توصيات."],
  ["vendor", "سجل كتاجر", "بيع منتجاتك لملايين العملاء."],
  ["investor", "سجل كمستثمر", "اكتشف فرص استثمارية في الأسواق."],
  ["factory", "سجل كمصنع", "اعرض منتجاتك للتجار بسهولة."],
  ["supplier", "سجل كمورد", "وفّر المنتجات للعملاء ووسّع توزيعك."],
  ["verification", "توثيق المتجر", "وثق متجرك في لحظات"],
] as const;

const accountTypesEnglish = [
  ["Register as a customer", "Shop, track orders, and get recommendations."],
  ["Register as a merchant", "Sell your products to millions of customers."],
  [
    "Register as an investor",
    "Discover investment opportunities in the markets.",
  ],
  ["Register as a factory", "Showcase your products to merchants."],
  [
    "Register as a supplier",
    "Supply products to customers and expand your distribution.",
  ],
  ["Verify your store", "Verify your store in moments."],
] as const;

function Paint({
  src,
  alt = "",
  className,
}: {
  src: string;
  alt?: string;
  className?: string;
}) {
  return <img src={src} alt={alt} className={className} draggable={false} />;
}

function PaintedButton({
  src,
  label,
  onClick,
}: {
  src: string;
  label: string;
  onClick?: () => void;
}) {
  return (
    <button
      className={styles.paintedButton}
      type="button"
      aria-label={label}
      disabled={!onClick}
      onClick={onClick}
    >
      <Paint src={src} />
    </button>
  );
}

function CenteredIntro({
  title,
  description,
  heading,
}: {
  title: ReactNode;
  description: ReactNode;
  heading: React.Ref<HTMLHeadingElement>;
}) {
  return (
    <div className={styles.intro}>
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      <p>{description}</p>
    </div>
  );
}

function OnboardingHeader({
  artwork,
  step,
  english,
}: {
  artwork: Artwork;
  step: RegistrationStep | null;
  english: boolean;
}) {
  return (
    <>
      <header className={styles.header}>
        {english ? (
          <button
            className={`${styles.paintedButton} ${styles.arabicLanguage}`}
            type="button"
            lang="ar"
            disabled
          >
            العربية
          </button>
        ) : (
          <PaintedButton src={artwork.language} label="الإنجليزية" />
        )}
        {english && step !== null ? (
          <span className={`${styles.step} ${styles.englishStep}`}>
            Step {step} of 7
          </span>
        ) : (
          step !== null && (
            <Paint
              src={artwork[stepArtworkNames[step - 1]]}
              alt={`الخطوة ${step} من 7`}
              className={styles.step}
            />
          )
        )}
        <Paint
          src={artwork.logo}
          alt={english ? "Souqak" : "سوقك"}
          className={styles.logo}
        />
      </header>
      {step !== null && (
        <progress
          className={styles.progress}
          value={step}
          max={7}
          aria-label={english ? "Registration progress" : "مراحل التسجيل"}
        />
      )}
    </>
  );
}

export function VendorOnboarding({
  artwork,
  language,
}: {
  artwork: Artwork;
  language: "ar" | "en";
}) {
  const [stage, setStage] = useState<Stage>("entry");
  const [merchantName, setMerchantName] = useState("");
  const [selectedActivities, setSelectedActivities] =
    useState<readonly Activity[]>(initialActivities);
  const activityScroll = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const merchantRadio = useRef<HTMLButtonElement>(null);
  const previousStage = useRef<Stage>("entry");
  const walkthrough = useRef<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    const id = window.crypto.randomUUID();
    walkthrough.current = id;
    window.history.replaceState(
      { ...window.history.state, vendorOnboarding: id, stage: "entry" },
      "",
    );
    function restoreStage(event: PopStateEvent) {
      const { vendorOnboarding, stage } = event.state ?? {};
      setStage(
        vendorOnboarding === walkthrough.current && isStage(stage)
          ? stage
          : "entry",
      );
    }
    window.addEventListener("popstate", restoreStage);
    return () => window.removeEventListener("popstate", restoreStage);
  }, []);

  useEffect(() => {
    if (stage === "entry" && !started.current) return;
    const target =
      stage === "account" && previousStage.current === "details"
        ? merchantRadio
        : heading;
    target.current?.focus({ preventScroll: true });
    previousStage.current = stage;
    window.scrollTo(0, 0);
  }, [stage]);

  function advance() {
    const next = nextStage[stage];
    if (next === null) return;
    started.current = true;
    window.history.pushState(
      { vendorOnboarding: walkthrough.current, stage: next },
      "",
    );
    setStage(next);
  }

  function changeActivity(activity: Activity, selected: boolean) {
    setSelectedActivities((current) =>
      selected
        ? [...current, activity]
        : current.filter((item) => item !== activity),
    );
  }

  function restart() {
    const id = window.crypto.randomUUID();
    walkthrough.current = id;
    window.history.replaceState(
      { ...window.history.state, vendorOnboarding: id, stage: "entry" },
      "",
    );
    setSelectedActivities(initialActivities);
    setMerchantName("");
    activityScroll.current = 0;
    setStage("entry");
  }

  const english = language === "en";
  const direction = english ? "ltr" : "rtl";

  if (stage === "entry") {
    return (
      <main lang={language} dir={direction} className={styles.entry}>
        <div className={styles.photos}>
          <Paint src={artwork.entryPhotos} />
        </div>
        <section className={styles.entryPanel} dir={direction}>
          <div className={styles.entryContent}>
            <Paint src={artwork.entryBadge} alt={english ? "Souqak" : "سوقك"} />
            {english ? (
              <>
                <CenteredIntro
                  heading={heading}
                  title="Welcome back"
                  description="Sign in to buy the items you saved in your basket."
                />
                <div className={styles.providers}>
                  <button
                    className={styles.secondaryText}
                    type="button"
                    disabled
                  >
                    Sign in with Google
                  </button>
                  <button
                    className={styles.secondaryText}
                    type="button"
                    disabled
                  >
                    Sign in with Apple
                  </button>
                  <button
                    className={styles.secondaryText}
                    type="button"
                    disabled
                  >
                    Sign in with Nafath
                  </button>
                </div>
                <p className={styles.entryDivider}>Or continue with</p>
                <PreviewField
                  label="Email"
                  example="Enter your email address"
                />
                <div className={styles.entryContinue}>
                  <button className={styles.primaryText} type="button" disabled>
                    Continue signing in
                  </button>
                </div>
                <div className={styles.entryFooter}>
                  <span>Don’t have an account?</span>
                  <button
                    type="button"
                    className={styles.createAccount}
                    onClick={advance}
                  >
                    Create account
                  </button>
                </div>
              </>
            ) : (
              <>
                <CenteredIntro
                  heading={heading}
                  title={<Paint src={artwork.entryTitle} alt="مرحبًا بعودتك!" />}
                  description={
                    <Paint
                      src={artwork.entryDescription}
                      alt="قم بتسجيل الدخول الآن واشتري العناصر التي قمت بحفظها في سلة التسوق الخاصة بك."
                    />
                  }
                />
                <div className={styles.providers}>
                  <PaintedButton
                    src={artwork.google}
                    label="تسجيل الدخول باستخدام جوجل"
                  />
                  <PaintedButton
                    src={artwork.apple}
                    label="تسجيل الدخول باستخدام آبل"
                  />
                  <PaintedButton
                    src={artwork.nafath}
                    label="تسجيل الدخول باستخدام نفاذ"
                  />
                </div>
                <Paint
                  className={styles.entryDivider}
                  src={artwork.entryDivider}
                  alt="أو تابع مع"
                />
                <Paint
                  src={artwork.entryEmail}
                  alt="البريد الإلكتروني. أدخل بريدك الإلكتروني."
                />
                <div className={styles.entryContinue}>
                  <PaintedButton
                    src={artwork.entryContinue}
                    label="استمرار تسجيل الدخول"
                  />
                </div>
                <div className={styles.entryFooter}>
                  <Paint src={artwork.entryQuestion} alt="ليس لديك حساب؟" />
                  <PaintedButton
                    src={artwork.createAccount}
                    label="إنشاء حساب"
                    onClick={advance}
                  />
                </div>
              </>
            )}
          </div>
        </section>
      </main>
    );
  }

  return (
    <main lang={language} dir={direction} className={styles.walkthrough}>
      <OnboardingHeader
        artwork={artwork}
        step={stepByStage[stage]}
        english={english}
      />
      {stage === "account" ? (
        <section className={styles.account}>
          <CenteredIntro
            heading={heading}
            title={
              english ? (
                "Start your e-commerce journey"
              ) : (
                <Paint
                  src={artwork.accountTitle}
                  alt="ابدأ رحلتــــك مــــع التجــــارة الإلكترونيــــة"
                />
              )
            }
            description={
              english ? (
                "Find the products, tools, and opportunities you need as a customer, seller, or investor."
              ) : (
                <Paint
                  src={artwork.accountDescription}
                  alt="سواء كنت عميلاً تبحث عن أفضل المنتجات، أو بائعًا ترغب في تنمية تجارتك، أو مستثمرًا تبحث عن فرص — كل ما تحتاجه متاح هنا في مكان واحد"
                />
              )
            }
          />
          <RadioCard
            className={styles.cards}
            value="vendor"
            dir={direction}
            aria-label={english ? "Account type" : "نوع الحساب"}
          >
            {accountTypes.map(
              ([key, arabicLabel, arabicDescription], index) => {
                const [label, description] = english
                  ? accountTypesEnglish[index]
                  : [arabicLabel, arabicDescription];

                return (
                  <RadioCardItem
                    key={key}
                    ref={key === "vendor" ? merchantRadio : undefined}
                    className={
                      english
                        ? `${styles.card} ${styles.translatedCard}`
                        : styles.card
                    }
                    value={key}
                    disabled={key !== "vendor"}
                    aria-label={`${label}. ${description}`}
                  >
                    {english ? (
                      <>
                        <div className={styles.croppedArt}>
                          <Paint src={artwork[key]} />
                        </div>
                        <div className={styles.translatedCopy}>
                          <strong>{label}</strong>
                          <p>{description}</p>
                        </div>
                      </>
                    ) : (
                      <Paint src={artwork[key]} />
                    )}
                  </RadioCardItem>
                );
              },
            )}
          </RadioCard>
          {english ? (
            <button
              type="button"
              className={`${styles.paintedButton} ${styles.englishContinue}`}
              aria-label="Continue"
              onClick={advance}
            >
              Continue →
            </button>
          ) : (
            <PaintedButton
              src={artwork.accountContinue}
              label="استمرار"
              onClick={advance}
            />
          )}
          <div className={styles.contact}>
            <PaintedButton
              src={artwork.contact}
              label={english ? "Contact on WhatsApp" : "التواصل عبر واتساب"}
            />
          </div>
        </section>
      ) : stage === "details" ? (
        <section className={styles.details}>
          <CenteredIntro
            heading={heading}
            title={
              english ? (
                "Start your journey as a merchant"
              ) : (
                <Paint src={artwork.detailsTitle} alt="ابدأ رحلتك كتاجر" />
              )
            }
            description={
              english ? (
                "Create an account to start your merchant application."
              ) : (
                <Paint
                  src={artwork.detailsDescription}
                  alt="أنشئ حسابك لبدء تقديم طلب الانضمام كتاجر"
                />
              )
            }
          />
          <div className={styles.detailsFields}>
            <label className={styles.field}>
              <strong>{english ? "Full name" : "الاسم الكامل"}</strong>
              <input
                className={styles.fieldBox}
                value={merchantName}
                onChange={(event) => setMerchantName(event.currentTarget.value)}
                placeholder={
                  english ? "Enter a sample name" : "أدخل اسمًا تجريبيًا"
                }
                autoComplete="off"
                dir="auto"
                maxLength={120}
              />
            </label>
            {english ? (
              <>
                <PreviewField label="Phone number" example="+62" />
                <PreviewField label="Preferred language" example="English" />
                <PreviewField label="Password" example="Enter your password" />
              </>
            ) : (
              <>
                <Paint src={artwork.detailsPhone} alt="رقم الهاتف" />
                <Paint
                  src={artwork.detailsLanguage}
                  alt="اللغة المفضلة. الإنجليزية"
                />
                <Paint src={artwork.detailsPassword} alt="كلمة المرور" />
              </>
            )}
          </div>
          <div className={styles.detailsContinue}>
            {english ? (
              <button
                className={styles.primaryText}
                type="button"
                onClick={advance}
              >
                Continue
              </button>
            ) : (
              <PaintedButton
                src={artwork.detailsContinue}
                label="استمرار"
                onClick={advance}
              />
            )}
          </div>
        </section>
      ) : stage === "verification" || stage === "activity" ? (
        <VerificationSteps
          stage={stage}
          english={english}
          artwork={artwork}
          onAdvance={advance}
          selectedActivities={selectedActivities}
          onActivityChange={changeActivity}
          activityScroll={activityScroll}
          headingRef={heading}
        />
      ) : (
        <SetupSteps
          stage={stage}
          english={english}
          artwork={artwork}
          onAdvance={advance}
          onBack={() => window.history.back()}
          onRestart={restart}
          headingRef={heading}
        />
      )}
    </main>
  );
}
