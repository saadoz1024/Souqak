// V040 (2026-12-21): isolated local review candidate. No route imports it.
// It holds no state and has no handlers, so nothing can be saved or sent.
import {
  Bell,
  ChevronDown,
  CreditCard,
  LogOut,
  MoveLeft,
  MoveRight,
  Package,
  Palette,
  Search,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
  Truck,
  User,
  type LucideIcon,
} from "lucide-react";
import { useId, type ReactNode } from "react";
import { shippingFixture, shippingText, type ShippingLocale } from "./fixture";
import styles from "./add-carrier.module.css";

/** A control the design shows but this preview cannot perform. */
function Off({
  className,
  label,
  children,
}: {
  className?: string;
  label?: string;
  children: ReactNode;
}) {
  return (
    <button type="button" className={className} aria-label={label} disabled>
      {children}
    </button>
  );
}

function NavItem({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <li>
      <Off className={styles.navItem}>
        <Icon aria-hidden="true" />
        <span>{label}</span>
      </Off>
    </li>
  );
}

function Section({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className={styles.section} aria-labelledby={id}>
      <h3 id={id}>
        <span className={styles.badgeIcon} aria-hidden="true">
          <Icon />
        </span>
        {title}
      </h3>
      {children}
    </section>
  );
}

function Choice({
  name,
  title,
  hint,
  selected = false,
  children,
}: {
  name: string;
  title: string;
  hint: string;
  selected?: boolean;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <div className={styles.choice}>
      <label className={styles.choiceHead}>
        <span>
          <strong id={`${id}-title`}>{title}</strong>
          <small id={`${id}-hint`}>{hint}</small>
        </span>
        <input
          type="radio"
          name={name}
          defaultChecked={selected}
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-hint`}
        />
      </label>
      {children}
    </div>
  );
}

export function VendorShippingAddCarrier({
  locale,
}: {
  locale: ShippingLocale;
}) {
  const text = shippingText[locale];
  const id = useId();
  const BackArrow = locale === "ar" ? MoveRight : MoveLeft;

  return (
    <div
      className={styles.screen}
      lang={locale}
      dir={locale === "ar" ? "rtl" : "ltr"}
    >
      <header className={styles.header}>
        <div className={styles.topBar}>
          <ul>
            {text.topLinks.map((link) => (
              <li key={link}>
                <Off>{link}</Off>
              </li>
            ))}
          </ul>
          <Off
            className={styles.language}
            label={text.language + ": " + text.languageLabel}
          >
            {text.language}
            <ChevronDown aria-hidden="true" />
          </Off>
        </div>
        <div className={styles.mainBar}>
          <p className={styles.brand}>
            <ShoppingBag aria-hidden="true" />
            {text.brand}
          </p>
          <div className={styles.search}>
            <Off className={styles.categories}>
              {text.categories}
              <ChevronDown aria-hidden="true" />
            </Off>
            <Search aria-hidden="true" />
            <input
              aria-label={text.search}
              placeholder={text.search}
              disabled
            />
          </div>
          <div className={styles.tools}>
            <Off label={text.account}>
              <User aria-hidden="true" />
            </Off>
            <Off label={`${text.notices}: ${shippingFixture.noticeCount}`}>
              <Bell aria-hidden="true" />
              <b aria-hidden="true">{shippingFixture.noticeCount}</b>
            </Off>
            <Off label={`${text.cart}: ${shippingFixture.cartCount}`}>
              <ShoppingCart aria-hidden="true" />
              <b aria-hidden="true">{shippingFixture.cartCount}</b>
            </Off>
          </div>
        </div>
      </header>

      <div className={styles.body}>
        <nav className={styles.sidebar} aria-label={text.sidebar}>
          <Off className={styles.back}>
            <BackArrow aria-hidden="true" />
            {text.back}
          </Off>
          <ul>
            <NavItem icon={Store} label={text.store} />
            <NavItem icon={CreditCard} label={text.billing} />
            <li>
              <Off className={`${styles.navItem} ${styles.current}`}>
                <Truck aria-hidden="true" />
                <span>{text.shipping}</span>
                <ChevronDown aria-hidden="true" />
              </Off>
              <ul className={styles.subNav}>
                <li>
                  <Off>{text.shippingSettings}</Off>
                </li>
                <li aria-current="page">
                  <Off>{text.carriers}</Off>
                </li>
                <li>
                  <Off>{text.zones}</Off>
                </li>
              </ul>
            </li>
            <NavItem icon={Bell} label={text.notifications} />
            <NavItem icon={ShieldCheck} label={text.security} />
            <NavItem icon={Palette} label={text.appearance} />
          </ul>
          <Off className={styles.signOut}>
            <LogOut aria-hidden="true" />
            {text.signOut}
          </Off>
        </nav>

        <div className={styles.column}>
          <main className={styles.main}>
            <div className={styles.heading}>
              <h1>{text.title}</h1>
              <nav aria-label={text.breadcrumb}>
                <ol>
                  <li>{text.shipping}</li>
                  <li>{text.carriers}</li>
                  <li aria-current="page">{text.breadcrumbAdd}</li>
                </ol>
              </nav>
            </div>

            <ol className={styles.steps} aria-label={text.progress}>
              <li aria-current="step">
                <span>1</span>
                {text.stepDetails}
              </li>
              <li>
                <span>2</span>
                {text.stepConfirm}
              </li>
            </ol>

            <div className={styles.card}>
              <div className={styles.cardHead}>
                <h2>{text.formTitle}</h2>
                <p>{text.formHint}</p>
              </div>

              <Section icon={Package} title={text.company}>
                <div className={styles.fields}>
                  <label>
                    {text.companyName}
                    <input
                      autoComplete="off"
                      placeholder={text.companyExample}
                    />
                  </label>
                  <label>
                    {text.phone}
                    <input
                      type="tel"
                      autoComplete="off"
                      placeholder={shippingFixture.phone}
                    />
                  </label>
                  <label>
                    {text.email}
                    <input
                      type="email"
                      autoComplete="off"
                      placeholder={shippingFixture.email}
                    />
                  </label>
                </div>
              </Section>

              <Section icon={Truck} title={text.rates}>
                <div
                  className={styles.rates}
                  role="radiogroup"
                  aria-label={text.rates}
                >
                  <Choice
                    name={`${id}rate`}
                    title={text.flat}
                    hint={text.flatHint}
                    selected
                  >
                    <label className={styles.price}>
                      <span className={styles.hidden}>{text.price}</span>
                      <b aria-hidden="true">{text.currency}</b>
                      <input
                        inputMode="decimal"
                        autoComplete="off"
                        defaultValue={shippingFixture.price}
                      />
                    </label>
                  </Choice>
                  <Choice
                    name={`${id}rate`}
                    title={text.byZone}
                    hint={text.byZoneHint}
                  />
                  <Choice
                    name={`${id}rate`}
                    title={text.free}
                    hint={text.freeHint}
                  />
                </div>
              </Section>

              <Section icon={Package} title={text.fulfilment}>
                <div
                  className={styles.methods}
                  role="radiogroup"
                  aria-label={text.fulfilment}
                >
                  <Choice
                    name={`${id}method`}
                    title={text.checkout}
                    hint={text.checkoutHint}
                    selected
                  />
                  <Choice
                    name={`${id}method`}
                    title={text.manual}
                    hint={text.manualHint}
                  />
                </div>
              </Section>

              <Section icon={Package} title={text.notes}>
                <textarea
                  className={styles.notes}
                  aria-label={text.notes}
                  placeholder={text.notesHint}
                />
              </Section>
            </div>
          </main>

          <footer className={styles.actions}>
            <p id={`${id}why`}>{text.unavailable}</p>
            <button type="button" disabled aria-describedby={`${id}why`}>
              {text.cancel}
            </button>
            <button
              type="button"
              className={styles.primary}
              disabled
              aria-describedby={`${id}why`}
            >
              {text.save}
            </button>
          </footer>
        </div>
      </div>
    </div>
  );
}
