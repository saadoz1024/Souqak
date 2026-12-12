"use client";

import { useEffect, useRef, useState } from "react";
import Drawer, { useRecordTrigger } from "./drawer";
import type { DashboardProps } from "./contract";
import styles from "./vendor.module.css";

type Stage = "loading" | "unavailable" | "failed" | "draft" | "review" | "publishing"
  | "denied" | "uncertain" | "published";

const copy = {
  ar: {
    title: "تفاصيل المنتج", products: "المنتجات", store: "دار الخزف", panel: "الظهور في المتجر",
    name: "كوب خزفي أزرق", price: "السعر", amount: "٤٥٫٠٠ ر.س.", information: "معلومات المنتج",
    sample: "بيانات تجريبية", capacity: "السعة", volume: "٣٥٠ مل", stock: "المخزون", units: "١٢ قطعة",
    product: "المنتج", status: "الحالة", details: "التفاصيل", open: "عرض التفاصيل",
    drafts: "مسوداتي", publishedList: "المنتجات المنشورة", checking: "تحقّق من الظهور في المتجر",
    address: "عنوان المنتج", draft: "مسودة محفوظة", hidden: "غير ظاهر للمتسوقين",
    explanation: "هذا المنتج مسودة، لذا لا يظهر في المتجر أو نتائج البحث.",
    review: "مراجعة النشر", question: "هل تريد نشر هذا المنتج؟", confirm: "تأكيد النشر", cancel: "إلغاء",
    consequence: "قد يظهر المنتج للمتسوقين فور نشره.", publishing: "جارٍ النشر…",
    published: "منشور", publicHint: "تحقّق من ظهور المنتج في نتائج البحث.", search: "البحث في المتجر",
    loading: "جارٍ تحميل تفاصيل المنتج…", unavailable: "المنتج غير متاح", failed: "تعذّر تحميل تفاصيل المنتج.",
    denied: "تعذّر نشر المنتج.", uncertain: "تعذّر تأكيد النشر.", refresh: "تحديث الحالة",
    recovery: "حدّث الحالة للتحقّق من المنتج قبل المحاولة مجددًا.",
  },
  en: {
    title: "Product details", products: "Products", store: "Clay House", panel: "Storefront visibility",
    name: "Blue ceramic mug", price: "Price", amount: "SAR 45.00", information: "Product information",
    sample: "Sample data", capacity: "Capacity", volume: "350 ml", stock: "Stock", units: "12 units",
    product: "Product", status: "Status", details: "Details", open: "View details",
    drafts: "My drafts", publishedList: "Published products", checking: "Check storefront visibility",
    address: "Product address", draft: "Saved draft", hidden: "Hidden from shoppers",
    explanation: "This draft is hidden from your storefront and search results.",
    review: "Review publication", question: "Publish this product?", confirm: "Confirm publication", cancel: "Cancel",
    consequence: "Shoppers may see it immediately after publication.", publishing: "Publishing…",
    published: "Published", publicHint: "Check whether the product appears in search results.", search: "Search storefront",
    loading: "Loading product details…", unavailable: "Product unavailable", failed: "Couldn’t load product details.",
    denied: "Couldn’t publish this product.", uncertain: "Couldn’t confirm publication.", refresh: "Refresh status",
    recovery: "Refresh the product status before trying again.",
  },
};

