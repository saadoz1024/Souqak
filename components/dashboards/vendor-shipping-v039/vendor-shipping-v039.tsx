"use client";

import { useId, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  ChevronDown,
  CreditCard,
  Eye,
  EyeOff,
  IdCard,
  Info,
  KeyRound,
  Lightbulb,
  Lock,
  LogOut,
  Palette,
  Search,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Store,
  Truck,
  User,
  Wifi,
} from "lucide-react";
import { copy, type Lang } from "./copy.ts";
import styles from "./vendor-shipping-v039.module.css";

/**
 * V039: Dune Link Demo connection details, step 2 of 3. A synthetic draft with no route.
 * Values stay in component state and are never submitted or stored. The shell around
 * the content is an inert copy for frame comparison; the real shell replaces it on mount.
 */
export default function VendorShippingV039({
  lang,
  onToggleLanguage,
  onCancel,
}: {
  lang: Lang;
  onToggleLanguage?: () => void;
  /** Pass only when there is a safe previous screen. Without it, Cancel is disabled. */
  onCancel?: () => void;
}) {
  const t = copy[lang];
  const reason = useId();
  const Back = lang === "ar" ? ArrowRight : ArrowLeft;

  return (
    <div
      className={styles.frame}
      dir={lang === "ar" ? "rtl" : "ltr"}
      lang={lang}
      data-testid="v039"
    >
      <header className={styles.header}>
        <div className={styles.topBar}>
          <nav aria-label={t.topName}>
            {t.top.map((name) => (
              <Off key={name}>{name}</Off>
            ))}
          </nav>
          <button
            type="button"
            dir="ltr"
            className={styles.language}
            aria-label={t.toggleName}
            disabled={!onToggleLanguage}
            onClick={onToggleLanguage}
          >
            <span>{t.toggle}</span>
            <ChevronDown aria-hidden="true" size={16} />
          </button>
        </div>
        <div className={styles.mainBar}>
          <strong className={styles.logo}>{t.brand}</strong>
          <div className={styles.search}>
            <Off>
              {t.categories}
              <ChevronDown aria-hidden="true" size={16} />
            </Off>
            <Search aria-hidden="true" size={20} />
            <input
              type="search"
              disabled
              aria-label={t.search}
              placeholder={t.search}
            />
          </div>
          <div className={styles.tools}>
            <Off className={styles.tool} label={t.cart}>
              <ShoppingCart aria-hidden="true" size={22} />
              <b aria-hidden="true">0</b>
            </Off>
            <Off className={styles.tool} label={t.alerts}>
              <Bell aria-hidden="true" size={22} />
              <b aria-hidden="true">0</b>
            </Off>
            <Off className={styles.tool} label={t.account}>
              <User aria-hidden="true" size={22} />
            </Off>
          </div>
        </div>
      </header>

      <div className={styles.body}>
        <nav className={styles.side} aria-label={t.navName}>
          <Off className={styles.back}>
            <Back aria-hidden="true" size={18} />
            {t.back}
          </Off>
          <Off>
            <Store aria-hidden="true" size={20} />
            {t.storeData}
          </Off>
          <Off>
            <CreditCard aria-hidden="true" size={20} />
            {t.plans}
          </Off>
          <Off className={styles.section}>
            <Truck aria-hidden="true" size={20} />
            {t.shipping}
            <ChevronDown aria-hidden="true" size={18} />
          </Off>
          <div className={styles.sub}>
            <Off>{t.shippingSettings}</Off>
            <Off className={styles.current} current>
              {t.companies}
            </Off>
            <Off>{t.areas}</Off>
          </div>
          <Off>
            <Bell aria-hidden="true" size={20} />
            {t.notifications}
          </Off>
          <Off>
            <ShieldCheck aria-hidden="true" size={20} />
            {t.security}
          </Off>
          <Off>
            <Palette aria-hidden="true" size={20} />
            {t.appearance}
          </Off>
          <Off className={styles.signOut}>
            <LogOut aria-hidden="true" size={20} />
            {t.signOut}
          </Off>
        </nav>

        <main className={styles.main}>
          <div className={styles.content}>
            <h1>{t.title}</h1>
            <nav aria-label={t.trailName}>
              <ol className={styles.trail}>
                {t.trail.map((name, index) => (
                  <li
                    key={name}
                    aria-current={index === 2 ? "page" : undefined}
                  >
                    {name}
                  </li>
                ))}
              </ol>
            </nav>

            <div className={styles.stepCard}>
              <ol className={styles.steps} aria-label={t.stepsName}>
                {t.steps.map((name, index) => (
                  <li
                    key={name}
                    aria-current={index === 1 ? "step" : undefined}
                    data-state={["done", "current", "next"][index]}
                  >
                    <span>{(index + 1).toString()}</span>
                    {name}
                  </li>
                ))}
              </ol>
            </div>

            <div className={styles.columns}>
              <section
                className={styles.card}
                aria-labelledby={reason + "company"}
              >
                <div className={styles.company}>
                  <div>
                    <h2 id={reason + "company"} dir="ltr">
                      {t.company}
                    </h2>
                    <p>{t.intro}</p>
                  </div>
                  <span className={styles.carrier} aria-hidden="true">
                    DEMO
                  </span>
                </div>
                <div className={styles.fields}>
                  <Field
                    label={t.apiKey}
                    holder={t.apiKeyHolder}
                    hint={t.apiKeyHint}
                    icon={<KeyRound aria-hidden="true" size={18} />}
                  />
                  <Field
                    label={t.secret}
                    holder={t.secretHolder}
                    hint={t.secretHint}
                    icon={<Lock aria-hidden="true" size={18} />}
                    reveal={t}
                  />
                  <Field
                    label={t.number}
                    holder={t.numberHolder}
                    hint={t.numberHint}
                    icon={<Lock aria-hidden="true" size={18} />}
                    reveal={t}
                  />
                  <Field
                    label={t.nickname}
                    holder={t.nicknameHolder}
                    icon={<IdCard aria-hidden="true" size={18} />}
                    reveal={t}
                    longHolder
                  />
                </div>
              </section>

              <div className={styles.aside}>
                <section
                  className={styles.help}
                  aria-labelledby={reason + "help"}
                >
                  <div className={styles.lead}>
                    <Info aria-hidden="true" size={20} />
                    <div>
                      <h2 id={reason + "help"}>{t.helpTitle}</h2>
                      <p>{t.helpIntro}</p>
                    </div>
                  </div>
                  <ul>
                    {[Settings, KeyRound, User].map((Icon, index) => (
                      <li key={t.help[index][0]}>
                        <Icon aria-hidden="true" size={20} />
                        <div>
                          <strong>{t.help[index][0]}</strong>
                          <span>{t.help[index][1]}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
                <section
                  className={styles.note}
                  aria-labelledby={reason + "note"}
                >
                  <div className={styles.lead}>
                    <Lightbulb aria-hidden="true" size={20} />
                    <h2 id={reason + "note"}>{t.noteTitle}</h2>
                  </div>
                  <p>{t.note}</p>
                </section>
              </div>
            </div>
          </div>

          <div className={styles.actions}>
            <button
              type="button"
              className={styles.primary}
              disabled
              aria-describedby={reason}
            >
              <Wifi aria-hidden="true" size={18} />
              {t.test}
            </button>
            <button
              type="button"
              className={styles.secondary}
              disabled={!onCancel}
              onClick={onCancel}
              aria-describedby={reason}
            >
              {t.cancel}
            </button>
            <p id={reason}>{t.unavailable}</p>
          </div>
        </main>
      </div>
    </div>
  );
}

/** A destination or control that the source shows but this draft cannot offer. */
function Off({
  children,
  className,
  label,
  current,
}: {
  children: ReactNode;
  className?: string;
  label?: string;
  current?: boolean;
}) {
  return (
    <button
      type="button"
      className={className}
      disabled
      aria-label={label}
      aria-current={current ? "page" : undefined}
    >
      {children}
    </button>
  );
}

function Field({
  label,
  holder,
  hint,
  icon,
  reveal,
  longHolder,
}: {
  label: string;
  holder: string;
  hint?: string;
  icon: ReactNode;
  reveal?: { show: string; hide: string };
  /** The placeholder does not fit a phone, so repeat it under the field there. */
  longHolder?: boolean;
}) {
  const id = useId();
  const [value, setValue] = useState("");
  const [visible, setVisible] = useState(false);

  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.control}>
        {icon}
        <input
          id={id}
          type={reveal && !visible ? "password" : "text"}
          // Typed keys are Latin; the empty field keeps the page direction for its placeholder.
          dir={value ? "ltr" : undefined}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={holder}
          aria-describedby={hint ? id + "hint" : undefined}
          autoComplete={reveal ? "new-password" : "off"}
          autoCapitalize="none"
          spellCheck={false}
        />
        {reveal && (
          <button
            type="button"
            aria-label={(visible ? reveal.hide : reveal.show) + " " + label}
            aria-controls={id}
            onClick={() => setVisible(!visible)}
          >
            {visible ? (
              <EyeOff aria-hidden="true" size={18} />
            ) : (
              <Eye aria-hidden="true" size={18} />
            )}
          </button>
        )}
      </div>
      {hint && <p id={id + "hint"}>{hint}</p>}
      {longHolder && <p className={styles.phoneOnly}>{holder}</p>}
    </div>
  );
}
