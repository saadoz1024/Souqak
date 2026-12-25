// The services of a vendor: the start page with the four of them, and the list of companies, models or influencers. Links and
// one search form, so both work before any script has loaded. The other service pages use the head, the notices and the signs.
import type { Locale, Text } from "../../lib/catalog";
import type { ServiceCard, ServiceList, ServicesOverview } from "../../lib/server/services";
import {
  affiliatePage, bookingsPage, inWords, kindPage, kinds, kindWords, lastPage, providerPage, servicesPage, servicesTitle, socialLinks, type Kind,
} from "../../lib/services";
import css from "./services.module.css";

const signs = {
  affiliate: <><rect x="2" y="3" width="16" height="14" rx="3" /><path d="m7 13 6-6" /><circle cx="7.4" cy="7.4" r="1.2" /><circle cx="12.6" cy="12.6" r="1.2" /></>,
  company: <path d="M3.5 17.5v-13l7.5-2v15M11 7.5h5.5v10M2 17.5h16M6 7h2.5M6 10.5h2.5M6 14h2.5M13.5 10.5h.6M13.5 14h.6" />,
  model: <><path d="M2.5 6.5h3.2L7 4.5h6l1.3 2h3.2v10h-15Z" /><circle cx="10" cy="11" r="3" /></>,
  influencer: <><circle cx="10" cy="7" r="3" /><path d="M4 17c.6-3 3-4.5 6-4.5s5.4 1.5 6 4.5M4 3.5c-1.2 2-1.2 5 0 7M16 3.5c1.2 2 1.2 5 0 7" /></>,
  place: <><path d="M10 18s6-5.2 6-9.8a6 6 0 0 0-12 0C4 12.8 10 18 10 18Z" /><circle cx="10" cy="8.2" r="2.2" /></>,
  date: <path d="M3 4.5h14v13H3ZM3 8.5h14M6.5 2.5v4M13.5 2.5v4" />,
  link: <path d="M8.5 11.5a3 3 0 0 0 4.3 0l3-3a3 3 0 0 0-4.3-4.3l-1 1M11.5 8.5a3 3 0 0 0-4.3 0l-3 3a3 3 0 0 0 4.3 4.3l1-1" />,
  next: <path d="m12.5 5-5 5 5 5" />,
};
/** A drawing beside words that say the same. `round`: large, on a soft circle, where the pictures show a portrait. */
export function ServiceSign({ name, round = false, turn = false }: { name: keyof typeof signs; round?: boolean; turn?: boolean }) {
  const size = round ? 40 : 20;
  const drawing = <svg className={turn ? css.turn : undefined} width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={round ? 1 : 1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{signs[name]}</svg>;
  return round ? <span className={css.sign}>{drawing}</span> : drawing;
}

/** Words that a person or a company gave, in the language they were written in. */
export function Said({ text, lang }: { text: Partial<Text> | null | undefined; lang: Locale }) {
  const found = inWords(text, lang);
  return found && <bdi lang={found.lang === lang ? undefined : found.lang}>{found.text}</bdi>;
}

export function ServicesHead({ lang, title, text, trail = [], children }: {
  lang: Locale; title: React.ReactNode; text?: string; trail?: { title: Text; href: string }[]; children?: React.ReactNode;
}) {
  return (
    <header className={css.head}>
      {trail.length > 0 && (
        <nav aria-label={lang === "ar" ? "مسار الصفحة" : "Where this page is"}>
          <ol className={css.trail}>
            {trail.map(place => <li key={place.href}><a href={place.href}>{place.title[lang]}</a><ServiceSign name="next" turn /></li>)}
            <li aria-current="page">{title}</li>
          </ol>
        </nav>
      )}
      <div className={css.top}>
        <div><h1>{title}</h1>{text && <p>{text}</p>}</div>
        {children}
      </div>
    </header>
  );
}

export type NoticeKind = "closed" | "denied" | "failed" | "off" | "missing";
/** Why there is no page. `store` empty: the person has no store that the start page could be opened with. */
export function ServicesNotice({ lang, title, kind, store }: { lang: Locale; title: Text; kind: NoticeKind; store: string }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const said: Record<NoticeKind, string> = {
    closed: t("لوحة التحكم غير متاحة هنا بعد.", "The dashboard is not available here yet."),
    denied: t("ليس لحسابك إذن لفتح هذه الصفحة في هذا المتجر.", "Your account does not have permission to open this page in this store."),
    failed: t("تعذّر تحميل هذه الصفحة الآن.", "This page could not be loaded just now."),
    off: t("هذه الخدمة غير متاحة بعد.", "This service is not open yet."),
    missing: t("لا توجد هذه الصفحة، أو لم يعد صاحبها مدرجاً في سوقك.", "There is no such page, or they are no longer listed on Souqak."),
  };
  const back = store && title !== servicesTitle && kind !== "failed";
  return (
    <div className={css.page}>
      <ServicesHead lang={lang} title={title[lang]} />
      <div className={css.card + " " + css.say}>
        <p role={kind === "failed" ? "alert" : undefined}>{said[kind]}</p>
        {kind === "failed" ? <a className={css.button + " " + css.edge} href="">{t("حاول مرة أخرى", "Try again")}</a>
          : back ? <a className={css.button + " " + css.edge} href={servicesPage(store)}>{t("العودة إلى الخدمات", "Back to services")}</a>
            : <a className={css.button + " " + css.edge} href="/">{t("العودة إلى الصفحة الرئيسية", "Back to the home page")}</a>}
      </div>
    </div>
  );
}

/** For a person with several stores. */
export function ServicesStores({ lang, title, stores }: { lang: Locale; title: Text; stores: { id: string; name: Text; href: string }[] }) {
  return (
    <div className={css.page}>
      <ServicesHead lang={lang} title={title[lang]} text={lang === "ar" ? "اختر المتجر" : "Choose the store"} />
      <ul className={css.stores}>{stores.map(({ id, name, href }) => <li key={id}><a className={css.card} href={href}><Said text={name} lang={lang} /></a></li>)}</ul>
    </div>
  );
}

export function SocialLinks({ lang, links }: { lang: Locale; links: ServiceCard["links"] }) {
  const found = socialLinks(links);
  return found.length > 0 && (
    <ul className={css.links}>
      {found.map(({ key, name, href }) => <li key={key}><a href={href} target="_blank" rel="noopener noreferrer nofollow">{name}<span className={css.quiet}>{lang === "ar" ? " (يفتح في نافذة جديدة)" : " (opens in a new window)"}</span></a></li>)}
    </ul>
  );
}

/** One of them in a row of cards. `label` names the kind, where several kinds stand together. No rating: nobody rates them yet. */
function Card({ lang, store, card, label = false }: { lang: Locale; store: string; card: ServiceCard; label?: boolean }) {
  const show = lang === "ar" ? "عرض التفاصيل" : "View details", name = inWords(card.name, lang)?.text ?? "";
  return (
    <li className={css.card + " " + css.one}>
      {label && <span className={css.label}>{kindWords[card.kind].one[lang]}</span>}
      <ServiceSign name={card.kind} round />
      <h3><Said text={card.name} lang={lang} /></h3>
      <p><Said text={card.summary} lang={lang} /></p>
      {card.city && <p className={css.place}><ServiceSign name="place" /><Said text={card.city} lang={lang} /></p>}
      <SocialLinks lang={lang} links={card.links} />
      <a className={css.button + " " + css.main} href={providerPage(store, card.kind, card.id)} aria-label={`${show}: ${name}`}>{show}</a>
    </li>
  );
}

/** "off": not open on this server. "denied": this person may not see it, so nothing of it is shown. */
export type Door = "open" | "off" | "denied";

export function Services({ lang, store, lists, affiliate, booking }: {
  lang: Locale; store: string; lists: ServicesOverview | Exclude<Door, "open">; affiliate: Door;
  /** The person may see the store's bookings, and booking is open. */
  booking: boolean;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const open = typeof lists === "object" ? lists : null, nobody = open && kinds.every(kind => !open.counts[kind]);
  const service = (key: "affiliate" | Kind, title: string, text: string, href: string | null, show: string, count?: string) => (
    <li key={key} className={css.card + " " + css.one}>
      <ServiceSign name={key} round />
      <h2>{title}</h2>
      <p>{text}</p>
      {count && <p className={css.place}>{count}</p>}
      {href ? <a className={css.button + " " + css.main} href={href}>{show}<ServiceSign name="next" turn /></a>
        : <span className={css.off}>{t("غير متاحة بعد", "Not open yet")}</span>}
    </li>
  );
  return (
    <div className={css.page}>
      <ServicesHead lang={lang} title={servicesTitle[lang]} text={t("استعرض الخدمات المتوفرة عبر سوقك واختر المناسب لأعمالك.", "See the services on Souqak and choose what suits your business.")}>
        {booking && <a className={css.button + " " + css.edge} href={bookingsPage(store)}><ServiceSign name="date" />{t("حجوزات المتجر", "The store's bookings")}</a>}
      </ServicesHead>
      <ul className={css.cards}>
        {affiliate !== "denied" && service("affiliate", t("التسويق بالعمولة", "Affiliate marketing"), t("حدّد العمولة التي تعرضها على من يسوّق لمنتجات متجرك.", "Set the commission you offer to people who market your products."),
          affiliate === "open" ? affiliatePage(store) : null, t("عرض التفاصيل", "View details"))}
        {lists !== "denied" && kinds.map(kind => service(kind, kindWords[kind].many[lang], kindWords[kind].text[lang], open && kindPage(store, kind), kindWords[kind].show[lang],
          open ? open.counts[kind] ? t(`المدرجون: ${open.counts[kind]}`, `${open.counts[kind]} listed`) : t("لا أحد بعد", "Nobody yet") : undefined))}
      </ul>
      {open && (
        <section className={css.featured} aria-labelledby="featured">
          <h2 id="featured">{t("الخدمات المميزة", "Featured services")}</h2>
          {open.featured.length ? <ul className={css.cards}>{open.featured.map(card => <Card key={card.id} lang={lang} store={store} card={card} label />)}</ul>
            : <p className={css.card + " " + css.none}>{nobody ? t("لم تُضف أي شركة أو موديل أو مؤثر بعد. يضيفهم فريق سوقك بعد مراجعتهم.", "No company, model or influencer has been added yet. The Souqak team adds them after checking them.")
              : t("لا يوجد مميزون الآن.", "Nobody is featured right now.")}</p>}
        </section>
      )}
    </div>
  );
}

/** All companies, models or influencers, the featured ones first. */
export function ServicesOf({ lang, store, kind, search, list }: { lang: Locale; store: string; kind: Kind; search: string; list: ServiceList }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { many, text, none } = kindWords[kind], { items, total, page } = list, last = lastPage(total, list.size);
  return (
    <div className={css.page}>
      <ServicesHead lang={lang} title={many[lang]} text={text[lang]} trail={[{ title: servicesTitle, href: servicesPage(store) }]} />
      {(total > 0 || search) && (
        <form className={css.search} role="search" action={"/vendor/services/" + kind}>
          <input type="hidden" name="store" value={store} />
          <label htmlFor="service-search">{t("ابحث بالاسم أو المدينة أو الوسم", "Search by name, city or tag")}</label>
          <div>
            <input id="service-search" name="search" type="search" maxLength={100} defaultValue={search} enterKeyHint="search" />
            <button className={css.button + " " + css.edge}>{t("بحث", "Search")}</button>
          </div>
        </form>
      )}
      {(total > 0 || search) && <p className={css.found}>{t("النتائج: ", "Results: ")}{total}{search && <> <a href={kindPage(store, kind)}>{t("مسح البحث", "Clear the search")}</a></>}</p>}
      {items.length ? <ul className={css.cards}>{items.map(card => <Card key={card.id} lang={lang} store={store} card={card} />)}</ul> : (
        <div className={css.card + " " + css.say}>
          {total > 0 ? <><p>{t("لا أحد في هذه الصفحة.", "Nobody is on this page.")}</p><a className={css.button + " " + css.edge} href={kindPage(store, kind, search)}>{t("الصفحة الأولى", "The first page")}</a></>
            : <p>{search ? t("لا توجد نتائج لبحثك.", "Nothing matches your search.") : none[lang] + t(" يضيفهم فريق سوقك بعد مراجعتهم.", " The Souqak team adds them after checking them.")}</p>}
        </div>
      )}
      {items.length > 0 && <Pages lang={lang} page={page} last={last} href={to => kindPage(store, kind, search, to)} />}
    </div>
  );
}

/** The way to the pages before and after this one. Nothing with one page. */
export function Pages({ lang, page, last, href }: { lang: Locale; page: number; last: number; href(page: number): string }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return last > 1 && (
    <nav className={css.pages} aria-label={t("الصفحات", "Pages")}>
      {page > 1 && <a className={css.button + " " + css.edge} rel="prev" href={href(page - 1)}>{t("السابق", "Previous")}</a>}
      <span>{t(`صفحة ${page} من ${last}`, `Page ${page} of ${last}`)}</span>
      {page < last && <a className={css.button + " " + css.edge} rel="next" href={href(page + 1)}>{t("التالي", "Next")}</a>}
    </nav>
  );
}
