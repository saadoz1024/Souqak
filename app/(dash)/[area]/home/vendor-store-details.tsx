import type { Locale } from "../../../../lib/catalog";
import { record } from "../../../../lib/server/own-records";
import styles from "../../../../components/dashboards/vendor-home.module.css";
import { FactoryProtected } from "./factory-protected-request";
import { VendorStorePicture } from "./vendor-store-picture";
import css from "./vendor-store-details.module.css";

const text = (value: unknown) => typeof value === "string" && value.trim() ? value : null;

function languageText(value: unknown, lang: Locale) {
  const pair = record(value);
  return text(pair?.[lang]) ?? text(pair?.[lang === "ar" ? "en" : "ar"]);
}

const themes = {
  default: { ar: "افتراضي", en: "Default" },
  blue: { ar: "أزرق", en: "Blue" },
  green: { ar: "أخضر", en: "Green" },
  yellow: { ar: "أصفر", en: "Yellow" },
};

function picture(value: unknown, store: string) {
  return typeof value === "string" && /^f-[0-9a-f-]{36}$/i.test(value)
    ? `/api/files/${value}?as=${store}`
    : null;
}

function Version({ lang, store, title, page: storedPage, empty }: {
  lang: Locale; store: string; title: string; page: unknown; empty: string;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const page = record(storedPage);
  const profile = record(page?.profile);
  const theme = typeof page?.theme === "string" && Object.hasOwn(themes, page.theme)
    ? page.theme as keyof typeof themes
    : null;
  const unavailable = t("غير متاح", "Unavailable");
  const value = (input: string | null) => input ? <bdi>{input}</bdi> : <span className={css.muted}>{unavailable}</span>;
  return <section className={styles.panel} aria-label={title}>
    <h2>{title}</h2>
    {!page ? <p className={css.muted}>{empty}</p> : <>
      <h3>{t("معلومات المتجر الأساسية", "Basic store information")}</h3>
      <dl className={css.fields}>
        <div><dt>{t("اسم المتجر", "Store name")}</dt><dd>{value(languageText(profile?.name, lang))}</dd></div>
        <div><dt>{t("معرّف المتجر", "Store handle")}</dt><dd>{value(text(profile?.handle))}</dd></div>
        <div className={css.description}><dt>{t("وصف المتجر", "Store description")}</dt><dd>{value(languageText(profile?.description, lang))}</dd></div>
      </dl>
      <h3>{t("هوية المتجر", "Store branding")}</h3>
      <dl className={css.fields}>
        <div className={css.description}><dt>{t("المظهر", "Theme")}</dt><dd>
          {theme ? <span className={css.theme}><span aria-hidden="true" className={css.swatch} data-theme={theme} />
            <bdi>{themes[theme][lang]}</bdi>
          </span> : value(null)}
        </dd></div>
        <div><dt>{t("الشعار", "Logo")}</dt><dd>
          <VendorStorePicture src={picture(profile?.logoFileId, store)} label={t("شعار المتجر", "Store logo")} unavailable={unavailable} />
        </dd></div>
        <div><dt>{t("صورة الغلاف", "Cover image")}</dt><dd>
          <VendorStorePicture src={picture(profile?.coverFileId, store)} label={t("صورة غلاف المتجر", "Store cover image")} unavailable={unavailable} />
        </dd></div>
      </dl>
    </>}
  </section>;
}

export function VendorStoreDetails({ lang, store, name, draft, published }: {
  lang: Locale; store: string; name: string; draft: unknown; published: unknown;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return <FactoryProtected>
    <div className={css.heading}>
      <p className={styles.caption}><bdi>{name}</bdi></p>
      <a id="store-details-back" href={`/vendor/home?tab=settings&store=${store}#settings-store-details`}>
        {t("العودة إلى إعدادات المتجر", "Back to store settings")}
      </a>
    </div>
    <div className={css.versions}>
      <Version lang={lang} store={store} title={t("المسودة", "Draft")} page={draft}
        empty={t("لا توجد مسودة محفوظة.", "There is no saved draft.")} />
      <Version lang={lang} store={store} title={t("النسخة المنشورة", "Published")} page={published}
        empty={t("لا توجد نسخة منشورة.", "There is no published version.")} />
    </div>
  </FactoryProtected>;
}
