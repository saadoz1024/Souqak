import { useEffect, useRef, useState, type ComponentPropsWithoutRef, type PointerEvent } from "react";
import { ArrowLeft, ArrowUpLeft, ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import { stores, visibleLabels } from "../lib/labels";
import { LimitButton } from "./basket";
import { Cards, type Shop } from "./products";
import GlassFolder from "./ui/glass-folder-cards";
import styles from "./home.module.css";

// Magic UI Magic Card and Interactive Hover Button adaptations. See the CSS for MIT terms.
function MagicCard({ className, ...props }: ComponentPropsWithoutRef<"a"> & { href: string }) {
  return (
    <GlassFolder
      {...props}
      className={`${styles.magic} ${className ?? ""}`}
      onPointerMove={(event: PointerEvent<HTMLAnchorElement>) => {
        if (event.pointerType === "touch" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const card = event.currentTarget;
        const rect = card.getBoundingClientRect();
        card.style.setProperty("--spot-x", `${event.clientX - rect.left}px`);
        card.style.setProperty("--spot-y", `${event.clientY - rect.top}px`);
      }}
    />
  );
}

function InteractiveAction({ label }: { label: string }) {
  return (
    <span className={`explore ${styles.action}`}>
      <span>{label}</span>
      <ArrowLeft size={19} aria-hidden="true" />
    </span>
  );
}

// Prefer an editorial cutout only while that product is in the public projection.
const covers: Record<string, string> = {
  electronics: "watch",
  fashion: "hoodie",
  home: "vacuum",
  beauty: "perfume",
};

function Collections({ shop }: { shop: Shop }) {
  const { products, lang } = shop;
  const ar = lang === "ar";
  const { categories } = visibleLabels(products);
  const rail = useRef<HTMLDivElement>(null);
  const [limits, setLimits] = useState({ start: true, end: false });

  useEffect(() => {
    const list = rail.current;
    if (!list) return;
    function measure() {
      if (!list) return;
      const left = Math.abs(list.scrollLeft);
      const start = left < 1;
      const end = left + list.clientWidth >= list.scrollWidth - 1;
      setLimits((old) => old.start === start && old.end === end ? old : { start, end });
    }
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    list.addEventListener("scroll", measure);
    measure();
    return () => {
      observer.disconnect();
      list.removeEventListener("scroll", measure);
    };
  }, [lang, categories.length]);

  function move(direction: number) {
    const list = rail.current;
    if (!list) return;
    const [first, second] = list.querySelectorAll("a");
    if (!second) return;
    const stride = Math.abs(second.offsetLeft - first.offsetLeft);
    const count = Math.max(1, Math.floor((list.clientWidth + 1) / stride));
    list.scrollBy({ left: (ar ? -1 : 1) * direction * count * stride });
  }

  if (!categories.length) return null;
  return (
    <section className={`block ${styles.collections}`} id="categories">
      <div className={`between sectionHeading ${styles.heading}`}>
        <h2>{ar ? "تصفّح الأقسام" : "Browse categories"}</h2>
        <div className={styles.controls}>
          <a className="outline" href="?shop=1">
            {ar ? "جميع الأقسام" : "All categories"} <ArrowLeft size={19} aria-hidden="true" />
          </a>
          <LimitButton
            type="button"
            disabled={limits.start}
            aria-label={ar ? "الأقسام السابقة" : "Previous categories"}
            aria-controls="home-categories"
            data-testid="categories-previous"
            onClick={() => move(-1)}
          >
            <ChevronLeft size={20} aria-hidden="true" />
          </LimitButton>
          <LimitButton
            type="button"
            disabled={limits.end}
            aria-label={ar ? "الأقسام التالية" : "Next categories"}
            aria-controls="home-categories"
            data-testid="categories-next"
            onClick={() => move(1)}
          >
            <ChevronRight size={20} aria-hidden="true" />
          </LimitButton>
        </div>
      </div>
      <div
        className={`categories ${styles.rail}`}
        ref={rail}
        id="home-categories"
        onFocus={(event) => {
          // Back restores document scroll separately. Reveal the tile within its own rail.
          const list = event.currentTarget;
          const viewport = list.getBoundingClientRect();
          const tile = event.target.getBoundingClientRect();
          if (tile.left < viewport.left - 1 || tile.right > viewport.right + 1) {
            list.scrollBy({ left: ar ? tile.right - viewport.right : tile.left - viewport.left });
          }
        }}
        onKeyDown={(event) => {
          if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
          const links = [...event.currentTarget.querySelectorAll("a")];
          const current = links.findIndex((link) => link === event.target);
          if (current < 0) return;
          const next = {
            Home: 0,
            End: links.length - 1,
            ArrowLeft: current + (ar ? 1 : -1),
            ArrowRight: current + (ar ? -1 : 1),
          }[event.key];
          if (next === undefined) return;
          event.preventDefault();
          links[next]?.focus();
        }}
      >
        {categories.map((category) => {
          const items = products.filter((p) => p.category === category.slug);
          const cover = items.find((p) => p.slug === covers[category.slug]) ?? items[0];
          if (!cover) return null;
          return (
            <MagicCard
              key={category.slug}
              id={`home-category-${category.slug}`}
              data-testid={`category-${category.slug}`}
              href={`?category=${category.slug}`}
              className={styles.tile}
            >
              <span>{category[lang]}</span>
              <small>
                {ar ? `المنتجات: ${items.length}` : `${items.length} ${items.length === 1 ? "product" : "products"}`}
              </small>
              <img src={cover.image} alt="" />
              <ArrowUpLeft aria-hidden="true" size={19} />
            </MagicCard>
          );
        })}
      </div>
    </section>
  );
}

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
  const explore = <InteractiveAction label={ar ? "اكتشف المزيد" : "Discover more"} />;
  return (
    <>
      <section className={`hero ${styles.stage}`}>
        <img className="glow" alt="" src="/design/glow.svg" />
        <img
          className="heroPhone"
          alt=""
          fetchPriority="high"
          src="/design/iphone.webp"
        />
        <div className={`heroCopy ${styles.copy}`}>
          <div className={styles.model} dir="ltr">
            <Sparkles size={18} aria-hidden="true" /> iPhone 17
          </div>
          <h1>
            {ar ? "والآن أصبح" : "The future"}
            <br />
            <span>{ar ? "المستقبل أسرع" : "just got faster"}</span>
          </h1>
          <p>
            {ar
              ? "آيفون 17 مع معالج A19 Bionic الجديد يعيد تعريف القوة والدقة."
              : "iPhone 17 with the new A19 Bionic chip redefines power and precision."}
          </p>
          <a href="?product=iphone" id="home-iphone">{explore}</a>
        </div>
      </section>
      <Collections shop={shop} />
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
        <div className={`stores ${styles.stores}`}>
          {stores.map((s) => (
            <MagicCard className="merchant" key={s.slug} href={"?store=" + s.slug}>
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
            </MagicCard>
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
