import { categories, stores } from "../lib/labels";
import type { Locale } from "../lib/catalog";
export function Footer({
  labels = { categories, stores },
  lang,
  open,
  logo,
  titles,
}: {
  labels?: { categories: typeof categories; stores: typeof stores };
  lang: Locale;
  open: (name: string) => void;
  logo: React.ReactNode;
  titles: Record<string, string>;
}) {
  const ar = lang === "ar";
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
            {["about", "membership", "contact", "codes"].map((k) => (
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
