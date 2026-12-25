"use client";
import { ImageOff } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useOptimistic, useState, useTransition } from "react";
import type { Locale, Product } from "../../lib/catalog";
import { price } from "../../lib/price";
import { countProducts } from "../../lib/count";
import { inWords } from "../../lib/product-page";
import { pageNumbers, priceChoices, type SearchResults } from "../../lib/search-results";
import type { Basket } from "../../lib/server/shopper-basket";
import { refusedWords } from "../../lib/shop-basket";
import type { Visitor } from "../../lib/visitor";
import { priceDistribution } from "../price-distribution";
import { StoreHeader } from "./header";
import { useShopBasket } from "./shop-basket";
import empty from "./empty.module.css";
import css from "./search.module.css";

type Label = { slug: string; ar: string; en: string };
type Words = (ar: string, en: string) => string;

const number = new Intl.NumberFormat("en-US");

export function Search({ lang, query, results, products, pictures, categories, visitor, owner, first }: {
  lang: Locale;
  /** The search part of the address, without the question mark. */
  query: string;
  results: SearchResults;
  /** The whole public list: the basket on this device forgets a product that is not in it. */
  products: Product[];
  /** The picture of each product on this page, by slug. Null where there is no file. */
  pictures: Record<string, string | null>;
  categories: Label[];
  visitor: Visitor;
  /** The account this page was drawn for, null for a guest. */
  owner: string | null;
  /** The basket of the account, null for a guest. */
  first: Basket | null;
}) {
  const router = useRouter();
  const [waiting, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState("");
  const basket = useShopBasket({ lang, products, visitor, owner, first });
  const t: Words = (ar, en) => lang === "ar" ? ar : en;
  // What the person has just chosen shows at once, and the next choice builds on it. The products follow.
  const [chosen, choose] = useOptimistic(query);
  const params = new URLSearchParams(chosen);
  const words = params.get("q")?.trim() ?? "";
  const active = (params.has("min") || params.has("max") ? 1 : 0) + ["brand", "stars", "discount", "rating"].reduce((sum, name) => sum + params.getAll(name).filter(Boolean).length, 0);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  /** The address after a change. Every change but a page number starts again at page 1. */
  function address(change: (next: URLSearchParams) => void) {
    const next = new URLSearchParams(chosen);
    next.delete("page");
    change(next);
    return "/search" + (next.size ? "?" + next : "");
  }
  const go = (change: (next: URLSearchParams) => void) =>
    start(() => {
      const next = address(change);
      choose(next.split("?")[1] ?? "");
      router.push(next, { scroll: false });
    });
  function set(values: Record<string, string>) {
    go(next => {
      for (const [name, value] of Object.entries(values)) {
        if (value) next.set(name, value);
        else next.delete(name);
      }
    });
  }
  function tick(name: string, value: string, on: boolean) {
    go(next => {
      const rest = next.getAll(name).filter(other => other !== value);
      next.delete(name);
      for (const other of on ? [...rest, value] : rest) next.append(name, other);
    });
  }
  const toPage = (page: number) => address(next => { if (page > 1) next.set("page", String(page)); });
  const clear = address(next => {
    for (const name of ["min", "max", "brand", "stars", "discount", "rating"]) next.delete(name);
  });

  const header = <StoreHeader lang={lang} categories={categories} category={params.get("category") ?? ""}
    query={words} basket={basket.loaded ? basket.count : null} visitor={visitor} here={"/search" + (query && "?" + query)} />;

  if (results.nothing) {
    return (
      <>
        {header}
        <main className={empty.empty}>
          <div className={empty.circle} aria-hidden="true"><img src="/design/search.svg" alt="" width="72" height="72" /></div>
          <h1 data-testid="result-status">
            {words ? <>{t("لا توجد نتائج لـ ", "No results for ")}&quot;<bdi>{words}</bdi>&quot;</> : t("لا توجد منتجات", "No products")}
          </h1>
          <p>{t("حاول التحقق من الإملاء أو استخدام كلمات مفتاحية مختلفة.", "Try checking the spelling or using different keywords.")}</p>
          <a className={empty.homeButton} href="/">{t("العودة إلى الصفحة الرئيسية", "Back to the home page")}</a>
          <Link className={empty.all} href="/search">{t("عرض جميع الفئات", "View all categories")}</Link>
        </main>
      </>
    );
  }

  // The number stands large. Arabic says one and two in words, "منتج واحد" and "منتجان".
  const [, figure, noun] = /^([\d,]*) ?(.*)$/.exec(countProducts(results.total, lang))!;
  const orders: Record<string, string> = {
    "": t("الافتراضي", "Default"),
    "price-asc": t("الأقل سعراً", "Lowest price"),
    "price-desc": t("الأعلى سعراً", "Highest price"),
    rating: t("أعلى تقييم", "Highest rated"),
  };
  const asked = params.get("sort") ?? "";
  const order = Object.hasOwn(orders, asked) ? asked : "";

  return (
    <>
      {header}
      <main>
        <h1 className="spoken">{words ? t("نتائج البحث عن ", "Search results for ") + words : t("كل المنتجات", "All products")}</h1>
        <div className={css.results}>
          <aside aria-label={t("فلتر النتائج", "Filter the results")}>
            <button type="button" className={css["side-toggle"]} aria-expanded={open} aria-controls="side-body" onClick={() => setOpen(!open)}>
              <span>{t("الفلاتر", "Filters")}</span>
              {active > 0 && <span className={css.active}><span className="spoken">{t("المختار: ", "Chosen: ")}</span>{active}</span>}
              <Chevron />
            </button>
            <div className={css["side-body"]} id="side-body">
              <div className={css["side-head"]}>
                <h2>{t("فلتر", "Filter")}</h2>
                {active > 0 && <Link className={css.clear} href={clear} scroll={false}>{t("مسح الفلاتر", "Clear filters")}</Link>}
              </div>
              <Filters lang={lang} t={t} params={params} results={results} set={set} tick={tick} />
            </div>
          </aside>
          <div className={css.found + (waiting ? " " + css.waiting : "")} aria-busy={waiting}>
            <div className={css["found-head"]}>
              <p className={css.count} role="status" data-testid="result-status">
                <strong>{figure}</strong>{" "}
                <span>{noun}{words && <> {t("لنتائج", "for")} <b>&quot;<bdi>{words}</bdi>&quot;</b></>}</span>
              </p>
            </div>
            <div className={css.tools}>
              <div className={css.sort}>
                <label className={css.order}>
                  <span aria-hidden="true">{t("ترتيب حسب: ", "Sort by: ") + orders[order]}</span><Chevron size={16} width={2.2} />
                  <select aria-label={t("ترتيب حسب", "Sort by")} data-testid="sort" value={order} onChange={event => set({ sort: event.target.value })}>
                    {Object.entries(orders).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
                  </select>
                </label>
              </div>
            </div>
            {results.total > 0 && <h2 className="spoken">{t("المنتجات", "Products")}</h2>}
            {results.total ? (
              <ul className={css.cards}>
                {results.items.map(product => (
                  <Card key={product.slug} product={product} picture={pictures[product.slug]} lang={lang} t={t} saved={basket.saved.includes(product.slug)}
                    full={(basket.items[product.slug] ?? 0) >= 99}
                    save={() => basket.toggle(product.slug)}
                    add={async () => { if (await basket.add(product.slug)) setToast(t("أُضيف إلى السلة", "Added to the basket")); }} />
                ))}
              </ul>
            ) : (
              <div className={css.filteredOut}>
                <h2>{t("لا توجد منتجات بهذه الفلاتر", "No products match these filters")}</h2>
                <Link className={css.clear} href={clear} scroll={false}>{t("مسح الفلاتر", "Clear filters")}</Link>
              </div>
            )}
            {results.pages > 1 && <Pages t={t} results={results} href={toPage} />}
          </div>
        </div>
      </main>
      <p className={css.toast} role="status">
        {basket.refused ? refusedWords(basket.refused, lang) : toast}
        {basket.refused === "other_account" && <> <button type="button" onClick={() => location.reload()}>{t("حمّل الصفحة من جديد", "Load the page again")}</button></>}
      </p>
    </>
  );
}

function Filters({ lang, t, params, results, set, tick }: {
  lang: Locale;
  t: Words;
  params: URLSearchParams;
  results: SearchResults;
  set: (values: Record<string, string>) => void;
  tick: (name: string, value: string, on: boolean) => void;
}) {
  const [find, setFind] = useState("");
  const [brand, setBrand] = useState("");
  const [all, setAll] = useState(false);
  const min = params.get("min") ?? "", max = params.get("max") ?? "";
  const has = (text: string, part: string) => text.toLocaleLowerCase().includes(part.trim().toLocaleLowerCase());
  const titles = {
    price: t("نطاق السعر", "Price range"), brand: t("علامة تجارية", "Brand"),
    stars: t("التقييمات", "Ratings"), sale: t("التخفيضات", "Sale"),
  };
  const brands = results.brands.filter(({ name }) => has(name, brand));
  const shownBrands = all || brand ? brands : brands.slice(0, 6);
  const priceNames = [
    t("أقل من 500 ريال", "Under 500 riyals"), t("500 - 2500 ريال", "500 - 2500 riyals"), t("أكثر من 2500 ريال", "Over 2500 riyals"),
  ];
  // The approved Arabic page has the maximum first. The keyboard follows what is seen.
  const ends = { min: [t("الحد الأدنى", "Minimum"), min], max: [t("الحد الأقصى", "Maximum"), max] } as const;
  const problem = results.badPrice === "format" ? t("اكتب السعر بالأرقام، مثل 500", "Write the price in digits, such as 500")
    : results.badPrice === "reversed" ? t("الحد الأدنى أعلى من الحد الأقصى", "The minimum is above the maximum") : "";

  function apply(form: HTMLFormElement) {
    const data = new FormData(form);
    const [low, high] = ["min", "max"].map(name => String(data.get(name)).trim());
    if (low !== min || high !== max) set({ min: low!, max: high! });
  }

  return (
    <>
      <Pill label={t("ابحث عن الفلتر", "Search for a filter")} value={find} change={setFind} />
      {has(titles.price, find) && (
        <Group title={titles.price}>
          <Histogram prices={results.prices} />
          <form className={css.ends} key={min + "/" + max} noValidate
            onSubmit={event => { event.preventDefault(); apply(event.currentTarget); }}
            onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) apply(event.currentTarget); }}>
            {(lang === "ar" ? ["max", "min"] as const : ["min", "max"] as const).map(name => [name, ...ends[name]] as const).map(([name, label, value]) => (
              <label key={name}><span>{label}</span>
                <input name={name} inputMode="decimal" defaultValue={value} placeholder="SAR" enterKeyHint="done"
                  aria-invalid={!!problem} aria-describedby={problem ? "price-problem" : undefined} />
              </label>
            ))}
            <button type="submit" className="spoken" tabIndex={-1}>{t("تطبيق", "Apply")}</button>
          </form>
          {problem && <p className={css.problem} id="price-problem" role="alert">{problem}</p>}
          <ul className={css.opts}>
            {priceChoices.map((choice, i) => (
              <Option key={choice.min + "/" + choice.max} type="radio" name="price" count={results.priceCounts[i]!}
                checked={min === choice.min && max === choice.max} change={() => set(choice)}>{priceNames[i]}</Option>
            ))}
          </ul>
        </Group>
      )}
      {has(titles.brand, find) && (
        <Group title={titles.brand}>
          <Pill label={t("ابحث عن العلامة التجارية", "Search for a brand")} value={brand} change={setBrand} />
          <ul className={css.opts}>
            {shownBrands.map(({ name, count }) => (
              <Option key={name} type="checkbox" name="brand" count={count} checked={params.getAll("brand").includes(name)}
                change={on => tick("brand", name, on)}><bdi>{name}</bdi></Option>
            ))}
          </ul>
          {shownBrands.length < brands.length && (
            <button type="button" className={css.more} onClick={() => setAll(true)}>{t("عرض الكل ", "View all ") + brands.length}</button>
          )}
        </Group>
      )}
      {has(titles.stars, find) && (
        <Group title={titles.stars} loose>
          <ul className={css.opts}>
            {results.stars.map(({ level, count }) => (
              <Option key={level} type="checkbox" name="stars" count={count} checked={params.getAll("stars").includes(String(level))}
                change={on => tick("stars", String(level), on)}>
                <span className="spoken">{t(`${level} من 5 نجوم`, `${level} out of 5 stars`)}</span>
                <span className={css.stars} aria-hidden="true">
                  {[1, 2, 3, 4, 5].map(n => <Star key={n} className={n > level ? css.star + " " + css.faint : css.star} hollow={n > level} />)}
                </span>
              </Option>
            ))}
          </ul>
        </Group>
      )}
      {has(titles.sale, find) && (
        <Group title={titles.sale} loose last>
          <ul className={css.opts}>
            {results.discounts.map(({ limit, count }) => (
              <Option key={limit} type="radio" name="discount" count={count} checked={params.get("discount") === limit}
                change={() => set({ discount: limit })}>{t(`حتى ${limit}%`, `Up to ${limit}%`)}</Option>
            ))}
          </ul>
        </Group>
      )}
    </>
  );
}

