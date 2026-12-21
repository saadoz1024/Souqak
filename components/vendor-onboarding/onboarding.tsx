"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { stepArtworkNames, type Artwork } from "./artwork";
import styles from "./onboarding.module.css";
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
}: {
  artwork: Artwork;
  step: RegistrationStep | null;
}) {
  return (
    <>
      <header className={styles.header}>
        <PaintedButton src={artwork.language} label="الإنجليزية" />
        {step !== null && (
          <Paint
            src={artwork[stepArtworkNames[step - 1]]}
            alt={`الخطوة ${step} من 7`}
            className={styles.step}
          />
        )}
        <Paint src={artwork.logo} alt="سوقك" className={styles.logo} />
      </header>
      {step !== null && (
        <progress
          className={styles.progress}
          value={step}
          max={7}
          aria-label="مراحل التسجيل"
        />
      )}
    </>
  );
}

export function VendorOnboarding({ artwork }: { artwork: Artwork }) {
  const [stage, setStage] = useState<Stage>("entry");
  const [selectedActivities, setSelectedActivities] =
    useState<readonly Activity[]>(initialActivities);
  const activityScroll = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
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
    heading.current?.focus({ preventScroll: true });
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
    activityScroll.current = 0;
    setStage("entry");
  }

  if (stage === "entry") {
    return (
      <main lang="ar" dir="rtl" className={styles.entry}>
        <div className={styles.photos}>
          <Paint src={artwork.entryPhotos} />
        </div>
        <section className={styles.entryPanel}>
          <div className={styles.entryContent}>
            <Paint src={artwork.entryBadge} alt="سوقك" />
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
          </div>
        </section>
      </main>
    );
  }

  return (
    <main lang="ar" dir="rtl" className={styles.walkthrough}>
      <OnboardingHeader artwork={artwork} step={stepByStage[stage]} />
      {stage === "account" ? (
        <section className={styles.account}>
          <CenteredIntro
            heading={heading}
            title={
              <Paint
                src={artwork.accountTitle}
                alt="ابدأ رحلتــــك مــــع التجــــارة الإلكترونيــــة"
              />
            }
            description={
              <Paint
                src={artwork.accountDescription}
                alt="سواء كنت عميلاً تبحث عن أفضل المنتجات، أو بائعًا ترغب في تنمية تجارتك، أو مستثمرًا تبحث عن فرص — كل ما تحتاجه متاح هنا في مكان واحد"
              />
            }
          />
          <div
            className={styles.cards}
            role="radiogroup"
            aria-label="نوع الحساب"
          >
            {accountTypes.map(([key, label, description]) => (
              <label className={styles.card} key={key}>
                <input
                  type="radio"
                  name="vendor-onboarding-role"
                  disabled={key !== "vendor"}
                  defaultChecked={key === "vendor"}
                  aria-label={`${label}. ${description}`}
                />
                <Paint src={artwork[key]} />
              </label>
            ))}
          </div>
          <PaintedButton
            src={artwork.accountContinue}
            label="استمرار"
            onClick={advance}
          />
          <div className={styles.contact}>
            <PaintedButton src={artwork.contact} label="التواصل عبر واتساب" />
          </div>
        </section>
      ) : stage === "details" ? (
        <section className={styles.details}>
          <CenteredIntro
            heading={heading}
            title={<Paint src={artwork.detailsTitle} alt="ابدأ رحلتك كتاجر" />}
            description={
              <Paint
                src={artwork.detailsDescription}
                alt="أنشئ حسابك لبدء تقديم طلب الانضمام كتاجر"
              />
            }
          />
          <div className={styles.detailsFields}>
            <Paint src={artwork.detailsName} alt="الاسم الكامل" />
            <Paint src={artwork.detailsPhone} alt="رقم الهاتف" />
            <Paint
              src={artwork.detailsLanguage}
              alt="اللغة المفضلة. الإنجليزية"
            />
            <Paint src={artwork.detailsPassword} alt="كلمة المرور" />
          </div>
          <div className={styles.detailsContinue}>
            <PaintedButton
              src={artwork.detailsContinue}
              label="استمرار"
              onClick={advance}
            />
          </div>
        </section>
      ) : stage === "verification" || stage === "activity" ? (
        <VerificationSteps
          stage={stage}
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
