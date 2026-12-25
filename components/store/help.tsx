import type { ReactNode } from "react";
import type { Locale } from "../../lib/catalog";
import {
  contactLink, helpIcon, longestSearch, mostAnswers, type HelpArticle, type HelpContact, type HelpIcon, type HelpTopic,
} from "../../lib/help";
import type { Help } from "../../lib/shop-page";
import type { HeaderData } from "./dashboard";
import { StoreFooter } from "./footer";
import { PageHeader } from "./page-header";
import css from "./help.module.css";

type Page = {
  lang: Locale;
  header: HeaderData;
  /** What staff published, or null when it could not be read. */
  help: Help | null;
};
const inLanguage = (lang: Locale) => (ar: string, en: string) => lang === "ar" ? ar : en;

/** W051: the ways to reach us, a search through all answers, and the topics. */
export function HelpPage({ searched = null, missing = false, ...page }: Page & {
  /** What somebody searched for and what was found, null when the search failed. */
  searched?: { words: string; answers: readonly HelpArticle[] | null } | null;
  /** The address names a topic that is not there. */
  missing?: boolean;
}) {
  const { lang, help } = page;
  const t = inLanguage(lang);
  return (
    <Frame {...page}>
      {missing && <p className={css.say} role="alert">{t("هذا الموضوع غير موجود. اختر موضوعًا من القائمة.", "This topic does not exist. Choose one from the list.")}</p>}
      {help && <Contacts lang={lang} contacts={help.contacts} />}
      <div className={css.top}>
        <div>
          <h2>{t("ما هو نوع الصعوبة التي تواجهها؟", "What kind of problem do you have?")}</h2>
          <p>{t("ابحث عن إجابات للأسئلة الشائعة التي قد تساعدك.", "Find answers to common questions that may help you.")}</p>
        </div>
        {/* A plain form: the search has an address of its own and works before the page's code has loaded. */}
        <form className={css.find} role="search" aria-label={t("البحث في المساعدة", "Search the help pages")} action="/help">
          <input key={searched?.words} type="search" name="q" defaultValue={searched?.words} maxLength={longestSearch} enterKeyHint="search" required
            aria-label={t("ابحث في الأسئلة الشائعة", "Search common questions")} placeholder={t("ابحث في الأسئلة الشائعة", "Search common questions")} />
          <button type="submit" aria-label={t("ابحث", "Search")}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.300-4.300" /></svg>
          </button>
        </form>
      </div>
      {searched && (
        <section className={css.found} aria-labelledby="found">
          <h2 id="found">{t("نتائج البحث عن", "Results for")} <bdi>«{searched.words}»</bdi></h2>
          {!searched.answers ? <Failed lang={lang}>{t("تعذّر البحث الآن.", "The search does not work right now.")}</Failed>
            : searched.answers.length === 0 ? <p className={css.say}>{t("لا توجد إجابة بهذه الكلمات. جرّب كلمات أخرى أو اختر موضوعًا.", "No answer has these words. Try other words or choose a topic.")}</p>
              : <Answers lang={lang} answers={searched.answers} topics={help?.topics ?? []} />}
          <p><a className={css.back} href="/help">{t("إلغاء البحث", "Clear the search")}</a></p>
        </section>
      )}
      {!help ? <Failed lang={lang}>{t("تعذّر تحميل مواضيع المساعدة الآن.", "The help topics cannot be loaded right now.")}</Failed>
        : help.topics.length === 0 ? <p className={css.say}>{t("لا توجد مواضيع مساعدة منشورة بعد.", "No help topics are published yet.")}</p>
          : <Topics lang={lang} topics={help.topics} />}
    </Frame>
  );
}

/** One topic with its answers, null when they could not be read. */
export function HelpTopicPage({ topic, answers, ...page }: Page & { topic: HelpTopic; answers: readonly HelpArticle[] | null }) {
  const { lang, help } = page;
  const t = inLanguage(lang);
  return (
    <Frame {...page} topic={topic}>
      {!answers ? <Failed lang={lang}>{t("تعذّر تحميل الإجابات الآن.", "The answers cannot be loaded right now.")}</Failed>
        : answers.length === 0 ? <p className={css.say}>{t("لا توجد إجابات منشورة في هذا الموضوع بعد.", "No answers are published in this topic yet.")}</p>
          : <Answers lang={lang} answers={answers} />}
      <p><a className={css.back} href="/help">{t("جميع مواضيع المساعدة", "All help topics")}</a></p>
      {help && <Contacts lang={lang} contacts={help.contacts} />}
    </Frame>
  );
}

function Frame({ lang, header, help, topic, children }: Page & { topic?: HelpTopic; children: ReactNode }) {
  const t = inLanguage(lang);
  const name = t("المساعدة والدعم", "Help and support");
  const about = topic ? topic.text?.[lang] : t("احصل على المساعدة بشأن الطلبات أو الأمور المتعلقة بسوقك", "Get help with orders or anything about Souqak");
  return (
    <>
      <PageHeader lang={lang} header={header} />
      <div className={css.page}>
        <nav aria-label={t("مسار الصفحة", "Breadcrumb")}>
          <ol className={css.crumbs}>
            <li><a href="/">{t("الرئيسية", "Home")}</a></li>
            <li>{topic ? <a href="/help">{name}</a> : <span aria-current="page">{name}</span>}</li>
            {topic && <li><span aria-current="page">{topic.title[lang]}</span></li>}
          </ol>
        </nav>
        <main className={css.panel}>
          <div className={css.head}>
            <h1>{topic ? topic.title[lang] : name}</h1>
            {about && <p>{about}</p>}
          </div>
          <div className={css.body}>{children}</div>
        </main>
      </div>
      <StoreFooter lang={lang} contacts={help?.contacts ?? []} />
    </>
  );
}

