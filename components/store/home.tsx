"use client";
import { ImageOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Locale, Product } from "../../lib/catalog";
import { drawnCategories, firstProducts, shelves, targetHref, timeLeft, type HomeItem, type HomeProduct, type HomeSlots } from "../../lib/home";
import { price } from "../../lib/price";
import type { Basket } from "../../lib/server/shopper-basket";
import { refusedWords } from "../../lib/shop-basket";
import type { Visitor } from "../../lib/visitor";
import { StoreHeader } from "./header";
import { useShopBasket } from "./shop-basket";
import css from "./home.module.css";
import shop from "./search.module.css";

type Label = { slug: string; ar: string; en: string };
const picture = (id: string) => `/api/files/${encodeURIComponent(id)}`;
/** A store writes its own name and its products, in both languages or in one: a missing one is an empty text. T2.8 brings the same function in lib/catalog.ts. */
const inLanguage = (text: Product["name"], lang: Locale) => text[lang] || text[lang === "ar" ? "en" : "ar"];

/** W001. Every part shows what staff published. A part without anything is left out, never filled with samples. */
export function Home({ lang, slots, products, pictures, categories, visitor, owner, first, now }: {
  lang: Locale;
  slots: HomeSlots;
  /** The whole public list. */
  products: Product[];
  pictures: Record<string, string | null>;
  categories: Label[];
  visitor: Visitor;
  owner: string | null;
  first: Basket | null;
  /** When the server drew this page. The countdowns start from it. */
  now: number;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const basket = useShopBasket({ lang, products, visitor, owner, first });
  const [toast, setToast] = useState("");
  const rows = shelves(slots);
  const row = (name: string, list: readonly HomeProduct[]) => (
    <Scroller lang={lang} name={name} className={css.products}>
      {list.map(product => (
        <Card key={product.slug} lang={lang} product={product} picture={pictures[product.slug]}
          saved={basket.saved.includes(product.slug)} full={(basket.items[product.slug] ?? 0) >= 99}
          save={() => basket.toggle(product.slug)}
          add={async () => { if (await basket.add(product.slug)) setToast(t("أُضيف إلى السلة", "Added to the basket")); }} />
      ))}
    </Scroller>
  );
  const shelf = (item: HomeItem) => item.products.length > 0 && (
    <section key={item.id} className={css.shelf} aria-labelledby={`part-${item.id}`}>
      <Head id={`part-${item.id}`} title={item.title[lang]} text={item.text?.[lang]}>
        {item.endsAt && <Timer lang={lang} endsAt={item.endsAt} now={now} />}
        <More lang={lang} item={item} />
      </Head>
      {row(item.title[lang], item.products)}
    </section>
  );
  const departments = slots.categories?.map(item => ({
    key: item.id, name: item.title[lang], href: targetHref(item.target), image: item.pictureFileId && picture(item.pictureFileId),
  })) ?? categories.map(one => ({
    key: one.slug, name: one[lang], href: `/search?category=${encodeURIComponent(one.slug)}`,
    image: drawnCategories.includes(one.slug) ? `/design/${one.slug}.webp` : null,
  }));
  return (
    <>
      <StoreHeader lang={lang} categories={categories} basket={basket.loaded ? basket.count : null} visitor={visitor} here="/" />
      <main className={css.home}>
        <h1 className="spoken">{t("سوقك", "Souqak")}</h1>
        {!!slots.hero?.length && (
          <section aria-label={t("أبرز ما في سوقك", "Highlights")}>
            <Scroller lang={lang} name={t("أبرز ما في سوقك", "Highlights")} className={css.slides}>
              {slots.hero.map((item, i) => <li key={item.id}><Banner lang={lang} item={item} look="hero" now={now} eager={i === 0} /></li>)}
            </Scroller>
          </section>
        )}
        {departments.length > 0 && (
          <section aria-labelledby="departments">
            <Head id="departments" title={t("تصفّح الأقسام", "Browse the departments")}>
              <a className={css.outline} href="/search">{t("جميع الأقسام", "All departments")}</a>
            </Head>
            <ul className={css.departments}>
              {departments.map(({ key, name, href, image }) => {
                const inside = <><span>{name}</span>{image && <img src={image} alt="" loading="lazy" />}</>;
                return <li key={key}>{href ? <a href={href}>{inside}</a> : <div>{inside}</div>}</li>;
              })}
            </ul>
          </section>
        )}
        {!!slots.pictures?.length && (
          <ul className={css.promos} aria-label={t("إعلانات", "Announcements")}>
            {slots.pictures.map(item => {
              const href = targetHref(item.target);
              const inside = item.pictureFileId ? <img src={picture(item.pictureFileId)} alt={item.title[lang]} loading="lazy" /> : <span>{item.title[lang]}</span>;
              return <li key={item.id}>{href ? <a href={href}>{inside}</a> : inside}</li>;
            })}
          </ul>
        )}
        {slots.stores?.some(({ store }) => store) && (
          <section aria-labelledby="stores">
            <Head id="stores" title={t("متاجر ناجحة... تبدأ من هنا", "Successful stores start here")}>
              <a className={css.solid} href="/vendor/start">{t("أضف متجرك الآن", "Add your store now")}</a>
            </Head>
            <Scroller lang={lang} name={t("المتاجر", "Stores")} className={css.stores}>
              {slots.stores.map(({ id, store }) => store && (
                <li key={id} className={css.store}>
                  <div className={css.cover}>{store.coverFileId && <img src={picture(store.coverFileId)} alt="" loading="lazy" />}</div>
                  <div className={css.about}>
                    {store.logoFileId && <img className={css.logo} src={picture(store.logoFileId)} alt="" loading="lazy" />}
                    <h3>{inLanguage(store.name, lang)}</h3>
                    {store.description && inLanguage(store.description, lang) && <p>{inLanguage(store.description, lang)}</p>}
                    <p className={css.facts}>
                      <span><b>{store.productCount}</b> {t("منتج", store.productCount === 1 ? "product" : "products")}</span>
                      {!!store.rating && <span><b>{store.rating.toFixed(1)}</b> {t("التقييم", "rating")}</span>}
                    </p>
                    <a className={css.quiet} href={`/stores/${encodeURIComponent(store.handle)}`} aria-label={t("تصفّح ", "Browse ") + inLanguage(store.name, lang)}>{t("تصفّح المتجر", "Browse the store")}</a>
                  </div>
                </li>
              ))}
            </Scroller>
          </section>
        )}
        {slots.today?.map(shelf)}
        {slots.feature?.map(item => <Banner key={item.id} lang={lang} item={item} look="feature" now={now} />)}
        {!!slots.tiles?.length && (
          <div className={slots.tiles.length === 4 ? css.four : css.tiles}>
            {slots.tiles.map(item => <Banner key={item.id} lang={lang} item={item} look="tile" now={now} />)}
          </div>
        )}
        {slots.month?.map(shelf)}
        {slots.exclusive?.map(item => (
          <div key={item.id} className={css.pair}>
            <Banner lang={lang} item={item} look="exclusive" now={now} />
            {item.products.length > 0 && row(item.title[lang], item.products)}
          </div>
        ))}
        {slots.more?.map(shelf)}
        {rows.length === 0 && products.length > 0 && (
          <section aria-labelledby="products">
            <Head id="products" title={t("المنتجات", "Products")}><a className={css.outline} href="/search">{t("عرض الكل", "View all")}</a></Head>
            {row(t("المنتجات", "Products"), products.slice(0, firstProducts))}
          </section>
        )}
        {products.length === 0 && (
          <section className={css.none}>
            <h2>{t("لا توجد منتجات معروضة بعد", "No products are on sale yet")}</h2>
            <a className={css.solid} href="/vendor/start">{t("أضف متجرك", "Add your store")}</a>
          </section>
        )}
      </main>
      <p className={shop.toast} role="status">
        {basket.refused ? refusedWords(basket.refused, lang) : toast}
        {basket.refused === "other_account" && <> <button type="button" onClick={() => location.reload()}>{t("حمّل الصفحة من جديد", "Load the page again")}</button></>}
      </p>
    </>
  );
}

function Head({ id, title, text, children }: { id: string; title: string; text?: string; children?: ReactNode }) {
  return (
    <div className={css.head}>
      <div><h2 id={id}>{title}</h2>{text && <p>{text}</p>}</div>
      {children}
    </div>
  );
}

/** The button of a part. Without a place to go there is no button. */
function More({ lang, item, strong = false }: { lang: Locale; item: HomeItem; strong?: boolean }) {
  const href = targetHref(item.target);
  return href && (
    <a className={strong ? css.act : css.outline} href={href}>
      {item.button?.[lang] ?? (lang === "ar" ? "اكتشف المزيد" : "Discover more")}
      <span className="spoken">: {item.title[lang]}</span>
    </a>
  );
}

function Banner({ lang, item, look, now, eager = false }: {
  lang: Locale; item: HomeItem; look: "hero" | "feature" | "tile" | "exclusive"; now: number; eager?: boolean;
}) {
  return (
    <div className={`${css.banner} ${css[look]}`}>
      <div className={css.copy}>
        {item.eyebrow && <p className={css.tag}>{item.eyebrow[lang]}</p>}
        <h2>{item.title[lang]}</h2>
        {item.text && <p>{item.text[lang]}</p>}
        {item.endsAt && <Timer lang={lang} endsAt={item.endsAt} now={now} />}
        <More lang={lang} item={item} strong />
      </div>
      {item.pictureFileId && <img src={picture(item.pictureFileId)} alt="" loading={eager ? "eager" : "lazy"} />}
    </div>
  );
}

/** What is left of an offer. At the end the page asks the server again, which no longer gives the offer. */
function Timer({ lang, endsAt, now }: { lang: Locale; endsAt: string; now: number }) {
  const router = useRouter();
  const [passed, setPassed] = useState(0);
  useEffect(() => {
    const opened = Date.now();
    const tick = setInterval(() => setPassed(Date.now() - opened), 1000);
    return () => clearInterval(tick);
  }, [now]);
  const left = timeLeft(endsAt, now + passed);
  const over = !left;
  useEffect(() => { if (over) router.refresh(); }, [over]);
  if (!left) return null;
  const date = new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", {
    dateStyle: "long", timeStyle: "short", timeZone: "Asia/Riyadh",
  }).format(new Date(endsAt));
  return (
    <p className={css.timer}>
      <time className="spoken" dateTime={endsAt}>{lang === "ar" ? `ينتهي العرض في ${date}` : `The offer ends on ${date}`}</time>
      {left.map((value, i) => <span key={i} aria-hidden="true">{value}</span>)}
    </p>
  );
}

