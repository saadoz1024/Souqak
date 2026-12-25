"use client";
import { ChevronDown, Heart, Lock, MapPin, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { anythingLocked, compareAddress, figure, leftOutWords, nameOf, nothingOpen, readStoresAddress, reasonWords, refusalWords, refused, setWatched, sorts,
  sortWords, storeAddress, storesAddress, type Kind, type StoresAddress } from "../../lib/investor";
import type { Measure, StoreList } from "../../lib/server/investor";
import { InvestorNotice } from "./investor-frame";
import { Pager, useList } from "./supplier-list";
import look from "./investor-store.module.css";
import css from "./investor-stores.module.css";
import shared from "./products.module.css";

const title = { ar: "استكشف المتاجر", en: "Explore stores" };
type Card = StoreList["stores"][number];

/** I003. Every store here agreed to show investors at least one group of its figures. */
export function InvestorStores({ lang, account, store, address, list, canCompare, canWatch }: {
  lang: Locale; account: string; store: string; address: StoresAddress; list: StoreList; canCompare: boolean; canWatch: boolean;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [said, say] = useState<string[]>([]);
  const [other, setOther] = useState(false);
  const { waiting, chosen, words, setWords, panel, go, type } = useList<StoresAddress>({ lang, address, list, page: list.page,
    rows: list.stores.map(card => card.store).join(" "), href: (now, change) => storesAddress(store, now, change), read: readStoresAddress, say });
  if (other) return <InvestorNotice lang={lang} kind="other" title={title} />;

  const filtered = Boolean(address.search || address.category || address.city || address.watched);
  const clear = () => { setWords(""); go({ search: "", category: "", city: "", watched: "" }); };
  const pick = (name: "category" | "city", label: string, all: string, values: string[]) => (
    <div className={shared.pick + " " + css.pick}><span id={name + "-label"}>{label}</span>
      <select aria-labelledby={name + "-label"} value={chosen[name]} onChange={event => go({ [name]: event.target.value })}>
        <option value="">{all}</option>
        {/* A choice from an old address may be gone. It stays visible, or nobody could take it back. */}
        {[...new Set([...values, ...(chosen[name] ? [chosen[name]] : [])])].map(value => <option key={value}>{value}</option>)}
      </select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></div>
  );

  return (
    <div className={shared.page + " " + look.touch}>
      <div className={shared.head}><div><h1>{title[lang]}</h1><p>{t("اكتشف متاجر واعدة بناءً على الأداء والنمو", "Find promising stores by performance and growth")}</p></div></div>
      <div className={shared.filters}>
        <form className={shared.row + " " + css.row} role="search" onSubmit={event => { event.preventDefault(); go({ search: words.trim() }); }}>
          <label className={shared.find}><Search size={18} strokeWidth={1.5} aria-hidden="true" /><span className="spoken">{t("ابحث عن تاجر", "Search for a merchant")}</span>
            <input type="search" value={words} maxLength={100} placeholder={t("ابحث عن تاجر ...", "Search for a merchant ...")} onChange={event => type(event.target.value)} /></label>
          {pick("category", t("التصنيف:", "Category:"), t("الكل", "All"), list.categories)}
          {pick("city", t("الموقع:", "Location:"), t("الكل", "All"), list.cities)}
          <div className={shared.pick + " " + css.pick}><span id="sort-label">{t("الترتيب:", "Sort:")}</span>
            <select aria-labelledby="sort-label" value={chosen.sort} onChange={event => go({ sort: event.target.value })}>
              {sorts.map(sort => <option key={sort} value={sort}>{sortWords(sort, lang)}</option>)}
            </select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></div>
        </form>
        <div className={css.under}>
          <label className={css.only}><input type="checkbox" checked={chosen.watched === "1"} onChange={event => go({ watched: event.target.checked ? "1" : "" })} />
            <span>{t("المتاجر المفضلة فقط", "Favourite stores only")}</span></label>
          {filtered && <button type="button" className={css.clear} onClick={clear}>{t("مسح التصفية", "Clear filters")}</button>}
        </div>
      </div>
      <div role="alert" className={css.said}>{said.map(line => <p key={line}>{line}</p>)}</div>
      <section ref={panel} className={css.stores} aria-label={t("المتاجر", "Stores")} aria-busy={waiting || undefined} tabIndex={-1}>
        {list.stores.length ? <ul>{list.stores.map(card => <StoreCard key={card.store} {...{ lang, account, store, card, canCompare, canWatch, say }} gone={() => setOther(true)} />)}</ul>
          : <div className={css.none}><p>{filtered ? t("لا يوجد متجر مطابق. جرّب كلمة أخرى أو امسح التصفية.", "No store matches. Try another word or clear the filters.")
            : t("لم يوافق أي متجر بعد على مشاركة أرقامه مع المستثمرين.", "No store has agreed to share its figures with investors yet.")}</p>
            {filtered && <button type="button" className={css.clear} onClick={clear}>{t("مسح التصفية", "Clear filters")}</button>}</div>}
      </section>
      <Pager lang={lang} page={list.page} size={list.size} total={list.total} shown={list.stores.length} chosen={chosen.size}
        to={page => storesAddress(store, address, { page })} go={go} />
    </div>
  );
}

function StoreCard({ lang, account, store, card, canCompare, canWatch, say, gone }: {
  lang: Locale; account: string; store: string; card: Card; canCompare: boolean; canWatch: boolean; say: (lines: string[]) => void; gone: () => void;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const name = nameOf(card.name, lang);

  return (
    <li className={css.card}>
      <div className={css.top}>
        <span className={css.logo} aria-hidden="true">{[...name][0]}</span>
        <div className={css.who}><a href={storeAddress(store, card.store)}><bdi>{name}</bdi></a>
          {card.city && <p><MapPin size={14} strokeWidth={1.5} aria-hidden="true" /><bdi>{card.city}</bdi></p>}</div>
        {canWatch && <Favourite {...{ lang, account, store, name, say, gone }} target={card.store} watched={card.watched} />}
      </div>
      {card.categories.length > 0 && <p className={css.kinds}>{card.categories.map(kind => <bdi key={kind}>{kind}</bdi>)}</p>}
      <dl className={css.facts}>
        <Fact lang={lang} name={t("الإيرادات", "Revenue")} measure={card.salesMinor} kind="money" />
        <Fact lang={lang} name={t("معدل النمو", "Growth rate")} measure={card.salesGrowthPercent} kind="growth" />
        <Fact lang={lang} name={t("الطلبات", "Orders")} measure={card.orders} kind="count" />
      </dl>
      <p className={css.when}>{t("آخر أربعة أسابيع كاملة", "The last four whole weeks")}</p>
      {nothingOpen(card.access) && anythingLocked(card.access) && <p className={css.locked}><Lock size={16} strokeWidth={1.5} aria-hidden="true" />{t("أرقام هذا التاجر ليست في باقتك.", "This merchant's figures are not in your plan.")}</p>}
      {canCompare && <a className={css.compare} href={compareAddress(store, [card.store])}>{t("إضافة إلى المقارنة", "Add to comparison")}<span className="spoken">: {name}</span></a>}
    </li>
  );
}

/** Puts a store on the investor's list and takes it off again. */
export function Favourite({ lang, account, store, target, name, watched, say, gone }: {
  lang: Locale; account: string; store: string; target: string; name: string; watched: boolean; say: (lines: string[]) => void; gone: () => void;
}) {
  const [now, setNow] = useState(watched), busy = useRef(false);
  useEffect(() => setNow(watched), [watched]);

  async function mark() {
    // A second press while the first is on its way would undo what nobody has seen yet.
    if (busy.current) return;
    busy.current = true;
    say([]);
    setNow(!now);
    const answer = await setWatched(account, store, target, !now);
    busy.current = false;
    if (!refused(answer)) return;
    setNow(now);
    if (answer === "other_account") return gone();
    say([refusalWords(answer, lang)]);
  }

  return <button type="button" className={css.heart} aria-pressed={now} onClick={mark} aria-label={(lang === "ar" ? "المفضلة: " : "Favourite: ") + name}>
    <Heart size={18} strokeWidth={1.5} fill={now ? "currentColor" : "none"} aria-hidden="true" /></button>;
}

/** One figure, or in plain words why there is none. */
export function Fact({ lang, name, measure, kind }: { lang: Locale; name: string; measure: Measure; kind: Kind }) {
  const value = figure(measure, kind, lang), less = leftOutWords(measure.weeksLeftOut, lang);
  return (
    <div><dt>{name}</dt>
      <dd className={value === null ? css.why : undefined}>{value === null ? reasonWords(measure.reason, lang) : <bdi dir={kind === "money" ? undefined : "ltr"}>{value}</bdi>}
        {value !== null && less && <small>{less}</small>}</dd></div>
  );
}
