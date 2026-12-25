"use client";
import { ArrowLeft, ArrowRight, MapPin, SquarePlus } from "lucide-react";
import { useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { newRequestAddress, shown, type Partner } from "../../lib/factories";
import { Facts, HeartButton, Said, useHearts } from "./factories";
import { SupplierNotice } from "./supplier-frame";
import shared from "./products.module.css";
import list from "./factories.module.css";
import css from "./factory-page.module.css";

export const title = { ar: "تفاصيل المصنع", en: "Factory details" };

function Head({ lang, store, top }: { lang: Locale; store: string; top?: React.Ref<HTMLHeadingElement> }) {
  const Back = lang === "ar" ? ArrowRight : ArrowLeft;
  return (
    <div className={css.top}>
      <a href={"/supplier/factories?" + new URLSearchParams({ store })} aria-label={lang === "ar" ? "العودة إلى المصانع" : "Back to factories"}><Back size={20} strokeWidth={1.5} aria-hidden="true" /></a>
      <h1 ref={top} tabIndex={-1}>{title[lang]}</h1>
    </div>
  );
}

/** S015. The profile holds no past work, pictures, reviews, certificates or years, so those parts of the drawing are not here. */
export function FactoryPage({ lang, owner, store, factory, kept, mayAsk }: {
  lang: Locale;
  /** The account that this page was drawn for. */
  owner: string;
  store: string; factory: Partner;
  /** Null: no right to keep any, or it could not be read. */
  kept: boolean | null;
  mayAsk: boolean;
}) {
  const [message, setMessage] = useState<string[]>([]);
  const heart = useHearts(lang, owner, store, kept === null ? null : kept ? [factory.id] : [], setMessage), now = heart.kept(factory.id);
  const top = useRef<HTMLHeadingElement>(null);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  if (heart.other) return <SupplierNotice lang={lang} kind="other" title={title} />;
  const name = shown(factory.name, lang), city = shown(factory.city, lang);
  const words = (labels: Partner["products"] | undefined) => [...new Set((labels ?? []).map(label => shown(label, lang)).filter(Boolean))];
  const lists = [
    { key: "products", head: t("المنتجات القابلة للتصنيع", "Products it can make"), names: words(factory.products) },
    { key: "skills", head: t("القدرات", "Capabilities"), names: words(factory.capabilities) },
  ].filter(({ names }) => names.length);
  return (
    <div className={shared.page}>
      <Head lang={lang} store={store} top={top} />
      <Said lang={lang} lines={message} close={() => { setMessage([]); top.current?.focus({ preventScroll: true }); }} />
      <section className={css.card} aria-labelledby="factory-name">
        <div className={css.cover}><span className={list.logo} aria-hidden="true">{[...name][0]}</span>
          {now !== null && <HeartButton lang={lang} name={name} kept={now} press={() => void heart.press(factory.id)} />}</div>
        <div className={css.about}>
          <h2 id="factory-name"><bdi>{name}</bdi></h2>
          {city && <p className={list.place}><MapPin size={16} strokeWidth={1.5} aria-hidden="true" /><bdi>{city}</bdi></p>}
          <Facts lang={lang} factory={factory} />
        </div>
        {mayAsk && <a className={list.main} href={newRequestAddress(store, factory.id)}><SquarePlus size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("طلب تصنيع", "Request manufacturing")}</span></a>}
      </section>
      {lists.map(({ key, head, names }) => (
        <section key={key} className={css.part} aria-labelledby={"part-" + key}>
          <h2 id={"part-" + key}>{head}</h2>
          <ul>{names.map(one => <li key={one}><bdi>{one}</bdi></li>)}</ul>
        </section>
      ))}
    </div>
  );
}

/** The factory is not listed now. Which of the reasons it is, the server does not say. */
export function FactoryMissing({ lang, store }: { lang: Locale; store: string }) {
  return (
    <div className={shared.page}>
      <Head lang={lang} store={store} />
      <div className={shared.notice}><p>{lang === "ar" ? "هذا المصنع غير موجود في القائمة الآن." : "This factory is not in the list now."}</p>
        <a href={"/supplier/factories?" + new URLSearchParams({ store })}>{lang === "ar" ? "عرض كل المصانع" : "See all factories"}</a></div>
    </div>
  );
}
