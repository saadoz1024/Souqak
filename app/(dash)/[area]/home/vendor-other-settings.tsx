import { Bell, ChartPie, ChevronRight, CreditCard, Palette, ShieldCheck, Store, Truck } from "lucide-react";
import styles from "../../../../components/dashboards/vendor-home.module.css";
import { FactoryProtected } from "./factory-protected-request";
import css from "./vendor-other-settings.module.css";

/** The sections in the settings menu of V046 and V052 that have no page for a stored vendor. A new page moves its section out of here. */
const unbuilt = [
  { Icon: Store, ar: "بيانات المتجر", en: "Store details" },
  { Icon: CreditCard, ar: "الباقات والدفع", en: "Plans and payment" },
  { Icon: ChartPie, ar: "الملف الاستثماري", en: "Investment profile" },
  { Icon: Truck, ar: "الشحن", en: "Shipping" },
  { Icon: ShieldCheck, ar: "الأمان", en: "Security" },
  { Icon: Palette, ar: "المظهر", en: "Appearance" },
];

/** Where the other settings are. What is not built is only named: no link, no button. */
export function VendorOtherSettings({ lang, store, mayReadDetails }: { lang: "ar" | "en"; store: string; mayReadDetails: boolean }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return <FactoryProtected>
    <section className={`${styles.panel} ${css.other}`} aria-labelledby="other-settings">
      <h2 id="other-settings">{t("إعدادات أخرى", "Other settings")}</h2>
      {mayReadDetails && <a id="settings-store-details" className={css.row} href={`/vendor/home?tab=settings&store=${store}&view=details`}>
        <span className={styles.symbol}><Store size={20} aria-hidden="true" /></span>
        <strong>{t("بيانات المتجر", "Store details")}</strong>
        <ChevronRight className={styles.arrow} size={20} aria-hidden="true" />
      </a>}
      {/* The id: the keyboard comes back here after the session was checked. */}
      <a id="settings-preferences" className={css.row} href={`/vendor/home?tab=notifications&store=${store}&view=settings`}>
        <span className={styles.symbol}><Bell size={20} aria-hidden="true" /></span>
        <span>
          <strong>{t("تفضيلات الإشعارات", "Notification preferences")}</strong>
          <small>{t("هذه التفضيلات تخص حسابك، لا هذا المتجر وحده.", "These preferences belong to your account, not only to this store.")}</small>
        </span>
        <ChevronRight className={styles.arrow} size={20} aria-hidden="true" />
      </a>
      <p id="settings-unbuilt" className={css.unbuilt}>{t("غير متاحة في لوحة التحكم حاليًا:", "Not available in your dashboard at the moment:")}</p>
      {/* The role: Safari does not read a list without markers as a list. */}
      <ul role="list" className={css.names} aria-labelledby="settings-unbuilt">
        {unbuilt.filter(({ Icon }) => !mayReadDetails || Icon !== Store)
          .map(({ Icon, ar, en }) => <li key={en}><Icon size={18} aria-hidden="true" />{t(ar, en)}</li>)}
      </ul>
    </section>
  </FactoryProtected>;
}
