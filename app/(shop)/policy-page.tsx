import { cookies } from "next/headers";
import { Footer } from "../../components/footer";
import { PolicyLanguage } from "../../components/policy-language";
import {
  storefrontPages,
  type StorefrontPage,
} from "../../lib/storefront-pages";
import { policyContent } from "./policy-content";
import styles from "./policy-page.module.css";

async function policyLocale() {
  return (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";
}

export async function policyMetadata(page: StorefrontPage) {
  const lang = await policyLocale();
  const brand = lang === "ar" ? "سوقك" : "Souqak";
  return { title: `${storefrontPages[page][lang]} | ${brand}` };
}

export async function PolicyPage({ page }: { page: StorefrontPage }) {
  const lang = await policyLocale();
  const ar = lang === "ar";
  return (
    <>
      <header className={styles.header}>
        <div className="wrap">
          <a href="/" className="logo">
            <img src="/design/logo.svg" alt={ar ? "سوقك" : "Souqak"} />
          </a>
          <PolicyLanguage lang={lang} />
        </div>
      </header>
      <p className={styles.draft}>
        {ar ? "مسودة للمراجعة" : "Draft for review"}
      </p>
      <main className={styles.main}>
        <article>
          <h1>{storefrontPages[page][lang]}</h1>
          {policyContent[page][lang]}
        </article>
      </main>
      <Footer lang={lang} page={page} />
    </>
  );
}
