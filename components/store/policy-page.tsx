import type { Locale } from "../../lib/catalog";
import type { HelpContact } from "../../lib/help";
import { policyDraft, policyOrder, policyParts, policyTexts } from "../../lib/policy";
import { storefrontPages, type StorefrontPage } from "../../lib/storefront-pages";
import type { HeaderData } from "./dashboard";
import { StoreFooter } from "./footer";
import { PageHeader } from "./page-header";
import styles from "./policy-page.module.css";

/** One of the four information pages, with the way to the other three beside it. */
export function PolicyPage({ lang, page, header, contacts }: {
  lang: Locale;
  page: StorefrontPage;
  header: HeaderData;
  contacts: readonly HelpContact[];
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { intro, sections } = policyTexts[page][lang];
  const words = (text: string) => policyParts(text, lang).map((part, i) =>
    typeof part === "string" ? part : <a key={i} href={`/${part.page}`}>{part.name}</a>);
  return (
    <>
      <PageHeader lang={lang} header={header} />
      <div className={styles.page}>
        <nav aria-label={t("صفحات المعلومات", "Information pages")}>
          <ul className={styles.pages}>
            {policyOrder.map(one => (
              <li key={one}><a href={`/${one}`} aria-current={one === page ? "page" : undefined}>{storefrontPages[one][lang]}</a></li>
            ))}
          </ul>
        </nav>
        <main className={styles.text}>
          {policyDraft && <p className={styles.draft}>{t("مسودة للمراجعة", "Draft for review")}</p>}
          <h1>{storefrontPages[page][lang]}</h1>
          <p className={styles.intro}>{words(intro)}</p>
          {sections.map(({ title, text }) => (
            <section key={title}>
              <h2>{title}</h2>
              <p>{words(text)}</p>
            </section>
          ))}
        </main>
      </div>
      <StoreFooter lang={lang} contacts={contacts} />
    </>
  );
}
