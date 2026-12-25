// The times that a store asked for, the newest first, each with what the Souqak team answered. There is nothing to press here:
// confirming, declining and cancelling belong to that team (staff-bookings.tsx).
import { momentName, sessionNames, stateNames } from "../../lib/bookings";
import type { Locale, Text } from "../../lib/catalog";
import type { Bookings as Found } from "../../lib/server/bookings";
import { bookingsPage, kindPage, lastPage, providerPage, servicesPage, servicesTitle } from "../../lib/services";
import { Pages, Said, ServicesHead } from "./services";
import base from "./services.module.css";
import css from "./bookings.module.css";

export const bookingsTitle: Text = { ar: "حجوزات المتجر", en: "The store's bookings" };

export function Bookings({ lang, store, found }: { lang: Locale; store: string; found: Found }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, { items, total, page, size } = found;
  const edge = base.button + " " + base.edge;
  return (
    <div className={base.page}>
      <ServicesHead lang={lang} title={bookingsTitle[lang]} trail={[{ title: servicesTitle, href: servicesPage(store) }]}
        text={t("المواعيد التي طلبها متجرك من الموديلات. يؤكدها فريق سوقك أو يعتذر عنها.", "The times your store asked models for. The Souqak team confirms or declines them.")} />
      {items.length ? (
        <ul className={css.list}>
          {items.map(({ id, provider, startsAt, session, notes, requestedAt, state, decidedAt, reason }) => (
            <li key={id} className={base.card + " " + css.row}>
              <div>
                <h2><a href={providerPage(store, "model", provider.id)}><Said text={provider.name} lang={lang} /></a></h2>
                <p><time dateTime={startsAt}>{momentName(startsAt, lang)}</time></p>
              </div>
              <span className={css.state} data-state={state}>{stateNames[state][lang]}</span>
              <dl>
                <div><dt>{t("نوع الجلسة", "Kind of session")}</dt><dd>{sessionNames[session][lang]}</dd></div>
                <div><dt>{t("وقت الطلب", "Asked on")}</dt><dd><time dateTime={requestedAt}>{momentName(requestedAt, lang)}</time></dd></div>
                {decidedAt && <div><dt>{t("وقت الرد", "Answered on")}</dt><dd><time dateTime={decidedAt}>{momentName(decidedAt, lang)}</time></dd></div>}
                {reason && <div className={css.notes}><dt>{state === "cancelled" ? t("سبب الإلغاء", "Why it was cancelled") : t("سبب الاعتذار", "Why it was declined")}</dt><dd><bdi>{reason}</bdi></dd></div>}
                {notes && <div className={css.notes}><dt>{t("ملاحظاتك", "Your notes")}</dt><dd><bdi>{notes}</bdi></dd></div>}
              </dl>
            </li>
          ))}
        </ul>
      ) : (
        <div className={base.card + " " + base.say}>
          {total > 0 ? <><p>{t("لا يوجد شيء في هذه الصفحة.", "There is nothing on this page.")}</p><a className={edge} href={bookingsPage(store)}>{t("الصفحة الأولى", "The first page")}</a></>
            : <><p>{t("لم يطلب متجرك أي موعد بعد.", "Your store has not asked for any time yet.")}</p><a className={edge} href={kindPage(store, "model")}>{t("عرض الموديل", "View models")}</a></>}
        </div>
      )}
      {items.length > 0 && <>
        <p className={css.zone}>{t("كل الأوقات بتوقيت الرياض.", "All times are in Riyadh.")}</p>
        <Pages lang={lang} page={page} last={lastPage(total, size)} href={to => bookingsPage(store, to)} />
      </>}
    </div>
  );
}
