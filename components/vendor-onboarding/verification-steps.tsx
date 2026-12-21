"use client";

import {
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
  type RefObject,
} from "react";
import type { VerificationArtwork } from "./artwork";
import styles from "./verification-steps.module.css";

const activities = [
  [
    "electronics",
    "الإلكترونيات",
    "v05ElectronicsIcon",
    "v05ElectronicsLabel",
    false,
  ],
  [
    "fashion",
    "الأزياء والإكسسوارات",
    "v05FashionIcon",
    "v05FashionLabel",
    true,
  ],
  ["home", "المنزل والمعيشة", "v05HomeIcon", "v05HomeLabel", false],
  [
    "sports",
    "الرياضة في الهواء الطلق",
    "v05SportsIcon",
    "v05SportsLabel",
    true,
  ],
  ["beauty", "الجمال والصحة", "v05BeautyIcon", "v05BeautyLabel", true],
  ["grocery", "البقالة", "v05GroceryIcon", "v05GroceryLabel", false],
  [
    "grocery-english",
    "Groceries",
    "v05GroceryEnglishIcon",
    "v05GroceryEnglishLabel",
    false,
  ],
  ["toys", "Toys & Baby", "v05ToysIcon", "v05ToysLabel", false],
] as const;

export type Activity = (typeof activities)[number][0];
export const initialActivities = activities
  .filter((row) => row[4])
  .map((row) => row[0]);

const englishActivities: Record<Activity, string> = {
  electronics: "Electronics",
  fashion: "Fashion & accessories",
  home: "Home & living",
  sports: "Outdoor sports",
  beauty: "Beauty & health",
  grocery: "Grocery",
  "grocery-english": "Groceries",
  toys: "Toys & Baby",
};

type Props = {
  stage: "verification" | "activity";
  english: boolean;
  artwork: VerificationArtwork;
  onAdvance: () => void;
  selectedActivities: readonly Activity[];
  onActivityChange: (activity: Activity, selected: boolean) => void;
  activityScroll: RefObject<number>;
  headingRef: Ref<HTMLHeadingElement>;
};

function Paint({ src, alt = "" }: { src: string; alt?: string }) {
  return <img src={src} alt={alt} draggable={false} />;
}

type BodyProps = Pick<Props, "artwork" | "english" | "onAdvance">;

function VerificationBody({ artwork, english, onAdvance }: BodyProps) {
  return (
    <>
      <div className={styles.email}>
        <Paint
          src={artwork.v04Edit}
          alt={
            english
              ? "Email editing is unavailable"
              : "تعديل البريد الإلكتروني غير متاح"
          }
        />
        <bdi>vendor@example.test</bdi>
        <Paint src={artwork.v04Email} />
      </div>
      <div
        className={styles.code}
        role="img"
        aria-label={
          english
            ? "Demo verification code boxes"
            : "خانات رمز التحقق في العرض التجريبي"
        }
      >
        {(
          [
            "v04Code",
            "v04CodeActive",
            "v04CodeFilled",
            "v04CodeFilled",
            "v04CodeFilled",
          ] as const
        ).map((cell, index) => (
          <span className={styles.codeCell} key={index}>
            <Paint src={artwork[cell]} />
            {cell === "v04CodeFilled" && <span className={styles.codeMark} />}
          </span>
        ))}
      </div>
      <div className={styles.verificationActions}>
        <button
          className={styles.primary}
          type="button"
          aria-label={
            english
              ? "Confirm and continue in the demo"
              : "تأكيد واستمرار في العرض التجريبي"
          }
          onClick={onAdvance}
        >
          {english ? "Confirm" : <Paint src={artwork.v04Confirm} />}
        </button>
        <button
          className={styles.resend}
          type="button"
          aria-label={
            english
              ? "Resend code unavailable in this demo"
              : "إعادة إرسال الرمز غير متاحة في العرض التجريبي"
          }
          disabled
        >
          {english ? "Resend code" : <Paint src={artwork.v04Resend} />}
        </button>
      </div>
    </>
  );
}

