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

type Props = {
  stage: "verification" | "activity";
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

type BodyProps = Pick<Props, "artwork" | "onAdvance">;

function VerificationBody({ artwork, onAdvance }: BodyProps) {
  return (
    <>
      <div className={styles.email}>
        <Paint src={artwork.v04Edit} alt="تعديل البريد الإلكتروني غير متاح" />
        <bdi>vendor@example.test</bdi>
        <Paint src={artwork.v04Email} />
      </div>
      <div
        className={styles.code}
        role="img"
        aria-label="خانات رمز التحقق في العرض التجريبي"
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
          aria-label="تأكيد واستمرار في العرض التجريبي"
          onClick={onAdvance}
        >
          <Paint src={artwork.v04Confirm} />
        </button>
        <button
          className={styles.resend}
          type="button"
          aria-label="إعادة إرسال الرمز غير متاحة في العرض التجريبي"
          disabled
        >
          <Paint src={artwork.v04Resend} />
        </button>
      </div>
    </>
  );
}

function ActivityBody({
  artwork,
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
          aria-label="خيارات النشاط"
          onScroll={(event) => {
            activityScroll.current = event.currentTarget.scrollTop;
            setAtStart(activityScroll.current === 0);
          }}
        >
          {activities.map(([key, label, icon, lettering]) => (
            <label
              className={
                key === "toys"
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
                aria-label={label}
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
                <Paint src={artwork[lettering]} />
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
        aria-label="التالي"
        onClick={onAdvance}
      >
        <Paint src={artwork.v05Next} />
      </button>
    </>
  );
}

export function VerificationSteps({
  stage,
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
      lang="ar"
      dir="rtl"
    >
      <div className={styles.intro}>
        <h1 ref={headingRef} tabIndex={-1}>
          {verifying ? (
            <Paint src={artwork.v04Title} alt="تأكيد الحساب" />
          ) : (
            <Paint src={artwork.v05Title} alt="اختر نشاطك" />
          )}
        </h1>
        <p>
          {verifying ? (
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
        <VerificationBody artwork={artwork} onAdvance={onAdvance} />
      ) : (
        <ActivityBody
          artwork={artwork}
          onAdvance={onAdvance}
          selectedActivities={selectedActivities}
          onActivityChange={onActivityChange}
          activityScroll={activityScroll}
        />
      )}
    </section>
  );
}