function Mug({ thumbnail = false }: { thumbnail?: boolean }) {
  const prefix = thumbnail ? "vendor-thumb-" : "vendor-detail-";
  return (
    <svg className={thumbnail ? styles.thumb : styles.portrait} aria-hidden="true" viewBox={thumbnail ? "132 19 350 280" : "0 0 600 320"} preserveAspectRatio="xMidYMid meet">
      <defs>
        <linearGradient id={prefix + "wall"} x2="0.9" y2="0.35"><stop stopColor="#d8ccb8"/><stop offset=".5" stopColor="#f7f3ea"/><stop offset="1" stopColor="#e9e0d2"/></linearGradient>
        <linearGradient id={prefix + "glaze"}><stop stopColor="#15394e"/><stop offset=".08" stopColor="#24546a"/><stop offset=".27" stopColor="#337691"/><stop offset=".53" stopColor="#478da3"/><stop offset=".76" stopColor="#397c97"/><stop offset="1" stopColor="#19475e"/></linearGradient>
        <linearGradient id={prefix + "rim"}><stop stopColor="#092a41"/><stop offset=".55" stopColor="#1a4b65"/><stop offset="1" stopColor="#5a9baa"/></linearGradient>
        <linearGradient id={prefix + "handle"} x2=".65" y2="1"><stop stopColor="#154057"/><stop offset=".5" stopColor="#4a90a5"/><stop offset="1" stopColor="#21475c"/></linearGradient>
        <linearGradient id={prefix + "shade"} x2="0" y2="1"><stop stopColor="#eaf2ec" stopOpacity=".28"/><stop offset=".11" stopColor="#fff" stopOpacity="0"/><stop offset=".7" stopColor="#182d3e" stopOpacity="0"/><stop offset="1" stopColor="#0d2437" stopOpacity=".52"/></linearGradient>
        <radialGradient id={prefix + "shadow"}><stop stopColor="#483422" stopOpacity=".53"/><stop offset="1" stopColor="#795f41" stopOpacity="0"/></radialGradient>
        <pattern id={prefix + "flecks"} width="37" height="31" patternUnits="userSpaceOnUse">
          <circle cx="6" cy="19" r=".9" fill="#082e49"/><circle cx="20" cy="11" r=".65" fill="#c2dde0"/>
          <circle cx="28" cy="24" r="1.2" fill="#134055"/><circle cx="32" cy="4" r=".8" fill="#104862"/>
        </pattern>
        <path id={prefix + "shape"} d="M169 79Q168 57 285 57T401 79L393 206Q390 264 285 264T177 206Z"/>
        <g id={prefix + "sprig"} fill="#ffefd0">
          <path d="M0 0Q-1-16 1-31Q-8-38 1-51Q10-39 3-31L2 0ZM1-24Q-13-23-16-38Q-3-36 1-24M2-17Q4-30 18-31Q15-18 2-17M0-9Q-14-9-17-22Q-5-21 0-9M2-3Q6-15 17-15Q13-4 2-3"/>
        </g>
      </defs>
      <path fill={"url(#" + prefix + "wall)"} d="M-600 0H1200V320H-600Z"/>
      <path fill="#fffcf4" opacity=".42" d="M-280 320 78 0h90l-358 320Zm149 0L227 0h186L55 320Z"/>
      <path d="M-600 247 1200 179V320H-600Z" fill="#e2d3bd" opacity=".43"/>
      <ellipse cx="250" cy="258" rx="218" ry="41" fill={"url(#" + prefix + "shadow)"}/>
      <ellipse cx="285" cy="260" rx="105" ry="15" fill={"url(#" + prefix + "shadow)"}/>
      <path d="M385 117C488 61 468 217 380 215" stroke="#143c53" fill="none" strokeWidth="25"/>
      <path d="M386 114C490 58 469 213 380 212" stroke={"url(#" + prefix + "handle)"} fill="none" strokeWidth="22"/>
      <path d="M400 101Q464 78 452 149" stroke="#acd2d5" opacity=".72" fill="none" strokeWidth="3"/>
      <ellipse cx="285" cy="248" rx="79" ry="21" fill="#ac7f5f"/>
      <use href={"#" + prefix + "shape"} fill={"url(#" + prefix + "glaze)"}/>
      <use href={"#" + prefix + "shape"} fill={"url(#" + prefix + "flecks)"} opacity=".54"/>
      <use href={"#" + prefix + "shape"} fill={"url(#" + prefix + "shade)"}/>
      <path d="M177 184C207 214 367 215 394 184M178 191C212 220 361 221 393 191" stroke="#fbe1b9" strokeWidth="2.5" fill="none"/>
      <g opacity=".95">
        <use href={"#" + prefix + "sprig"} transform="translate(285 196) scale(1.08 1.15)"/>
        <use href={"#" + prefix + "sprig"} transform="translate(240 193) skewY(7) scale(1 1.12)"/>
        <use href={"#" + prefix + "sprig"} transform="translate(330 193) skewY(-7) scale(1 1.12)"/>
        <use href={"#" + prefix + "sprig"} transform="translate(204 186) skewY(14) scale(.72 1.09)"/>
        <use href={"#" + prefix + "sprig"} transform="translate(366 186) skewY(-14) scale(.72 1.09)"/>
        <use href={"#" + prefix + "sprig"} transform="translate(183 176) skewY(25) scale(.3 1)"/>
        <use href={"#" + prefix + "sprig"} transform="translate(387 176) skewY(-25) scale(.3 1)"/>
      </g>
      <ellipse cx="285" cy="78" rx="116" ry="27" fill="#6198a8"/>
      <ellipse cx="285" cy="78" rx="111" ry="23" fill={"url(#" + prefix + "rim)"} stroke="#f7d6a2" strokeWidth="3"/>
      <path d="M183 79C201 106 362 105 387 80C380 61 209 51 183 79Z" fill="#14394d" opacity=".35"/>
    </svg>
  );
}