/** A row that scrolls by touch, wheel and keyboard. Its arrows and its line appear only when more is there than fits. */
function Scroller({ lang, name, className, children }: { lang: Locale; name: string; className: string; children: ReactNode }) {
  const list = useRef<HTMLUListElement>(null);
  const [at, setAt] = useState({ fits: true, start: true, end: true, part: 100, from: 0 });
  useEffect(() => {
    const row = list.current;
    if (!row) return;
    const look = () => {
      const gone = Math.abs(row.scrollLeft), rest = row.scrollWidth - row.clientWidth;
      setAt({ fits: rest < 2, start: gone < 2, end: gone > rest - 2,
        part: row.clientWidth / row.scrollWidth * 100, from: gone / row.scrollWidth * 100 });
    };
    look();
    row.addEventListener("scroll", look, { passive: true });
    const size = new ResizeObserver(look);
    size.observe(row);
    return () => { row.removeEventListener("scroll", look); size.disconnect(); };
  }, []);
  const move = (step: 1 | -1) => list.current?.scrollBy({
    left: step * list.current.clientWidth * (lang === "ar" ? -1 : 1),
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
  });
  const arrow = (step: 1 | -1, off: boolean, words: string) => (
    <button type="button" className={css.arrow} aria-label={words} aria-disabled={off || undefined} onClick={() => { if (!off) move(step); }}>
      <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={(step === 1) === (lang === "ar") ? "m10 3-5 5 5 5" : "m6 3 5 5-5 5"} />
      </svg>
    </button>
  );
  return (
    <div className={css.scroller}>
      <ul className={className} ref={list} aria-label={name}>{children}</ul>
      {!at.fits && (
        <div className={css.pager}>
          <span className={css.line} aria-hidden="true"><i style={{ inlineSize: `${at.part}%`, insetInlineStart: `${at.from}%` }} /></span>
          {arrow(-1, at.start, lang === "ar" ? `السابق: ${name}` : `Previous: ${name}`)}
          {arrow(1, at.end, lang === "ar" ? `التالي: ${name}` : `Next: ${name}`)}
        </div>
      )}
    </div>
  );
}

