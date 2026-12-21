"use client";

import type { Ref, ReactNode } from "react";
import styles from "./setup-steps.module.css";

export const setupArtworkNames = [
  "v06Title",
  "v06Description",
  "v06Name",
  "v06Link",
  "v06Cover",
  "v06Logo",
  "v06Summary",
  "v06Back",
  "v06Next",
  "v07Title",
  "v07Description",
  "v07Country",
  "v07City",
  "v07Postal",
  "v07BuildingType",
  "v07BuildingNumber",
  "v07Address",
  "v07Back",
  "v07Next",
  "v08Title",
  "v08Description",
  "v08DropZone",
  "v08Pending",
  "v08Sample",
  "v08Back",
  "v08Submit",
  "v09Success",
  "v09Title",
  "v09Description",
  "v09Return",
] as const;

type SetupArtworkName = (typeof setupArtworkNames)[number];
type SetupArtwork = Readonly<Record<string, string>>;
type Stage = "store" | "address" | "documents" | "complete";

type SetupStepsProps = {
  stage: Stage;
  artwork: SetupArtwork;
  onAdvance: () => void;
  onBack: () => void;
  onRestart: () => void;
  headingRef: Ref<HTMLHeadingElement>;
};

const copy = {
  store: {
    title: ["v06Title", "إعداد المتجر"],
    description: ["v06Description", "أضف بيانات وهوية متجرك (خاضعة للموافقة)"],
    back: "v06Back",
    action: ["v06Next", "التالي"],
  },
  address: {
    title: ["v07Title", "حدد وجهة التسليم"],
    description: ["v07Description", "يساعدنا في التحقق وتحديد نطاق الخدمة"],
    back: "v07Back",
    action: ["v07Next", "التالي"],
  },
  documents: {
    title: ["v08Title", "رفع المستندات"],
    description: ["v08Description", "أضف المستندات المطلوبة لإتمام مراجعة طلبك"],
    back: "v08Back",
    action: ["v08Submit", "إرسال الطلب التجريبي"],
  },
  complete: {
    title: ["v09Title", "تم إرسال طلبك"],
    description: ["v09Description", "جاري مراجعة طلبك وسيتم إشعارك قريبًا"],
    back: null,
    action: ["v09Return", "العودة للرئيسية وإعادة بدء العرض التجريبي"],
  },
} as const;

function Paint({ src, alt = "" }: { src: string; alt?: string }) {
  return <img className={styles.paint} src={src} alt={alt} draggable={false} />;
}

function StorePreview({ artwork }: { artwork: SetupArtwork }) {
  return (
    <div className={styles.fields}>
      <Paint src={artwork.v06Name} alt="اسم المتجر. اكتب اسم متجرك." />
      <Paint
        src={artwork.v06Link}
        alt="رابط المتجر. اكتب رابط متجرك. مثال: yourplatform.com/yourstore."
      />
      <div className={styles.pair}>
        <Paint src={artwork.v06Cover} alt="صورة غلاف المتجر. الصيغ JPG وJPEG وPNG وGIF. الحد الأقصى 3.1 ميجابايت." />
        <Paint src={artwork.v06Logo} alt="شعار المتجر. الصيغ JPG وJPEG وPNG وGIF. الحد الأقصى 3.1 ميجابايت." />
      </div>
      <Paint src={artwork.v06Summary} alt="وصف المتجر. اكتب وصف مختصر." />
    </div>
  );
}

function AddressPreview({ artwork }: { artwork: SetupArtwork }) {
  return (
    <div className={styles.fields}>
      <Paint src={artwork.v07Country} alt="الدولة أو المنطقة. إندونيسيا." />
      <div className={styles.pair}>
        <Paint src={artwork.v07City} alt="المدينة. اختر المدينة." />
        <Paint src={artwork.v07Postal} alt="الرمز البريدي. أدخل الرمز." />
      </div>
      <Paint src={artwork.v07BuildingType} alt="نوع المبنى. منزل." />
      <Paint src={artwork.v07BuildingNumber} alt="رقم المبنى. أدخل الرقم إذا كان موجودًا." />
      <Paint src={artwork.v07Address} alt="العنوان الكامل. أدخل عنوانك الكامل." />
    </div>
  );
}

function DocumentsPreview({ artwork }: { artwork: SetupArtwork }) {
  return (
    <div className={styles.documents}>
      <Paint
        src={artwork.v08DropZone}
        alt="منطقة رفع المستندات في العرض التجريبي. السعة الموضحة 5 جيجابايت."
      />
      <Paint src={artwork.v08Pending} alt="نموذج ملف PDF بحجم 32 كيلو بايت. التقدم 90٪." />
      <Paint src={artwork.v08Sample} alt="نموذج ملف PDF بحجم 32 ميجابايت." />
    </div>
  );
}

const previews = {
  store: StorePreview,
  address: AddressPreview,
  documents: DocumentsPreview,
};

function Action({
  children,
  label,
  onClick,
  secondary = false,
}: {
  children: ReactNode;
  label: string;
  onClick: () => void;
  secondary?: boolean;
}) {
  return (
    <button
      type="button"
      className={secondary ? styles.back : styles.primary}
      aria-label={label}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function SetupSteps({
  stage,
  artwork,
  onAdvance,
  onBack,
  onRestart,
  headingRef,
}: SetupStepsProps) {
  const screen = copy[stage];
  const Preview = stage === "complete" ? null : previews[stage];

  return (
    <section
      className={stage === "complete" ? styles.completion : styles.panel}
      lang="ar"
      dir="rtl"
      aria-label="عرض تجريبي لإعداد المتجر"
    >
      {stage === "complete" && (
        <div className={styles.success}>
          <Paint src={artwork.v09Success} />
        </div>
      )}
      <div className={styles.intro}>
        <h1 ref={headingRef} tabIndex={-1}>
          <Paint src={artwork[screen.title[0]]} alt={screen.title[1]} />
        </h1>
        <p>
          <Paint src={artwork[screen.description[0]]} alt={screen.description[1]} />
        </p>
      </div>
      {Preview && <Preview artwork={artwork} />}
      <div className={styles.actions}>
        {screen.back && (
          <Action label="رجوع" onClick={onBack} secondary>
            <Paint src={artwork[screen.back]} />
          </Action>
        )}
        <Action
          label={screen.action[1]}
          onClick={stage === "complete" ? onRestart : onAdvance}
        >
          <Paint src={artwork[screen.action[0]]} />
        </Action>
      </div>
    </section>
  );
}
