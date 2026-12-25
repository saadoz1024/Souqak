import { Star } from "lucide-react";
import { Suspense } from "react";
import type { Locale } from "../../lib/catalog";
import { say } from "../../lib/staff-applications";
import { inWords, staffPlaces, type Pair, type PlaceKey } from "../../lib/staff-pages";
import { MenuIcon, type MenuIconName } from "./dashboard-icons";
import css from "./staff-applications.module.css";
import { Nothing } from "./staff-parts";
import own from "./staff-parts.module.css";

/** Work of one kind. `count` is null when the server did not answer: that is said, and never shown as 0. */
export type OpenWork = { href: string; words: Pair; count: Promise<string | null> };
export type OpenPlace = { key: PlaceKey; work: OpenWork[] };

const icons: Record<PlaceKey, MenuIconName | null> = { applications: "store", listings: "box", reviews: null, content: "web", people: "users", money: "wallet" };

/** One card for each place this person may open, with the work that waits there. `later`: they also have rights whose pages do not exist yet. */
export function StaffStart({ lang, places, later }: { lang: Locale; places: OpenPlace[]; later: boolean }) {
  const t = say(lang), soon = t("طلبات الدعم والنزاعات ليست في هذه الصفحات بعد.", "Support requests and disputes are not on these pages yet.");
  if (!places.length) return <section className={css.list} aria-label={t("العمل المفتوح", "Open work")}><Nothing icon="clock" title={t("لا توجد صفحة لصلاحياتك بعد", "There is no page for your rights yet")}
    text={(later ? soon + " " : "") + t("إذا كنت تحتاج صفحة أخرى فاطلب صلاحيتها من مسؤول الفريق.", "If you need another page, ask the person who manages the team for its right.")} /></section>;
  return (
    <>
      <ul className={own.places}>
        {places.map(({ key, work }) => {
          const { href, name, text } = staffPlaces[key], icon = icons[key];
          return (
            <li key={key}>
              <div><span className={css.round}>{icon ? <MenuIcon name={icon} size={24} /> : <Star size={24} strokeWidth={1.25} aria-hidden="true" />}</span>
                <div><h2><a href={href}>{inWords(name, lang)}</a></h2><p>{inWords(text, lang)}</p></div></div>
              {work.length > 0 && <ul>{work.map(({ href, words, count }) => <li key={href}><a href={href}><span>{inWords(words, lang)}</span>
                <Suspense fallback={<i className={css.bar} aria-hidden="true" />}><Count lang={lang} count={count} /></Suspense></a></li>)}</ul>}
            </li>
          );
        })}
      </ul>
      {later && <p className={own.help + " " + own.gapAbove}>{soon}</p>}
    </>
  );
}

async function Count({ lang, count }: { lang: Locale; count: Promise<string | null> }) {
  const found = await count;
  return found === null ? <em>{say(lang)("لم يُحمَّل العدد", "Number not loaded")}</em> : <b data-open={found !== "0" || undefined}>{found}</b>;
}
