"use client";
import { ClipboardList, Eye, Heart, MapPin, Search, SquarePlus, Star, X } from "lucide-react";
import { useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import {
  countDays, countFactories, factoriesAddress, factoryAddress, heartWords, newRequestAddress, readFactories, setHeart, shown,
  type FactoriesAddress, type Partner, type Partners,
} from "../../lib/factories";
import { Pager, useList } from "./supplier-list";
import { SupplierNotice } from "./supplier-frame";
import shared from "./products.module.css";
import css from "./factories.module.css";

export const title = { ar: "المصانع", en: "Factories" };

/** S014. The server searches by words only, so the drawn category, minimum, order and advanced filter are not here. */
export function Factories({ lang, owner, store, address, list, hearts, mayAsk, mayRead }: {
  lang: Locale;
  /** The account that this page was drawn for. */
  owner: string;
  store: string; address: FactoriesAddress; list: Partners;
  /** The ids of every factory this person keeps. Null: no right to keep any, or it could not be read. */
  hearts: string[] | null;
  /** May start a request, may read the requests of this store. */
  mayAsk: boolean; mayRead: boolean;
}) {
  const { items, total, page, size } = list;
  const [message, setMessage] = useState<string[]>([]);
  const href = (now: FactoriesAddress, change: Partial<FactoriesAddress>) => factoriesAddress(store, now, change);
  const { waiting, chosen, words, panel, go, type } = useList({ lang, address, list, page, rows: items.map(({ id }) => id).join(), href, read: readFactories, say: setMessage });
  const heart = useHearts(lang, owner, store, hearts, setMessage);
  const top = useRef<HTMLHeadingElement>(null);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  if (heart.other) return <SupplierNotice lang={lang} kind="other" title={title} />;
  return (
    <div className={shared.page}>
      <div className={shared.head + " " + css.head}>
        <div><h1 ref={top} tabIndex={-1}>{title[lang]}</h1>
          <p>{t("ابحث عن أفضل المصانع وصنّع منتجاتك بالشكل الذي تحتاجه", "Find the best factories and have your products made the way you need")}</p></div>
        <div className={css.ways}>
          {mayRead && <a className={css.quiet} href={"/supplier/manufacturing?" + new URLSearchParams({ store })}><ClipboardList size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("طلباتي للتصنيع", "My manufacturing requests")}</span></a>}
          {mayAsk && <a className={css.main} href={newRequestAddress(store)}><SquarePlus size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("طلب تصنيع", "Request manufacturing")}</span></a>}
        </div>
      </div>

      <form className={shared.filters} role="search" aria-label={t("البحث", "Search")} onSubmit={event => { event.preventDefault(); go({}, true); }}>
        <div className={shared.row}>
          <label className={shared.find}><Search size={20} strokeWidth={1.5} aria-hidden="true" />
            <input type="search" value={words} maxLength={100} enterKeyHint="search" onChange={event => type(event.target.value)}
              aria-label={t("ابحث عن مصنع", "Search for a factory")} placeholder={t("ابحث عن مصنع ...", "Search for a factory ...")} /></label>
        </div>
      </form>
      <Said lang={lang} lines={message} close={() => { setMessage([]); top.current?.focus({ preventScroll: true }); }} />

      <section ref={panel} aria-label={title[lang]} aria-busy={waiting || undefined}>
        {items.length > 0 && <p className={css.count}>{countFactories(total, lang)}</p>}
        {items.length ? <ul className={css.cards}>{items.map(factory => (
          <Card key={factory.id} lang={lang} store={store} factory={factory} kept={heart.kept(factory.id)} press={() => void heart.press(factory.id)} />
        ))}</ul>
          : <p className={shared.empty}>{address.search ? t("لا يوجد مصنع مطابق. غيّر البحث.", "No factory matches. Change the search.")
            : t("لا توجد مصانع في القائمة بعد. يظهر المصنع هنا بعد أن ينشر ملفه.", "No factory is listed yet. A factory appears here after publishing a profile.")}</p>}
      </section>
      {total > 0 && <Pager lang={lang} page={page} size={size} total={total} shown={items.length} chosen={chosen.size} to={n => href(address, { page: n })} go={go} />}
    </div>
  );
}