function Failed({ lang, children }: { lang: Locale; children: ReactNode }) {
  return (
    <div className={css.say}>
      <p role="alert">{children}</p>
      <a className={css.back} href="">{lang === "ar" ? "حاول مرة أخرى" : "Try again"}</a>
    </div>
  );
}

function Contacts({ lang, contacts }: { lang: Locale; contacts: readonly HelpContact[] }) {
  const t = inLanguage(lang);
  return (
    <section id="contact" className={css.contacts} aria-label={t("تواصل معنا", "Contact us")}>
      {contacts.length === 0 && <p>{t("لم ننشر بعد وسيلة للتواصل معنا.", "We have not published a way to contact us yet.")}</p>}
      {contacts.map(one => {
        const link = contactLink(one), mail = one.slot === "help-email";
        return (
          <div className={css.contact} key={one.slot + one.contact}>
            <h2>{one.title[lang]}</h2>
            {one.hours && <p className={css.hours}>{one.hours[lang]}</p>}
            <p className={css.row}>
              {link && (
                <a className={css.reach} href={link}>
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    {mail ? <><path d="m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7" /><rect x="2" y="4" width="20" height="16" rx="2" /></>
                      : <path d="M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.600l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384" />}
                  </svg>
                  {mail ? t("أرسل بريدًا إلكترونيًا", "Send an email") : t("اتصل الآن", "Call now")}
                </a>
              )}
              {/* In words too: not every computer opens a mail or a call from a link. */}
              <bdi dir="ltr">{one.contact}</bdi>
            </p>
          </div>
        );
      })}
    </section>
  );
}

function Topics({ lang, topics }: { lang: Locale; topics: readonly HelpTopic[] }) {
  return (
    <ul className={css.topics}>
      {topics.map(({ id, icon, title, text }) => (
        <li className={css.topic} key={id}>
          <span className={css.icon}><Icon name={helpIcon(icon)} /></span>
          <h3 id={`topic-${id}`}>{title[lang]}</h3>
          {text && <p>{text[lang]}</p>}
          <a className={css.see} href={`/help/${id}`} aria-labelledby={`see-${id} topic-${id}`}><span id={`see-${id}`}>{lang === "ar" ? "عرض الكل" : "View all"}</span></a>
        </li>
      ))}
    </ul>
  );
}

function Answers({ lang, answers, topics = [] }: { lang: Locale; answers: readonly HelpArticle[]; topics?: readonly HelpTopic[] }) {
  const t = inLanguage(lang);
  return (
    <>
      <ul className={css.answers}>
        {answers.map(({ id, topicId, title, body }) => {
          const topic = topics.find(one => one.id === topicId);
          return (
            <li key={id}>
              <details id={id} open={answers.length === 1}>
                <summary><h3>{title[lang]}</h3></summary>
                <p className={css.answer}>{body[lang]}</p>
                {topic && <a className={css.back} href={`/help/${topic.id}`}>{t("المزيد في", "More in")} {topic.title[lang]}</a>}
              </details>
            </li>
          );
        })}
      </ul>
      {answers.length >= mostAnswers && <p className={css.say}>{t(`هذه أول ${mostAnswers} إجابة. ابحث بكلمات أدق لتجد غيرها.`, `These are the first ${mostAnswers} answers. Search with more exact words to find others.`)}</p>}
    </>
  );
}

const shapes: Record<HelpIcon, ReactNode> = {
  truck: <><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2M15 18H9M19 18h2a1 1 0 0 0 1-1v-3.650a1 1 0 0 0-.220-.624l-3.480-4.350A1 1 0 0 0 17.520 8H14" /><circle cx="17" cy="18" r="2" /><circle cx="7" cy="18" r="2" /></>,
  box: <><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 8.500h18M9 3v8.500h6V3M6.500 17.500h3" /></>,
  person: <><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></>,
  tools: <><circle cx="12" cy="12" r="10" /><g transform="translate(5.200 5.200) scale(.57)" strokeWidth="2.400"><path d="M14.700 6.300a1 1 0 0 0 0 1.400l1.600 1.600a1 1 0 0 0 1.400 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.910 7.910a1 1 0 0 1-2.999-3l7.910-7.910a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z" /></g></>,
  return: <path d="M21 9.500V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5M3 7.500h18M14 16h5a2.500 2.500 0 0 1 0 5h-1M16.500 13.500 14 16l2.500 2.500" />,
  card: <><rect width="20" height="14" x="2" y="5" rx="2" /><path d="M2 10h20M6 14h2" /></>,
  question: <><circle cx="12" cy="12" r="10" /><path d="M9.100 9a3 3 0 0 1 5.800 1c0 2-3 2.500-3 4.200M12 17.500h.01" /></>,
};

function Icon({ name }: { name: HelpIcon }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{shapes[name]}</svg>;
}
