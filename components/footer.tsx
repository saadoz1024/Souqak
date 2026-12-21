import { categories, stores } from "../lib/labels";
import type { Locale } from "../lib/catalog";
import { storefrontPages, type StorefrontPage } from "../lib/storefront-pages";

type FooterProps = { lang: Locale } & (
  | {
      labels?: { categories: typeof categories; stores: typeof stores };
      open: (name: string) => void;
      logo: React.ReactNode;
      titles: Record<string, string>;
    }
  | { page: StorefrontPage }
);

export function Footer(props: FooterProps) {
  const { lang } = props;
  const ar = lang === "ar";
  const currentPage = "page" in props ? props.page : undefined;
  const policyLinks = (
    <nav
      className="footerPolicies"
      aria-label={ar ? "معلومات عن سوقك" : "Souqak information"}
    >
      {Object.entries(storefrontPages).map(([page, title]) => (
        <a
          key={page}
          href={"/" + page}
          aria-current={page === currentPage ? "page" : undefined}
        >
          {title[lang]}
        </a>
      ))}
    </nav>
  );

  if ("page" in props) {
    return (
      <footer className="policyFooter">
        <div className="wrap">{policyLinks}</div>
      </footer>
    );
  }

  const { labels = { categories, stores }, logo, open, titles } = props;
  return (
    <footer>
      <div className="wrap">
        <div className="footerTop">
          {logo}
          <span>{ar ? "نسخة تجريبية محلية" : "Local preview"}</span>
        </div>
        <div className="footerLinks">
          <section>
            <h2>{ar ? "استكشف" : "Explore"}</h2>
            <a id="footer-shop" href="?shop=1">
              {ar ? "تصفح المنتجات" : "Browse products"}
            </a>
            <a id="footer-rating" href="?sort=rating">
              {ar ? "الأعلى تقييماً" : "Top rated"}
            </a>
            <a href="/dashboards">{ar ? "لوحات التحكم" : "Dashboards"}</a>
            <a href="/supplier/home">{ar ? "لوحة المورّد" : "Supplier dashboard"}</a>
            {["saved", "cart"].map((k) => (
              <button key={k} onClick={() => open(k)}>
                {titles[k]}
              </button>
            ))}
          </section>
          {labels.stores.length > 0 && (
            <section>
              <h2>{ar ? "متاجر" : "Stores"}</h2>
              {labels.stores.map((s) => (
                <a
                  id={"footer-store-" + s.slug}
                  key={s.slug}
                  href={"?store=" + s.slug}
                >
                  {s[lang]}
                </a>
              ))}
            </section>
          )}
          <section>
            <h2>{ar ? "معلومات عنا" : "About Souqak"}</h2>
            {policyLinks}
            {["membership", "contact", "codes"].map((k) => (
              <button key={k} onClick={() => open(k)}>
                {titles[k]}
              </button>
            ))}
          </section>
          {labels.categories.length > 0 && (
            <section>
              <h2>{ar ? "تسوق حسب القسم" : "Shop by category"}</h2>
              {labels.categories.slice(0, 4).map((c) => (
                <a
                  id={"footer-category-" + c.slug}
                  key={c.slug}
                  href={"?category=" + c.slug}
                >
                  {c[lang]}
                </a>
              ))}
            </section>
          )}
        </div>
        <div className="footerBottom">
          <small>© 2026 {ar ? "سوقك" : "Souqak"}</small>
          <span>
            {ar
              ? "الطلبات والدفع غير متاحين في النسخة التجريبية."
              : "Orders and payments are unavailable in this preview."}
          </span>
        </div>
      </div>
    </footer>
  );
}
