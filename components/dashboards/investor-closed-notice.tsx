import shared from "../store/products.module.css";
import css from "../store/shell.module.css";
import { InvestorStoredWatchlist, type StoredWatchlistScope } from "./investor-stored-watchlist";
import styles from "./investor-stored-watchlist.module.css";

/** In place of the investor's home, with the look and the words of the supplier's notice. */
export function InvestorClosedNotice({ lang, title, messages, watchlist }: {
  lang: "ar" | "en"; title: string; messages: boolean; watchlist?: StoredWatchlistScope;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <div className={css.shell} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"} data-testid="investor-home">
      <div className={shared.page}>
        <div className={shared.head}><h1>{title}</h1></div>
        {watchlist && <InvestorStoredWatchlist lang={lang} scope={watchlist} />}
        <div className={watchlist ? styles.links : shared.notice}>
          {!watchlist && <p>{t("لوحة التحكم غير متاحة هنا بعد.", "The dashboard is not available here yet.")}</p>}
          {messages && <a href={"/investor/conversations?lang=" + lang}>{t("الرسائل", "Messages")}</a>}
          <a href="/">{t("العودة إلى الصفحة الرئيسية", "Back to the home page")}</a>
        </div>
      </div>
    </div>
  );
}