const icons = {
  hidden: "M3 3l18 18M9 5.6Q16 3 22 12a20 20 0 0 1-3.1 3.8M6 7a18 18 0 0 0-4 5q6 10 15 6M9.4 10a3.3 3.3 0 0 0 4.6 4.6",
  check: "M3 12l6 6L21 6",
  inspect: "M11 21H5V3h10l4 4v3M14 3v5h5M8 8h2M8 12h3m8 7 3 3M20 16.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0",
};

function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg className={styles.icon} aria-hidden="true" viewBox="0 0 24 24">
      <path d={icons[name]} />
    </svg>
  );
}

export default function Vendor({ lang, run }: DashboardProps) {
  const text = copy[lang];
  const [open, setOpen] = useState(true);
  const trigger = useRecordTrigger(open);
  const [stage, setStage] = useState<Stage>("loading");
  const [reload, setReload] = useState(0);
  const readCommand = useRef(run);
  const generation = useRef(0);
  const sending = useRef(false);
  const review = useRef<HTMLButtonElement>(null);
  const question = useRef<HTMLHeadingElement>(null);
  const outcome = useRef<HTMLHeadingElement>(null);
  const restoreFocus = useRef(false);

  // The shell can replace its callback on a locale change during a pending write.
  useEffect(() => { readCommand.current = run; }, [run]);

  useEffect(() => {
    const current = ++generation.current;
    sending.current = false;
    async function read() {
      try {
        const result = await readCommand.current({ action: "vendor.catalog.read", id: "p1" });
        if (current !== generation.current) return;
        if (!result || result.id !== "p1" || result.slug !== "cup" || typeof result.published !== "boolean") {
          setStage("unavailable");
          return;
        }
        setStage(result.published ? "published" : "draft");
      } catch {
        if (current === generation.current) setStage("failed");
      }
    }
    queueMicrotask(() => {
      if (current === generation.current) void read();
    });
    return () => { generation.current++; };
  }, [reload]);

  useEffect(() => {
    if (stage === "review") question.current?.focus();
    if (!restoreFocus.current || stage === "loading" || stage === "publishing") return;
    restoreFocus.current = false;
    if (stage === "draft") review.current?.focus();
    else outcome.current?.focus();
  }, [stage]);

  function reopen() {
    setStage("loading");
    setOpen(true);
    setReload(value => value + 1);
  }

  function close() {
    // Invalidate both an unfinished read and a publish whose outcome is not yet known.
    generation.current++;
    restoreFocus.current = false;
    if (stage === "review") setStage("draft");
    if (stage === "loading") setStage("unavailable");
    if (stage === "publishing") setStage("uncertain");
    setOpen(false);
  }

  function cancel() {
    if (stage !== "review") return;
    restoreFocus.current = true;
    setStage("draft");
  }

  async function publish() {
    if (stage !== "review" || sending.current) return;
    sending.current = true;
    const current = generation.current;
    restoreFocus.current = true;
    setStage("publishing");
    try {
      const result = await run({ action: "vendor.catalog.publish", id: "p1" });
      if (current !== generation.current) return;
      if (result === null) setStage("denied");
      else if (result.id === "p1" && result.published === true) setStage("published");
      else setStage("uncertain");
    } catch {
      if (current === generation.current) setStage("uncertain");
    }
  }

  const published = stage === "published";
  const pending = stage === "publishing";
  const confirming = stage === "review" || pending;
  const hasProduct = stage === "draft" || confirming || published;

  // The validated p1/cup fixture has display-only sample facts. These stay out of the public catalog.
  const status = published ? text.published : pending ? text.publishing : text.draft;
  const columns = [text.product, text.price, text.stock, text.status, text.panel, text.details];

  return (
    <>
      <div className={styles.catalog}>
        <h1 id="vendor-products">{text.products}</h1>
        {hasProduct ? (
          <section className={styles.list} aria-labelledby="vendor-list">
            <div className={styles.heading}>
              <h2 id="vendor-list">{published ? text.publishedList : pending ? text.products : text.drafts}</h2>
              <span className={styles.count}>{lang === "ar" ? "١" : "1"}</span>
              <small>{text.sample}</small>
            </div>
            <table aria-labelledby="vendor-list">
              <thead><tr>{columns.map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
              <tbody>
                <tr>
                  <td>
                    <div className={styles.item}>
                      <Mug thumbnail />
                      <div><strong>{text.name}</strong><small><bdi dir="ltr">cup</bdi></small></div>
                    </div>
                  </td>
                  <td data-label={text.price}>{text.amount}</td>
                  <td data-label={text.stock}>{text.units}</td>
                  <td data-label={text.status}><span className={styles.tag}>{status}</span></td>
                  <td data-label={text.panel}>{published ? text.checking : pending ? text.publishing : text.hidden}</td>
                  <td>
                      <button ref={trigger} type="button" className={styles.primary} data-testid="open-record"
                      aria-haspopup="dialog" disabled={pending} onClick={reopen}>{text.open}</button>
                  </td>
                </tr>
              </tbody>
            </table>
          </section>
        ) : !open && (
          <div className={styles.notice}>
            <p>{text[stage]}</p>
            <button ref={trigger} type="button" className={styles.primary} data-testid="open-record"
              aria-haspopup="dialog" onClick={reopen}>{text.refresh}</button>
          </div>
        )}
      </div>
      {open && (
        <Drawer lang={lang} onClose={close} title={text.title} onEscape={confirming ? cancel : undefined}>
          {stage === "loading" ? (
            <p className={styles.notice} role="status">{text.loading}</p>
          ) : !hasProduct ? (
            <section className={styles.notice}>
              <div role="alert"><h2 tabIndex={-1} ref={outcome}>{text[stage]}</h2></div>
              {(stage === "uncertain" || stage === "denied") && <p>{text.recovery}</p>}
              <button type="button" className={styles.primary} onClick={() => {
                restoreFocus.current = true;
                reopen();
              }}>{text.refresh}</button>
            </section>
          ) : (
            <article className={styles.detail} aria-labelledby="vendor-name">
              <div className={styles.intro}>
                <div><h2 id="vendor-name">{text.name}</h2><small>{text.store}</small></div>
                <span className={styles.tag}>{status}</span>
              </div>
              <figure><Mug /></figure>
              <section className={styles.section}>
                <h3>{text.information} <small>{text.sample}</small></h3>
                <dl className={styles.facts}>
                  <div><dt>{text.price}</dt><dd>{text.amount}</dd></div>
                  <div><dt>{text.stock}</dt><dd>{text.units}</dd></div>
                  <div><dt>{text.capacity}</dt><dd>{text.volume}</dd></div>
                  <div><dt>{text.address}</dt><dd><bdi dir="ltr">cup</bdi></dd></div>
                </dl>
              </section>
              <section className={styles.visibility}>
                <h3>{text.panel}</h3>
                <div aria-live="polite">
                  <h4 className={styles.verdict} tabIndex={-1} ref={outcome}>
                    <Icon name={published ? "check" : pending ? "inspect" : "hidden"} />
                    {published ? text.published : pending ? text.publishing : text.hidden}
                  </h4>
                  {!pending && <p>{published ? text.publicHint : text.explanation}</p>}
                </div>
              </section>
              <div className={styles.actions}>
                {published ? (
                  <a className={styles.primary} href="/search?q=cup">{text.search}</a>
                ) : confirming ? (
                  <section className={styles.confirmation}>
                    <h3 ref={question} tabIndex={-1} aria-describedby="vendor-consequence">{text.question}</h3>
                    <p id="vendor-consequence">{text.consequence}</p>
                    <button type="button" className={styles.primary} onClick={publish} disabled={pending}>
                      {pending ? text.publishing : text.confirm}
                    </button>
                    {!pending && <button type="button" className={styles.cancel} onClick={cancel}>{text.cancel}</button>}
                  </section>
                ) : (
                  <button type="button" className={styles.primary} ref={review} onClick={() => setStage("review")}>
                    <Icon name="inspect" />{text.review}
                  </button>
                )}
              </div>
            </article>
          )}
        </Drawer>
      )}
    </>
  );
}
