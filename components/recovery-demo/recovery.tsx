"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { copy } from "./copy";
import styles from "./recovery.module.css";

const sampleCode = "12345";
const samples = ["Example-A1!", "Example-B2!"];
const emptyCode = () => Array<string>(sampleCode.length).fill("");

type Locale = keyof typeof copy;
type Labels = (typeof copy)[Locale];
type Step = "code" | "password" | "complete";

function Art({
  name,
  size,
  width = size,
  alt = "",
}: {
  name: string;
  size: number;
  width?: number;
  alt?: string;
}) {
  /* eslint-disable-next-line @next/next/no-img-element */
  return (
    <img
      src={`/design/recovery-demo/${name}.webp`}
      width={width}
      height={size}
      alt={alt}
    />
  );
}

function normalizeDigits(value: string) {
  return value
    .replace(/[٠-٩۰-۹]/g, (digit) => {
      const codePoint = digit.charCodeAt(0);
      const zero = codePoint >= 0x6f0 ? 0x6f0 : 0x660;
      return String(codePoint - zero);
    })
    .replace(/[^0-9]/g, "");
}

function SampleField({
  id,
  label,
  index,
  onSelect,
  labels,
  error,
}: {
  id: string;
  label: string;
  index: string;
  onSelect: (value: string) => void;
  labels: Labels;
  error: boolean;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.selectBox}>
        <select
          id={id}
          value={index}
          onChange={(event) => onSelect(event.target.value)}
          aria-invalid={error || undefined}
          aria-describedby={error ? "recovery-message" : undefined}
        >
          <option value="">{labels.choose}</option>
          {samples.map((sample, position) => (
            <option key={sample} value={position}>
              {position === 0 ? labels.firstSample : labels.secondSample}
              {visible ? ` — ${sample}` : " — •••••••••••"}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={`${visible ? labels.hide : labels.show} · ${label}`}
          onClick={() => setVisible(!visible)}
        >
          <Art name={visible ? "eye-open" : "eye-closed"} size={20} />
        </button>
      </div>
    </div>
  );
}

export function RecoveryDemo({
  initialLocale,
  signInEnabled,
}: {
  initialLocale: Locale;
  signInEnabled: boolean;
}) {
  const [locale, setLocale] = useState(initialLocale);
  const [step, setStep] = useState<Step>("code");
  const [digits, setDigits] = useState(emptyCode);
  const [sample, setSample] = useState("");
  const [repeat, setRepeat] = useState("");
  const [message, setMessage] = useState<
    "fixed" | "resent" | "codeError" | "selectError" | "matchError" | null
  >(null);
  const digitInputs = useRef<Array<HTMLInputElement | null>>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);
  const labels = copy[locale];

  useEffect(() => {
    if (focusHeading.current) {
      heading.current?.focus();
      focusHeading.current = false;
    }
  }, [step]);

  function goTo(next: Step) {
    focusHeading.current = true;
    setMessage(null);
    setStep(next);
  }

  function enterDigits(start: number, value: string) {
    const next = normalizeDigits(value);
    if (value && !next) return;
    const updated = [...digits];
    if (next) {
      [...next.slice(0, digits.length - start)].forEach((digit, offset) => {
        updated[start + offset] = digit;
      });
      digitInputs.current[
        Math.min(start + next.length, digits.length - 1)
      ]?.focus();
    } else {
      updated[start] = "";
    }
    setMessage(null);
    setDigits(updated);
  }

  function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (digits.join("") !== sampleCode) {
      setMessage("codeError");
      digitInputs.current[0]?.focus();
      return;
    }
    goTo("password");
  }

  function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sample || !repeat) {
      setMessage("selectError");
    } else if (sample !== repeat) {
      setMessage("matchError");
    } else {
      setSample("");
      setRepeat("");
      goTo("complete");
    }
  }

  function restart() {
    setDigits(emptyCode());
    goTo("code");
  }

  const codeError = message === "codeError";
  const passwordError = message === "selectError" || message === "matchError";
  const [codeBefore, codeAfter] = labels.codeDescription.split("{code}");
  const description =
    step === "code" ? (
      <>
        {codeBefore}
        <bdi>{sampleCode}</bdi>
        {codeAfter}
      </>
    ) : step === "password" ? (
      labels.passwordDescription
    ) : (
      signInEnabled ? labels.completeWithReturn : labels.completeDescription
    );
  const title =
    step === "code"
      ? labels.codeTitle
      : step === "password"
        ? labels.passwordTitle
        : labels.completeTitle;

  return (
    <div
      className={styles.shell}
      dir={locale === "ar" ? "rtl" : "ltr"}
      lang={locale}
    >
      <header className={styles.header}>
        <Art name="logo" size={40} width={115} alt="Souqak" />
        <button
          type="button"
          className={styles.language}
          onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
        >
          {locale === "ar" && <Art name="flag-us" size={20} />}
          <span lang="ar">{labels.language}</span>
          <Art name="language-chevron" size={16} />
        </button>
      </header>
      <main className={styles.main}>
        <div className={styles.stage}>
          <section
            className={`${styles.card} ${styles[step]}`}
            aria-labelledby="recovery-title"
          >
            {step === "complete" && <Art name="complete" size={180} />}
            <div className={styles.intro}>
              <h1 id="recovery-title" tabIndex={-1} ref={heading}>
                {title}
              </h1>
              <p>{description}</p>
            </div>
            {step === "code" && (
              <form
                onSubmit={submitCode}
                className={styles.codeForm}
                autoComplete="off"
              >
                <div className={styles.destination}>
                  <Art name="mail" size={20} />
                  <bdi aria-label={labels.destination}>
                    sample@example.invalid
                  </bdi>
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label={labels.edit}
                    onClick={() => setMessage("fixed")}
                  >
                    <Art name="edit" size={20} />
                  </button>
                </div>
                <div
                  className={styles.digits}
                  role="group"
                  aria-label={labels.codeGroup}
                  dir="ltr"
                >
                  {digits.map((digit, index) => (
                    <input
                      key={index}
                      ref={(node) => {
                        digitInputs.current[index] = node;
                      }}
                      aria-label={`${labels.digit} ${index + 1}`}
                      aria-invalid={codeError || undefined}
                      aria-describedby={
                        codeError ? "recovery-message" : undefined
                      }
                      inputMode="numeric"
                      autoComplete="off"
                      value={digit}
                      onFocus={(event) => event.currentTarget.select()}
                      onChange={(event) =>
                        enterDigits(index, event.target.value.slice(-1))
                      }
                      onPaste={(event) => {
                        event.preventDefault();
                        enterDigits(index, event.clipboardData.getData("text"));
                      }}
                      onKeyDown={(event) => {
                        const previous =
                          event.key === "ArrowLeft" ||
                          (event.key === "Backspace" && !digit);
                        const target = previous
                          ? index - 1
                          : event.key === "ArrowRight"
                            ? index + 1
                            : index;
                        if (target !== index && digitInputs.current[target]) {
                          event.preventDefault();
                          digitInputs.current[target]?.focus();
                        }
                      }}
                    />
                  ))}
                </div>
                <p
                  className={styles.codeMessage}
                  id="recovery-message"
                  role="status"
                >
                  {message && labels[message]}
                </p>
                <button className={styles.primary} type="submit">
                  {labels.next}
                </button>
                <button
                  className={styles.secondary}
                  type="button"
                  onClick={() => setMessage("resent")}
                >
                  {labels.resend}
                </button>
              </form>
            )}
            {step === "password" && (
              <form
                className={styles.passwordForm}
                onSubmit={submitPassword}
                autoComplete="off"
              >
                <SampleField
                  id="demo-password"
                  label={labels.password}
                  labels={labels}
                  index={sample}
                  error={message === "selectError" && !sample}
                  onSelect={(value) => {
                    setSample(value);
                    setMessage(null);
                  }}
                />
                <p
                  id="recovery-message"
                  className={styles.passwordMessage}
                  role="status"
                >
                  {message && labels[message]}
                </p>
                <div className={styles.terms}>
                  <div
                    className={styles.strength}
                    data-filled={Boolean(sample)}
                    dir="ltr"
                  >
                    <span dir={locale === "ar" ? "rtl" : "ltr"}>
                      {sample ? labels.strong : labels.strength}
                    </span>
                    {[0, 1, 2, 3].map((bar) => (
                      <i key={bar} aria-hidden="true" />
                    ))}
                  </div>
                  <ul aria-label={labels.strength}>
                    {labels.terms.map((term) => (
                      <li key={term}>
                        {sample ? (
                          <Art name="check" size={16} />
                        ) : (
                          <span aria-hidden="true">○</span>
                        )}
                        {term}
                      </li>
                    ))}
                  </ul>
                </div>
                <SampleField
                  id="demo-repeat"
                  label={labels.repeat}
                  labels={labels}
                  index={repeat}
                  error={passwordError}
                  onSelect={(value) => {
                    setRepeat(value);
                    setMessage(null);
                  }}
                />
                <button className={styles.primary} type="submit">
                  {labels.confirm}
                </button>
              </form>
            )}
            {step === "complete" &&
              (signInEnabled ? (
                <a className={styles.primary} href={`/demo/sign-in?lang=${locale}`}>
                  {labels.signIn}
                </a>
              ) : (
                <button className={styles.primary} type="button" disabled>
                  {labels.signIn}
                </button>
              ))}
          </section>
          <aside className={styles.notice}>
            {step === "password" && (
              <button type="button" onClick={() => goTo("code")}>
                {labels.back}
              </button>
            )}
            {step === "complete" && (
              <button type="button" onClick={restart}>
                {labels.restart}
              </button>
            )}
            <p>{labels.demo}</p>
          </aside>
        </div>
      </main>
    </div>
  );
}
