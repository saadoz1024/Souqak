"use client";

import type { Ref, ReactNode } from "react";
import type { SetupArtwork } from "./artwork";
import { PreviewField } from "./preview-field";
import styles from "./setup-steps.module.css";

type Stage = "store" | "address" | "documents" | "complete";

type SetupStepsProps = {
  stage: Stage;
  english: boolean;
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
    description: [
      "v08Description",
      "أضف المستندات المطلوبة لإتمام مراجعة طلبك",
    ],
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

const englishCopy = {
  store: [
    "Set up your store",
    "Add your store details and branding for review.",
    "Next",
  ],
  address: [
    "Set your delivery address",
    "This helps us verify your address and determine your service area.",
    "Next",
  ],
  documents: [
    "Upload documents",
    "Add the documents required to review your application.",
    "Submit demo application",
  ],
  complete: [
    "Application walkthrough complete",
    "You’ve reached the end of the demo.",
    "Restart demo",
  ],
} as const;

function Paint({ src, alt = "" }: { src: string; alt?: string }) {
  return <img className={styles.paint} src={src} alt={alt} draggable={false} />;
}

type PreviewProps = { artwork: SetupArtwork; english: boolean };

function StorePreview({ artwork, english }: PreviewProps) {
  if (english) {
    return (
      <div className={styles.fields}>
        <PreviewField label="Store name" example="Enter your store name" />
        <PreviewField label="Store URL" example="example.test/your-store" />
        <div className={styles.pair}>
          <PreviewField label="Store cover" example="Image preview" />
          <PreviewField label="Store logo" example="Image preview" />
        </div>
        <PreviewField
          label="Store description"
          example="Enter a short description"
        />
      </div>
    );
  }
  return (
    <div className={styles.fields}>
      <Paint src={artwork.v06Name} alt="اسم المتجر. اكتب اسم متجرك." />
      <Paint
        src={artwork.v06Link}
        alt="رابط المتجر. اكتب رابط متجرك. مثال: yourplatform.com/yourstore."
      />
      <div className={styles.pair}>
        <Paint
          src={artwork.v06Cover}
          alt="صورة غلاف المتجر. الصيغ JPG وJPEG وPNG وGIF. الحد الأقصى 3.1 ميجابايت."
        />
        <Paint
          src={artwork.v06Logo}
          alt="شعار المتجر. الصيغ JPG وJPEG وPNG وGIF. الحد الأقصى 3.1 ميجابايت."
        />
      </div>
      <Paint src={artwork.v06Summary} alt="وصف المتجر. اكتب وصف مختصر." />
    </div>
  );
}

function AddressPreview({ artwork, english }: PreviewProps) {
  if (english) {
    return (
      <div className={styles.fields}>
        <PreviewField label="Country or region" example="Indonesia" />
        <div className={styles.pair}>
          <PreviewField label="City" example="Select a city" />
          <PreviewField label="Postal code" example="Enter your postal code" />
        </div>
        <PreviewField label="Building type" example="House" />
        <PreviewField
          label="Building number"
          example="Enter the number if available"
        />
        <PreviewField label="Full address" example="Enter your full address" />
      </div>
    );
  }
  return (
    <div className={styles.fields}>
      <Paint src={artwork.v07Country} alt="الدولة أو المنطقة. إندونيسيا." />
      <div className={styles.pair}>
        <Paint src={artwork.v07City} alt="المدينة. اختر المدينة." />
        <Paint src={artwork.v07Postal} alt="الرمز البريدي. أدخل الرمز." />
      </div>
      <Paint src={artwork.v07BuildingType} alt="نوع المبنى. منزل." />
      <Paint
        src={artwork.v07BuildingNumber}
        alt="رقم المبنى. أدخل الرقم إذا كان موجودًا."
      />
      <Paint
        src={artwork.v07Address}
        alt="العنوان الكامل. أدخل عنوانك الكامل."
      />
    </div>
  );
}

function DocumentsPreview({ artwork, english }: PreviewProps) {
  if (english) {
    return (
      <div className={styles.documents}>
        <PreviewField label="Document upload preview" example="Up to 5 GB" />
        <PreviewField label="Sample PDF · 32 KB" example="90% complete" />
        <PreviewField label="Sample PDF · 32 MB" />
      </div>
    );
  }
  return (
    <div className={styles.documents}>
      <Paint
        src={artwork.v08DropZone}
        alt="منطقة رفع المستندات في العرض التجريبي. السعة الموضحة 5 جيجابايت."
      />
      <Paint
        src={artwork.v08Pending}
        alt="نموذج ملف PDF بحجم 32 كيلو بايت. التقدم 90٪."
      />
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
  english,
  artwork,
  onAdvance,
  onBack,
  onRestart,
  headingRef,
}: SetupStepsProps) {
  const screen = copy[stage];
  const [title, description, action] = englishCopy[stage];
  const Preview = stage === "complete" ? null : previews[stage];

  return (
    <section
      className={stage === "complete" ? styles.completion : styles.panel}
      aria-label={english ? "Store setup demo" : "عرض تجريبي لإعداد المتجر"}
    >
      {stage === "complete" && (
        <div className={styles.success}>
          <Paint src={artwork.v09Success} />
        </div>
      )}
      <div className={styles.intro}>
        <h1 ref={headingRef} tabIndex={-1}>
          {english ? (
            title
          ) : (
            <Paint src={artwork[screen.title[0]]} alt={screen.title[1]} />
          )}
        </h1>
        <p>
          {english ? (
            description
          ) : (
            <Paint
              src={artwork[screen.description[0]]}
              alt={screen.description[1]}
            />
          )}
        </p>
      </div>
      {Preview && <Preview artwork={artwork} english={english} />}
      <div className={styles.actions}>
        {screen.back && (
          <Action label={english ? "Back" : "رجوع"} onClick={onBack} secondary>
            {english ? "Back" : <Paint src={artwork[screen.back]} />}
          </Action>
        )}
        <Action
          label={english ? action : screen.action[1]}
          onClick={stage === "complete" ? onRestart : onAdvance}
        >
          {english ? action : <Paint src={artwork[screen.action[0]]} />}
        </Action>
      </div>
    </section>
  );
}
