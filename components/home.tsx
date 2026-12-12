import { ArrowLeft, ShoppingBag } from "lucide-react";
import { categories, stores } from "../lib/labels";
import { Cards, type Shop } from "./products";
export function Home({ shop }: { shop: Shop }) {
  const { products, lang } = shop,
    ar = lang === "ar";
  const group = (names: string[]) =>
    names.flatMap((name) => products.filter((p) => p.slug === name));
  const heading = (title: string, url: string, more: string) => (
    <div className="between sectionHeading">
      <h2>{title}</h2>
      <a className="outline" href={url}>
        {more} <ArrowLeft size={19} />
      </a>
    </div>
  );
  const explore = (
    <span className="explore">
      <ShoppingBag size={19} />
      {ar ? "اكتشف المزيد" : "Discover more"}
    </span>
  );
  return (
    <>
      <section className="hero">
        <img className="glow" alt="" src="/design/glow.svg" />
        <img
          className="heroPhone"
          alt=""
          fetchPriority="high"
          src="/design/iphone.webp"
        />
        <div className="heroCopy">
          <h1>
            {ar ? "والآن أصبـــــــح" : "The future"}
            <br />
            <span>
              {ar ? "المستقبـــــــــل" : "just got"}
              <br />
              {ar ? "أســــــــــــــــــرع" : "faster"}
            </span>
          </h1>
          <p>
            {ar
              ? "آيفون 17 مع معالج A19 Bionic الجديد يعيد تعريف القوة والدقة."
              : "iPhone 17 with the new A19 Bionic chip redefines power and precision."}
          </p>
          <a href="?product=iphone">{explore}</a>
        </div>
      </section>
      <section className="block" id="categories">
        {heading(
          ar ? "تصفّــح الأقســام 🔥" : "Browse categories 🔥",
          "?shop=1",
          ar ? "جميع الأقسام" : "All categories",
        )}
        <div className="categories">
          {categories.slice(0, 7).map((c) => (
            <a
              key={c.slug}
              data-testid={"category-" + c.slug}
              href={"?category=" + c.slug}
            >
              <span>{c[lang]}</span>
              <img src={"/design/" + c.slug + ".webp"} alt="" />
            </a>
          ))}
        </div>
      </section>
      <section className={ar ? "block promos" : "block promos single"}>
        <a href="?product=chair">
          <img
            alt={ar ? "عروض الأثاث" : "Furniture offers"}
            src="/design/friday.webp"
          />
        </a>
        {ar && (
          <a href="?category=electronics">
            <img
              alt={ar ? "تسوق الإلكترونيات" : "Shop electronics"}
              src="/design/samsung.webp"
            />
          </a>
        )}
      </section>
      <section className="block" id="stores">
        {heading(
          ar ? "🏪 متاجر ناجحة ... تبدأ من هنا" : "🏪 Discover our stores",
          "?shop=1",
          ar ? "جميع المنتجات" : "All products",
        )}
        <div className="stores">
          {stores.map((s) => (
            <a className="merchant" key={s.slug} href={"?store=" + s.slug}>
              <img loading="lazy" alt="" src={"/design/" + s.slug + ".webp"} />
              <h3>
                {s[lang]}{" "}
                <img alt="" width="16" height="16" src="/design/verified.svg" />
              </h3>
              <span>
                {products.filter((p) => p.store === s.slug).length}{" "}
                {ar ? "منتجات" : "products"}
              </span>
              <b>{ar ? "تصفح المتجر" : "Browse store"}</b>
            </a>
          ))}
        </div>
      </section>
      <section className="block offers">
        {heading(
          ar ? "⚡ عروض اليوم ... لا تُفوّت" : "⚡ Today’s offers",
          "?sort=price-asc",
          ar ? "عرض الكل" : "View all",
        )}
        <Cards
          shop={shop}
          list={group(["airpods", "perfume", "chair", "sweater"])}
        />
      </section>
      <a href="?product=perfume" className="block fragrance">
        <img loading="lazy" src="/design/perfume.webp" alt="" />
        <div>
          <h2>
            {ar ? (
              <>
                خصم يصل إلى
                <br />
                <em>40%</em> على أفضل
                <br />
                العطور الشهيرة
              </>
            ) : (
              <>
                Up to <em>40% off</em>
                <br />
                signature scents
              </>
            )}
          </h2>
          {explore}
        </div>
      </a>
      <section className="block features">
        {[
          [
            "watch",
            ar
              ? "ساعة آبل ... أذكى وأقرب لك"
              : "Apple Watch, a smarter way to stay close",
          ],
          [
            "charger",
            ar
              ? "ابدأ تجربتـك ... مـع أساسيــات هاتفـك الجديد"
              : "New phone essentials",
          ],
          [
            "phone",
            ar
              ? "آيفون 17 ... القوة بين يديك"
              : "iPhone 17. Power in your hands.",
          ],
          [
            "cases",
            ar
              ? "أغطية آيفون للحماية والأناقة"
              : "iPhone cases, protection in style",
          ],
        ].map(([id, text]) => (
          <a
            key={id}
            id={"feature-" + id}
            href={"?product=" + (id === "phone" ? "iphone" : id)}
          >
            <img loading="lazy" alt="" src={"/design/" + id + ".webp"} />
            <h2>{text}</h2>
            {(id === "watch" || id === "charger") && (
              <span className="featureAction">
                {ar ? "عرض المنتج" : "View product"}{" "}
                <ArrowLeft size={16} aria-hidden="true" />
              </span>
            )}
          </a>
        ))}
      </section>
      <section className="block">
        {heading(
          ar ? "أفضل المنتجات هذا الشهــر" : "Top products this month",
          "?sort=rating",
          ar ? "عرض الكل" : "View all",
        )}
        <Cards
          shop={shop}
          list={group(["goodlands", "hoodie", "vacuum", "dove"])}
        />
      </section>
      <a className="block tablet" href="?product=ipad">
        <img loading="lazy" src="/design/ipad.webp" alt="" />
        <div>
          <h2>
            {ar
              ? "عروض حصرية 🔥 على أحدث المعدات"
              : "Exclusive offers 🔥 on the latest tech"}
          </h2>
          {explore}
        </div>
      </a>
      <section className="block">
        <Cards
          shop={shop}
          list={group(["ipad", "watch", "cases", "charger"])}
        />
      </section>
    </>
  );
}