function Group({ title, loose, last, children }: { title: string; loose?: boolean; last?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  const id = useId();
  return (
    <section className={[css.group, loose && css.loose, last && css.last].filter(Boolean).join(" ")}>
      <h3><button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}><span>{title}</span><Chevron /></button></h3>
      <div className={css["group-body"]} id={id} hidden={!open}>{children}</div>
    </section>
  );
}

function Option({ type, name, count, checked, change, children }: {
  type: "radio" | "checkbox"; name: string; count: number; checked: boolean; change: (on: boolean) => void; children: React.ReactNode;
}) {
  return (
    <li><label>
      <input type={type} name={name} checked={checked} onChange={event => change(event.target.checked)} />
      <span className={css.opt}>{children}</span><span className={css.num}>{number.format(count)}</span>
    </label></li>
  );
}

function Pill({ label, value, change }: { label: string; value: string; change: (value: string) => void }) {
  return (
    <div className={css.pill}>
      <input type="search" aria-label={label} placeholder={label} value={value} onChange={event => change(event.target.value)} />
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m21 21-4.34-4.34" /><circle cx="11" cy="11" r="8" /></svg>
    </div>
  );
}

/** How many products lie in each price step. A picture only: the fields below set the price. */
function Histogram({ prices }: { prices: number[] }) {
  const steps = priceDistribution(prices);
  const top = Math.max(1, ...steps.map(({ count }) => count));
  const width = 280 / Math.max(1, steps.length);
  return (
    <svg className={css.hist} viewBox="0 0 280 82" width="280" height="82" aria-hidden="true">
      {steps.map(({ from, count }, i) => {
        const height = count ? Math.max(4, Math.round(count / top * 78)) : 0;
        return <rect key={from} x={i * width} y={80 - height} width={Math.max(1, width - 3)} height={height} className={css.on} />;
      })}
      <rect y="79" width="280" height="2" className={css.off} />
    </svg>
  );
}

