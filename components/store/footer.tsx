import type { Locale } from "../../lib/catalog";
import { contactLink, type HelpContact } from "../../lib/help";
import { storefrontPages } from "../../lib/storefront-pages";
import styles from "./footer.module.css";

/** The approved shop footer (W001). A name of the drawing without a page behind it is left out, and so is the
 * newsletter: nothing sends one. Phone and mail are the ones staff published. */
export function StoreFooter({ lang, contacts }: { lang: Locale; contacts: readonly HelpContact[] }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const columns = [
    { title: t("استكشاف", "Explore"), links: [
      { href: "/help", name: t("مركز المساعدة", "Help centre") },
      { href: "/account/orders", name: t("تتبع طلبك", "Track your order") },
      { href: "/returns", name: t("المرتجعات والاستردادات", "Returns and refunds") },
      { href: "/help#contact", name: t("اتصل بالدعم", "Contact support") },
    ] },
    { title: t("متاجر", "Stores"), links: [
      { href: "/search", name: t("جميع الفئات", "All categories") },
    ] },
    { title: t("معلومات عنا", "About us"), links: [
      { href: "/about", name: t("قصتنا", "Our story") },
      { href: "/terms", name: storefrontPages.terms[lang] },
      { href: "/privacy", name: storefrontPages.privacy[lang] },
    ] },
    { title: t("تعاون معنا", "Work with us"), links: [
      { href: "/vendor/start", name: t("بيع على سوقك", "Sell on Souqak") },
    ] },
  ];
  return (
    <footer className={styles.footer}>
      <div className={styles.main}>
        <a className={styles.logo} href="/" aria-label={t("سوقك", "Souqak")}><img src="/design/logo.svg" alt="" /></a>
        <nav className={styles.columns} aria-label={t("روابط أسفل الصفحة", "Footer links")}>
          {columns.map(({ title, links }) => (
            <div key={title}>
              <h2>{title}</h2>
              <ul>{links.map(({ href, name }) => <li key={href}><a href={href}>{name}</a></li>)}</ul>
            </div>
          ))}
        </nav>
      </div>
      <div className={styles.bottom}>
        <p className={styles.rights}>
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="var(--purple)" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><circle cx="8" cy="8" r="7" /><path d="M10.4 6.3a3 3 0 1 0 0 3.4" /></svg>
          <span><span className="spoken">© </span>{new Date().getFullYear()} - {t("جميع الحقوق محفوظة", "All rights reserved")}</span>
        </p>
        {contacts.length > 0 && (
          <ul className={styles.contacts}>
            {contacts.map(one => {
              const link = contactLink(one);
              const words = <><span className="spoken">{one.title[lang]}: </span><bdi dir="ltr">{one.contact}</bdi></>;
              return (
                <li key={one.slot + one.contact}>
                  {one.slot === "help-phone"
                    ? <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M4.6 1.3 6.4 4.6 5 6.1a9 9 0 0 0 4.9 4.9l1.5-1.4 3.3 1.8v2.2c0 .7-.6 1.2-1.3 1.1A13.300 13.300 0 0 1 1.300 2.600C1.200 1.900 1.700 1.300 2.400 1.300z" /></svg>
                    : <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M2.600 2.600h10.800c.8 0 1.400.5 1.600 1.200L8 8.200 1 3.800c.2-.7.8-1.200 1.600-1.200zM.9 5.300 8 9.800l7.100-4.500v6.500c0 .9-.7 1.600-1.700 1.600H2.600c-1 0-1.700-.7-1.700-1.600z" /></svg>}
                  {link ? <a href={link}>{words}</a> : <span>{words}</span>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </footer>
  );
}