function ActivityBody({
  artwork,
  english,
  onAdvance,
  selectedActivities,
  onActivityChange,
  activityScroll,
}: BodyProps &
  Pick<Props, "selectedActivities" | "onActivityChange" | "activityScroll">) {
  const [atStart, setAtStart] = useState(true);
  const list = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;

    element.scrollTop = activityScroll.current;
    setAtStart(element.scrollTop === 0);
  }, [activityScroll]);

  return (
    <>
      <div className={styles.options}>
        <div
          ref={list}
          className={styles.activityList}
          role="group"
          aria-label={english ? "Activity options" : "خيارات النشاط"}
          onScroll={(event) => {
            activityScroll.current = event.currentTarget.scrollTop;
            setAtStart(activityScroll.current === 0);
          }}
        >
          {activities.map(([key, label, icon, lettering]) => (
            <label
              className={
                english || key === "toys"
                  ? `${styles.option} ${styles.englishOption}`
                  : styles.option
              }
              key={key}
              lang={
                key === "toys" || key === "grocery-english" ? "en" : undefined
              }
            >
              <input
                type="checkbox"
                aria-label={english ? englishActivities[key] : label}
                checked={selectedActivities.includes(key)}
                onChange={(event) =>
                  onActivityChange(key, event.currentTarget.checked)
                }
              />
              <span className={styles.check}>
                <Paint
                  src={
                    key === "toys" || key === "grocery-english"
                      ? artwork.v05UncheckedEnglish
                      : artwork.v05Unchecked
                  }
                />
                <Paint src={artwork.v05Checked} />
              </span>
              <span className={styles.optionLabel}>
                {english ? (
                  englishActivities[key]
                ) : (
                  <Paint src={artwork[lettering]} />
                )}
              </span>
              <span className={styles.optionIcon}>
                <Paint src={artwork[icon]} />
              </span>
            </label>
          ))}
        </div>
        {atStart && (
          <div className={styles.fade}>
            <Paint src={artwork.v05Fade} />
          </div>
        )}
      </div>
      <button
        className={`${styles.primary} ${styles.next}`}
        type="button"
        aria-label={english ? "Next" : "التالي"}
        onClick={onAdvance}
      >
        {english ? "Next" : <Paint src={artwork.v05Next} />}
      </button>
    </>
  );
}

export function VerificationSteps({
  stage,
  english,
  artwork,
  onAdvance,
  headingRef,
  selectedActivities,
  onActivityChange,
  activityScroll,
}: Props) {
  const verifying = stage === "verification";
  return (
    <section
      className={`${styles.panel} ${verifying ? styles.verification : styles.activity}`}
    >
      <div className={styles.intro}>
        <h1 ref={headingRef} tabIndex={-1}>
          {english ? (
            verifying ? (
              "Verify your account"
            ) : (
              "Choose your business activity"
            )
          ) : verifying ? (
            <Paint src={artwork.v04Title} alt="تأكيد الحساب" />
          ) : (
            <Paint src={artwork.v05Title} alt="اختر نشاطك" />
          )}
        </h1>
        <p>
          {english ? (
            verifying ? (
              "The demo shows how an email verification step works."
            ) : (
              "Your selection helps us review your application."
            )
          ) : verifying ? (
            <Paint
              src={artwork.v04Description}
              alt="سنرسل رمز OTP إلى بريدك الإلكتروني لإعادة تعيين كلمة المرور الخاصة بك."
            />
          ) : (
            <Paint src={artwork.v05Description} alt="يساعدنا في مراجعة طلبك" />
          )}
        </p>
      </div>
      {verifying ? (
        <VerificationBody
          artwork={artwork}
          english={english}
          onAdvance={onAdvance}
        />
      ) : (
        <ActivityBody
          artwork={artwork}
          english={english}
          onAdvance={onAdvance}
          selectedActivities={selectedActivities}
          onActivityChange={onActivityChange}
          activityScroll={activityScroll}
        />
      )}
    </section>
  );
}