function Card({ product, picture, lang, t, saved, full, save, add }: {
  product: Product; picture?: string | null; lang: Locale; t: Words; saved: boolean; full: boolean; save: () => void; add: () => void;
}) {
  const id = "product-" + product.slug;
  const href = "/?product=" + product.slug;
  const off = product.originalHalalas > product.priceHalalas
    ? Math.round((1 - product.priceHalalas / product.originalHalalas) * 100) : 0;
  return (
    <li className={css.card} data-testid="product-card">
      <div className={css["card-art"]}>
        <a href={href} tabIndex={-1} aria-hidden="true">{picture ? <img src={picture} alt="" loading="lazy" /> : <span className={css["no-picture"]}><ImageOff size={40} strokeWidth={1.2} /></span>}</a>
        {off > 0 && (
          <p className={css.sale}>
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="m8.5 15.5 7-7M9 9h.01M15 15h.01" strokeWidth="1.8" /></svg>
            <span>{t(`خصم ${off}%`, `${off}% off`)}</span>
          </p>
        )}
        <button type="button" className={css.like} aria-pressed={saved} aria-label={t("أضف إلى المفضلة", "Add to favourites")} aria-describedby={id} onClick={save}>
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5" /></svg>
        </button>
      </div>
      <div className={css["card-text"]}>
        {product.rating > 0 && (
          <p className={css.stats}><span className={css.rate}><Star className={css.star} /><span className="spoken">{t("التقييم", "Rating")}</span> <b>{product.rating.toFixed(1)}</b></span></p>
        )}
        <h3 id={id}><a href={href}>{inWords(product.name, lang)}</a></h3>
        <div className={css.buy}>
          <p>
            <strong className={css.now}><bdi dir="ltr">{price(product.priceHalalas)}</bdi></strong>{" "}
            {off > 0 && <s className={css.was}><bdi dir="ltr">{price(product.originalHalalas)}</bdi></s>}
          </p>
          <button type="button" className={css.add} aria-disabled={full || undefined} aria-label={t("أضف إلى السلة", "Add to basket")} aria-describedby={id} onClick={() => { if (!full) add(); }}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14" /><path d="M12 5v14" /></svg>
          </button>
        </div>
      </div>
    </li>
  );
}

