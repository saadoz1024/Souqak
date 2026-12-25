"use client";
import { GitCompareArrows, Heart, MessageCircle, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { canWithdraw, chatAddress, compareAddress, enquiryWords, interestWords, messagesAddress, nameOf, readStoresAddress, refusalWords, refused, storeAddress, storesAddress,
  withdraw } from "../../lib/investor";
import type { Enquiries, Enquiry, StoreList } from "../../lib/server/investor";
import type { NoticeList } from "../../lib/server/notifications";
import { day } from "../../lib/supplier-orders";
import { InvestorNotice } from "./investor-frame";
import { Figure, WeeksChart, type ChartStore } from "./investor-store";
import { Fact, Favourite } from "./investor-stores";
import { openQuestion } from "./question";
import css from "./investor-home.module.css";
import look from "./investor-store.module.css";
import shared from "./products.module.css";

/** I001. `closed`: Souqak has not opened the stores' figures to investors. `enquiries` is null for a person who may not write any. */
export function InvestorHome({ lang, account, store, list, drawn, enquiries, notices, canCompare, canWatch }: {
  lang: Locale; account: string; store: string; list: StoreList | "closed" | "failed"; drawn: ChartStore[]; enquiries: Enquiries | "failed" | null; notices: NoticeList | null;
  canCompare: boolean; canWatch: boolean;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, id = useId();
  const [said, say] = useState<string[]>([]), [other, setOther] = useState(false);
  if (other) return <InvestorNotice lang={lang} kind="other" title={{ ar: "الرئيسية", en: "Home" }} />;

  const everything = readStoresAddress(new URLSearchParams()), saved = storesAddress(store, everything, { watched: "1" });
  const heads = [t("التاجر", "Merchant"), t("الفئة", "Category"), t("نمو (30 يوم)", "Growth (30 days)"), t("الإيرادات الشهرية", "Monthly revenue"), t("الإجراءات", "Actions")];
  const failed = <p role="alert">{t("تعذّر تحميل هذا الجزء الآن. حمّل الصفحة من جديد.", "This part could not be loaded just now. Load the page again.")}</p>;
  const actions: [typeof Search, string, string, string][] = [
    [Search, storesAddress(store, everything), t("استكشف متجراً جديداً", "Explore a new store"), t("ابحث عن فرص استثمارية", "Search for opportunities")],
    [Heart, saved, t("المتاجر المحفوظة", "Saved stores"), t("عرض ومتابعة المتاجر", "View and follow stores")],
    ...(canCompare ? [[GitCompareArrows, compareAddress(store, []), t("مقارنة المتاجر", "Compare stores"), t("قارن بين حتى 4 متاجر", "Compare up to 4 stores")] as [typeof Search, string, string, string]] : []),
    [MessageCircle, messagesAddress(store), t("الرسائل", "Messages"), t("فتح المحادثات", "Open conversations")],
  ];

  return (
    <div className={shared.page + " " + look.touch}>
      <div className={shared.head}><div><h1>{t("أهلاً بالمستثمر", "Hello, investor")}</h1><p>{t("متاجر قائمتك واستفساراتك في مكان واحد", "The stores on your list and your enquiries in one place")}</p></div></div>
      {typeof list === "object" && <section className={look.card} aria-label={t("أرقام قائمتك", "Figures of your list")}><dl className={look.facts}>
        <Fact lang={lang} name={t("المتاجر في قائمتك", "Stores on your list")} measure={{ value: list.total }} kind="count" />
        <Fact lang={lang} name={t("إجمالي الإيرادات", "Total revenue")} measure={{ value: list.totalSalesMinor, weeksLeftOut: list.weeksLeftOut, reason: "no_data" }} kind="money" />
        <Fact lang={lang} name={t("متوسط النمو الشهري", "Average monthly growth")} measure={{ value: list.averageGrowthPercent, reason: "no_data" }} kind="growth" />
      </dl></section>}
      <nav className={css.actions} aria-label={t("إجراءات سريعة", "Quick actions")}><ul>{actions.map(([Icon, href, name, words]) => <li key={href}><a href={href}>
        <Icon size={20} strokeWidth={1.5} aria-hidden="true" /><span><b>{name}</b><small>{words}</small></span></a></li>)}</ul></nav>
      <div role="alert" className={look.said}>{said.map(line => <p key={line}>{line}</p>)}</div>

      <section className={look.card} aria-labelledby={id + "list"}><h2 id={id + "list"}>{t("المتاجر في قائمتك الاستثمارية", "Stores on your investment list")}</h2>
        {list === "closed" ? <p>{refusalWords("investors_closed", lang)}</p> : list === "failed" ? failed : !list.stores.length
          ? <p>{t("قائمتك فارغة. ", "Your list is empty. ")}<a href={storesAddress(store, everything)}>{t("استكشف المتاجر واضغط على القلب لتحفظ متجراً", "Explore stores and press the heart to save one")}</a></p>
          : <><div className={look.wide + " " + css.list} tabIndex={0} role="group" aria-labelledby={id + "list"}><table>
            <thead><tr>{heads.map(head => <th key={head} scope="col">{head}</th>)}</tr></thead>
            <tbody>{list.stores.map(card => { const name = nameOf(card.name, lang); return <tr key={card.store}>
              <th scope="row"><a href={storeAddress(store, card.store)}><bdi>{name}</bdi></a>{card.city && <small className={css.under}><bdi>{card.city}</bdi></small>}</th>
              <td data-name={heads[1]}>{card.categories.map((kind, i) => <span key={kind}>{i > 0 && t("، ", ", ")}<bdi>{kind}</bdi></span>)}</td>
              <td data-name={heads[2]}><Figure lang={lang} measure={card.salesGrowthPercent} kind="growth" /></td><td data-name={heads[3]}><Figure lang={lang} measure={card.salesMinor} kind="money" /></td>
              <td><div className={css.does}>{canWatch && <Favourite {...{ lang, account, store, name, say }} target={card.store} watched={card.watched} gone={() => setOther(true)} />}
                {canCompare && <a href={compareAddress(store, [card.store])}>{t("إضافة إلى المقارنة", "Add to comparison")}<span className="spoken">: {name}</span></a>}</div></td></tr>; })}</tbody></table></div>
            {list.total > list.stores.length && <p className={css.all}><a href={saved}>{t(`عرض الكل (${list.total})`, `View all (${list.total})`)}</a></p>}</>}
      </section>

      {drawn.length > 0 && <section className={look.card} aria-labelledby={id + "chart"}><h2 id={id + "chart"}>{t("إيرادات متاجر قائمتك، آخر 30 يوم", "Revenue of the stores on your list, last 30 days")}</h2>
        {drawn.length === 1 && <p className={css.one}><bdi>{drawn[0]!.name}</bdi></p>}
        <WeeksChart lang={lang} stores={drawn} table />
        {drawn.length > 1 && <a href={compareAddress(store, drawn.map(one => one.id))}>{t("افتح المقارنة الكاملة", "Open the full comparison")}</a>}</section>}

      {enquiries && <section className={look.card} aria-labelledby={id + "asked"}><h2 id={id + "asked"}>{t("استفساراتك", "Your enquiries")}</h2>
        {enquiries === "failed" ? failed : <Asked {...{ lang, account, store, enquiries, say }} gone={() => setOther(true)} />}</section>}

      <section className={look.card} aria-labelledby={id + "news"}><h2 id={id + "news"}>{t("الإشعارات", "Notifications")}</h2>
        {!notices ? failed : !notices.items.length ? <p>{t("لا توجد إشعارات بعد.", "There are no notifications yet.")}</p> : <ul className={css.rows}>{notices.items.map(one => <li key={one.id}>
          <div><b>{lang === "ar" ? one.titleAr : one.titleEn}</b><p>{lang === "ar" ? one.textAr : one.textEn}</p></div>
          <p className={css.aside}>{!one.read && <span className={css.state}>{t("غير مقروء", "Unread")}</span>}<time dateTime={one.at}>{day(one.at, lang)}</time></p></li>)}</ul>}
      </section>
    </div>
  );
}

/** The investor's own enquiries, newest first. An open one can be taken back, after a question. */
function Asked({ lang, account, store, enquiries, say, gone }: { lang: Locale; account: string; store: string; enquiries: Enquiries; say: (lines: string[]) => void; gone: () => void }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, router = useRouter(), id = useId();
  const [items, setItems] = useState(enquiries.items), [asking, ask] = useState<Enquiry | null>(null), [busy, setBusy] = useState(""), question = useRef<HTMLDialogElement>(null);
  useEffect(() => setItems(enquiries.items), [enquiries]);
  useEffect(() => { if (asking && !question.current!.open) openQuestion(question.current!); }, [asking]);
  const nameIn = (one: Enquiry) => one.store ? nameOf(one.store.name, lang) : "";

  async function takeBack(one: Enquiry) {
    ask(null);
    if (busy) return;
    setBusy(one.id);
    say([]);
    const answer = await withdraw(account, store, one);
    setBusy("");
    if (!refused(answer)) return setItems(now => now.map(old => old.id === one.id ? { ...old, ...answer, store: old.store } : old));
    if (answer === "other_account") return gone();
    say([refusalWords(answer, lang)]);
    // It stands differently now, or may do: show how.
    if (answer === "stale" || answer === "state" || answer === "unconfirmed") router.refresh();
  }

  if (!items.length) return <p>{t("لم ترسل أي استفسار بعد. افتح متجراً واضغط «مراسلة صاحب المتجر».", "You have not sent an enquiry yet. Open a store and press \"Message the owner\".")}</p>;
  return <>
    <ul className={css.rows}>{items.map(one => <li key={one.id} aria-busy={busy === one.id || undefined}>
      <div>{one.store && <a href={storeAddress(store, one.store.id)}><bdi>{nameIn(one)}</bdi></a>}<p>{interestWords(one.interest, lang)} · <time dateTime={one.createdAt}>{day(one.createdAt, lang)}</time></p>
        <p className={css.words} dir="auto">{one.message}</p></div>
      <p className={css.aside}><span className={css.state}>{enquiryWords(one.state, lang)}</span><a href={chatAddress(store, one.chat)}>{t("افتح المحادثة", "Open the chat")}<span className="spoken">: {nameIn(one)}</span></a>
        {canWithdraw(one) && <button type="button" className={css.back} onClick={() => ask(one)}>{busy === one.id ? t("جارٍ السحب…", "Withdrawing…") : t("سحب", "Withdraw")}<span className="spoken">: {nameIn(one)}</span></button>}</p></li>)}</ul>
    {enquiries.total > items.length && <p className={css.all}>{t(`هذه أحدث ${items.length} من ${enquiries.total}.`, `These are the newest ${items.length} of ${enquiries.total}.`)}</p>}
    {asking && <dialog ref={question} className={look.window + " " + css.question} aria-labelledby={id + "ask"} aria-describedby={id + "why"} onClose={() => ask(null)}>
      <h2 id={id + "ask"}>{t("سحب استفسارك من ", "Withdraw your enquiry to ")}<bdi>{nameIn(asking)}</bdi>{t("؟", "?")}</h2>
      <p id={id + "why"}>{t("يرى صاحب المتجر أنه مسحوب، ولا يمكن التراجع عن ذلك.", "The owner sees that it was withdrawn. This cannot be undone.")}</p>
      <div className={look.acts}><button type="button" data-safe className={look.soft} onClick={() => question.current?.close()}>{t("إبقاء الاستفسار", "Keep the enquiry")}</button>
        <button type="button" className={look.main} onClick={() => { question.current?.close(); void takeBack(asking); }}>{t("سحب الاستفسار", "Withdraw the enquiry")}</button></div>
    </dialog>}
  </>;
}