/** The product card of the search page, drawn with its styles. No number of ratings and none of orders: nobody knows them here. */
function Card({ lang, product, picture: image, saved, full, save, add }: {
  lang: Locale; product: HomeProduct; picture?: string | null; saved: boolean; full: boolean; save: () => void; add: () => void;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const name = inLanguage(product.name, lang), href = `/product/${encodeURIComponent(product.slug)}`;
  const off = product.originalHalalas > product.priceHalalas
    ? Math.round((1 - product.priceHalalas / product.originalHalalas) * 100) : 0;
  return (
    <li className={shop.card} data-testid="product-card">
      <div className={shop["card-art"]}>
        <a href={href} tabIndex={-1} aria-hidden="true">{image ? <img src={image} alt="" loading="lazy" /> : <span className={shop["no-picture"]}><ImageOff size={40} strokeWidth={1.2} /></span>}</a>
        {off > 0 && (
          <p className={shop.sale}>
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="m8.5 15.5 7-7M9 9h.01M15 15h.01" strokeWidth="1.8" /></svg>
            <span>{t(`خصم ${off}%`, `${off}% off`)}</span>
          </p>
        )}
        <button type="button" className={shop.like} aria-pressed={saved} aria-label={t(`أضف إلى المفضلة: ${name}`, `Add to favourites: ${name}`)} onClick={save}>
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5" /></svg>
        </button>
      </div>
      <div className={shop["card-text"]}>
        {product.rating > 0 && (
          <p className={shop.stats}><span className={shop.rate}>
            <svg className={shop.star} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 2.500 2.900 6 6.600.900-4.800 4.600 1.200 6.500L12 17.400l-5.900 3.100 1.200-6.500L2.500 9.400l6.600-.900z" /></svg>
            <span className="spoken">{t("التقييم", "Rating")}</span> <b>{product.rating.toFixed(1)}</b>
          </span></p>
        )}
        <h3><a href={href}>{name}</a></h3>
        <div className={shop.buy}>
          <p>
            <strong className={shop.now}><bdi dir="ltr">{price(product.priceHalalas)}</bdi></strong>{" "}
            {off > 0 && <s className={shop.was}><bdi dir="ltr">{price(product.originalHalalas)}</bdi></s>}
          </p>
          {product.soldOut ? <span className={css.gone}>{t("نفد", "Sold out")}</span> : (
            <button type="button" className={shop.add} aria-disabled={full || undefined} aria-label={t(`أضف إلى السلة: ${name}`, `Add to basket: ${name}`)} onClick={() => { if (!full) add(); }}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg>
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