function Pages({ t, results: { page, pages }, href }: { t: Words; results: SearchResults; href: (page: number) => string }) {
  const step = (to: number, children: React.ReactNode) => to < 1 || to > pages
    ? <a className={css.step} role="link" aria-disabled="true">{children}</a>
    : <Link className={css.step} href={href(to)}>{children}</Link>;
  return (
    <nav className={css.pages} aria-label={t("صفحات النتائج", "Result pages")}>
      {step(page - 1, <><Way back /><span>{t("السابق", "Previous")}</span></>)}
      <span className={css.gap} />
      <ul>
        {pageNumbers(page, pages).map((n, i) => (
          <li key={n || "dots" + i}>
            {!n ? <span aria-hidden="true">...</span>
              : n === page ? <span className={css.current} aria-current="page">{n}</span>
              : <Link href={href(n)}>{n}</Link>}
          </li>
        ))}
      </ul>
      <span className={css.gap} />
      {step(page + 1, <><span>{t("التالي", "Next")}</span><Way /></>)}
    </nav>
  );
}

function Way({ back }: { back?: boolean }) {
  return (
    <span className={css.way}>
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {back ? <><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></> : <><path d="m12 19-7-7 7-7" /><path d="M19 12H5" /></>}
      </svg>
    </span>
  );
}

function Chevron({ size = 20, width = 1.8 }: { size?: number; width?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>;
}

function Star({ className, hollow }: { className?: string; hollow?: boolean }) {
  return <svg className={className} viewBox="0 0 24 24" width="20" height="20" fill={hollow ? "none" : "currentColor"} stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true"><path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.12 2.12 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.12 2.12 0 0 0 1.597-1.16z" /></svg>;
}