/** The hearts of one page. `kept` is null where no heart is shown. */
export function useHearts(lang: Locale, owner: string, store: string, given: string[] | null, say: (lines: string[]) => void) {
  const [hearts, setHearts] = useState(() => new Set(given));
  // Somebody else has signed in on this browser: nothing of this page stays.
  const [other, setOther] = useState(false);
  const running = useRef(new Set<string>());
  async function press(id: string) {
    if (running.current.has(id)) return;
    running.current.add(id);
    const wanted = !hearts.has(id), answer = await setHeart(owner, store, id, wanted);
    // The second half of a double press must not take the first one back.
    setTimeout(() => running.current.delete(id), 800);
    if (!answer.ok) return answer.code === "other_account" ? setOther(true) : say([heartWords(answer.code, lang)]);
    say([]);
    setHearts(now => { const next = new Set(now); if (wanted) next.add(id); else next.delete(id); return next; });
  }
  return { other, press, kept: (id: string) => given && hearts.has(id) };
}

export function HeartButton({ lang, name, kept, press }: { lang: Locale; name: string; kept: boolean; press: () => void }) {
  return <button type="button" className={css.heart} aria-pressed={kept} aria-label={(lang === "ar" ? "المفضلة: " : "Favourite: ") + name} onClick={press}><Heart size={18} strokeWidth={1.5} aria-hidden="true" /></button>;
}

/** What went wrong, with a way to close it. The box is always there, so that a reader hears what comes into it. */
export function Said({ lang, lines, close }: { lang: Locale; lines: string[]; close: () => void }) {
  return (
    <div className={shared.messageBox} role="status">
      {lines.length > 0 && <div className={shared.message}><ul>{lines.map(line => <li key={line}>{line}</li>)}</ul>
        <button type="button" aria-label={lang === "ar" ? "إغلاق الرسالة" : "Close message"} onClick={close}><X size={20} strokeWidth={1.5} aria-hidden="true" /></button></div>}
    </div>
  );
}

/** How long it takes, how many at least, and the stars once somebody has given some. */
export function Facts({ lang, factory: { leadDays, minimumUnits, rating } }: { lang: Locale; factory: Partner }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <ul className={css.facts}>
      {leadDays !== undefined && <li>{t("مدة الإنتاج:", "Production time:")} <b>{countDays(leadDays, lang)}</b></li>}
      {minimumUnits !== undefined && <li>{t("الحد الأدنى للطلب:", "MOQ:")} <b><bdi>{minimumUnits.toLocaleString("en-US")}</bdi></b></li>}
      {typeof rating === "number" && <li><Star size={16} aria-hidden="true" /><b><bdi>{rating.toFixed(1)}</bdi></b> {t("التقييم", "Rating")}</li>}
    </ul>
  );
}

function Card({ lang, store, factory, kept, press }: { lang: Locale; store: string; factory: Partner; kept: boolean | null; press: () => void }) {
  const name = shown(factory.name, lang), city = shown(factory.city, lang);
  return (
    <li className={css.card}>
      <div className={css.cover}>{kept !== null && <HeartButton lang={lang} name={name} kept={kept} press={press} />}</div>
      <div className={css.inside}>
        <span className={css.logo} aria-hidden="true">{[...name][0]}</span>
        <h2 id={"factory-" + factory.id}><bdi>{name}</bdi></h2>
        {city && <p className={css.place}><MapPin size={16} strokeWidth={1.5} aria-hidden="true" /><bdi>{city}</bdi></p>}
        <Facts lang={lang} factory={factory} />
        <a className={css.view} href={factoryAddress(store, factory.id)} aria-describedby={"factory-" + factory.id}><Eye size={18} strokeWidth={1.5} aria-hidden="true" /><span>{lang === "ar" ? "عرض المصنع" : "View factory"}</span></a>
      </div>
    </li>
  );
}
