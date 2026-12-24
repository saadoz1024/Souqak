"use client";
import { useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { price } from "../../lib/price";
import { say, waited } from "../../lib/staff-applications";
import { decideListing, mostRefusal, nameIn, nextListings, otherName, staffPlaces, switchListingCheck, troubleText, type Listing, type ListingPage, type Trouble } from "../../lib/staff-pages";
import { categoryName } from "../../lib/vendor-products";
import { changed } from "./question";
import { When } from "./staff-applications";
import css from "./staff-applications.module.css";
import { Facts, Nothing, Problem, ReasonField, Said, Switch, useWork, Window, type Fact } from "./staff-parts";
import own from "./staff-parts.module.css";

const here = staffPlaces.listings.href;

export function ListingsUnseen({ lang }: { lang: Locale }) {
  const t = say(lang);
  return <section className={css.list}><Nothing icon="person" title={t("لا يمكنك رؤية المنتجات المنتظرة", "You cannot see the waiting products")}
    text={t("لديك صلاحية تشغيل المراجعة وإيقافها فقط. رؤية القائمة وحالة المراجعة تحتاج صلاحية مراجعة المنتجات.", "You may only turn the check on and off. Seeing the list and whether the check is on needs the right to check products.")} /></section>;
}

/** The switch, and what waits for approval. */
export function Listings({ lang, first, more: moreAtFirst, account, maySwitch, now }: {
  lang: Locale; first: ListingPage; more: boolean; account: string; maySwitch: boolean; now: string;
}) {
  const t = say(lang), work = useWork(), { isOn } = first;
  const [added, setAdded] = useState<Listing[]>([]), [more, setMore] = useState(moreAtFirst);
  const [loading, setLoading] = useState(false), [trouble, setTrouble] = useState<Trouble | null>(null);
  const [opened, setOpened] = useState<Listing | null>(null), [asking, setAsking] = useState(false);
  /** What was typed for a product stays while its window is closed. */
  const [draft, setDraft] = useState({ id: "", words: "" });
  /** Decided here, with the version that was decided. A product that is sent again has a newer one. */
  const [gone, setGone] = useState<string[]>([]);
  const running = useRef(false), rows = useRef<HTMLUListElement>(null);
  const known = new Set(first.products.map(({ id }) => id));
  const products = [...first.products, ...added.filter(({ id }) => !known.has(id))].filter(({ id, revision }) => !gone.includes(id + " " + revision));

  async function showNext() {
    if (running.current) return;
    running.current = true;
    setLoading(true);
    setTrouble(null);
    const count = products.length, next = await nextListings(account, [...first.products, ...added].at(-1)!);
    running.current = false;
    setLoading(false);
    if (!next.ok) return setTrouble(next.trouble);
    setAdded(before => [...before, ...next.value.products]);
    setMore(next.value.more);
    // The button may be gone. The keyboard goes on at the first new row.
    requestAnimationFrame(() => rows.current?.querySelectorAll<HTMLElement>("button")[count]?.focus());
  }

  const names = { product: t("المنتج", "Product"), category: t("الفئة", "Category"), sent: t("تاريخ الإرسال", "Sent"), price: t("السعر", "Price") };
  return (
    <>
      <Said work={work} />
      <section className={css.card + " " + own.gapAbove} aria-label={t("المراجعة قبل النشر", "Check before publishing")}>
        <div className={own.pair}>
          <div><b>{t("المراجعة قبل النشر", "Check before publishing")}</b><p className={own.help} id="check-state">{isOn ? t("مفعّلة: ينتظر كل منتج موافقة الفريق قبل أن يراه المتسوقون.", "On: each product waits for the team's approval before shoppers see it.")
            : t("متوقفة: تُنشر المنتجات فورًا دون موافقة.", "Off: products are published at once, without approval.")}{!maySwitch && " " + t("تغييرها يحتاج صلاحية أخرى.", "Changing this needs another right.")}</p></div>
          {maySwitch && <Switch on={isOn} label={t("المراجعة قبل النشر", "Check before publishing")} describedBy="check-state" disabled={work.blocked} change={() => setAsking(true)} />}
        </div>
        <Problem lang={lang} work={work} at="switch" here={here} />
      </section>

      <section className={css.list} aria-label={t("منتجات بانتظار الموافقة", "Products waiting for approval")}>
        {!products.length ? <Nothing title={t("لا توجد منتجات بانتظار الموافقة", "No product is waiting for approval")}
          text={isOn ? t("عندما يرسل متجر منتجًا للنشر يظهر هنا.", "When a store sends a product to be published, it appears here.") : t("المراجعة متوقفة، فلا ينتظر أي منتج جديد.", "The check is off, so no new product waits.")} /> : (
          <div className={css.rows} data-waiting>
            <div className={css.row + " " + css.names} aria-hidden="true"><span>{names.product}</span><span>{names.category}</span><span>{names.sent}</span><span>{names.price}</span><span>{t("الإجراء", "Action")}</span></div>
            <ul ref={rows}>
              {products.map(product => (
                <li className={css.row} key={product.id}>
                  <span className={css.store}><span className={own.names}><bdi>{nameIn(product, lang)}</bdi><bdi className={own.sub}>{product.storeId}</bdi></span></span>
                  <span><small>{names.category}</small>{categoryName(product.category, lang)}</span>
                  <span><small>{names.sent}</small><When at={product.sentAt} lang={lang} /><span className={own.sub}>{waited(product.sentAt, now, lang)}</span></span>
                  <span><small>{names.price}</small>{product.priceMinor === null ? t("بلا سعر", "No price") : <bdi>{price(product.priceMinor)}</bdi>}</span>
                  <span className={css.act}><button type="button" className={css.open} aria-disabled={work.blocked || undefined} aria-label={t("مراجعة: ", "Review: ") + nameIn(product, lang)}
                    onClick={() => { if (!work.blocked) { work.forget(); setOpened(product); if (draft.id !== product.id) setDraft({ id: product.id, words: "" }); } }}>{t("مراجعة", "Review")}</button></span>
                </li>
              ))}
            </ul>
            {(more || trouble) && <div className={css.more}>
              <p role={trouble ? "alert" : "status"}>{trouble ? troubleText(trouble, lang) : t("توجد منتجات أحدث لم تظهر بعد.", "There are newer products that are not shown yet.")}</p>
              <button type="button" className={css.second} aria-disabled={loading || undefined} onClick={showNext}>{loading ? t("جارٍ التحميل…", "Loading…") : t("عرض التالي", "Show the next ones")}</button>
            </div>}
          </div>
        )}
      </section>

      {asking && <Window lang={lang} closed={() => setAsking(false)} title={isOn ? t("إيقاف المراجعة قبل النشر؟", "Turn the check off?") : t("تشغيل المراجعة قبل النشر؟", "Turn the check on?")}
        text={isOn ? t("تُنشر المنتجات الجديدة فورًا. ما ينتظر الآن لا يُنشر وحده، بل ينشره متجره.", "New products are published at once. What waits now is not published by itself: its store can publish it.")
          : t("ينتظر كل منتج جديد موافقة الفريق قبل نشره. ما نُشر من قبل يبقى منشورًا.", "Each new product waits for the team's approval. What is published already stays published.")}>
        {close => <>
          <button type="button" className={css.main} onClick={() => { close(); void work.work("switch", () => switchListingCheck(account, !isOn), saved => saved.isOn ? t("المراجعة مفعّلة الآن.", "The check is on now.") : t("المراجعة متوقفة الآن.", "The check is off now.")); }}>{isOn ? t("نعم، أوقفها", "Yes, turn it off") : t("نعم، شغّلها", "Yes, turn it on")}</button>
          <button type="button" data-safe className={css.second + " " + css.quiet} onClick={close}>{t("رجوع", "Back")}</button>
        </>}
      </Window>}
      {opened && <ListingWindow key={opened.id} lang={lang} product={opened} account={account} work={work} words={draft.words} type={words => setDraft({ id: opened.id, words })}
        closed={() => setOpened(null)} decided={() => setGone(before => [...before, opened.id + " " + opened.revision])} />}
    </>
  );
}

/** Everything the vendor wrote, and the decision. */
function ListingWindow({ lang, product, account, work, words, type, closed, decided }: {
  lang: Locale; product: Listing; account: string; work: ReturnType<typeof useWork>; words: string; type: (words: string) => void; closed: () => void; decided: () => void;
}) {
  const t = say(lang), [refusing, setRefusing] = useState(false), [empty, setEmpty] = useState(false);
  const shown = nameIn(product, lang), other = otherName(product, lang), none = t("لم يُكتب", "Not written");
  const facts: Fact[] = [
    [t("الاسم بالعربية", "Name in Arabic"), <bdi key="v">{product.nameAr || none}</bdi>], [t("الاسم بالإنجليزية", "Name in English"), <bdi key="v">{product.nameEn || none}</bdi>],
    [t("الفئة", "Category"), categoryName(product.category, lang)],
    [t("السعر", "Price"), product.priceMinor === null ? t("بلا سعر", "No price") : <bdi key="v">{price(product.priceMinor)}</bdi>],
    ...(product.originalPriceMinor === null ? [] : [[t("السعر قبل الخصم", "Price before the discount"), <bdi key="v">{price(product.originalPriceMinor)}</bdi>] as Fact]),
    [t("رمز المتجر", "Store code"), <bdi key="v" dir="ltr">{product.storeId}</bdi>],
    [t("الوصف بالعربية", "Description in Arabic"), <bdi key="v">{product.descriptionAr || none}</bdi>, true], [t("الوصف بالإنجليزية", "Description in English"), <bdi key="v">{product.descriptionEn || none}</bdi>, true],
  ];
  function step(to: boolean) {
    // The buttons mean something else now.
    changed();
    setRefusing(to);
    setEmpty(false);
    work.forget();
  }
  async function decide(action: "approve" | "refuse", close: () => void) {
    const reason = words.trim();
    if (action === "refuse" && !reason) return setEmpty(true);
    const saved = await work.work("listing", () => decideListing(account, product, action, reason),
      () => action === "approve" ? t(`نُشر «${shown}»، ويراه المتسوقون الآن.`, `“${shown}” is published, and shoppers can see it now.`) : t(`رُفض «${shown}»، ويقرأ المتجر السبب.`, `“${shown}” was refused. Its store can read the reason.`));
    if (!saved) return;
    decided();
    type("");
    close();
  }
  const wrong = work.refused?.at === "listing" && !!work.refused.answer.fields.reason;
  return (
    <Window lang={lang} form closed={closed} title={<><bdi>{shown}</bdi>{other && <bdi className={own.sub}>{other}</bdi>}</>}>
      {close => <>
        <Facts list={facts} />
        <p className={own.help}>{t("لا تصل صور المنتج إلى هذه الصفحة بعد، فلا تظهر هنا.", "The product's pictures do not reach this page yet, so they are not shown here.")}</p>
        {product.own ? <p className={css.error}>{t("هذا منتج متجر تعمل فيه. يقرّر فيه عضو آخر من الفريق.", "This product belongs to a store you work for. Another member of the team has to decide.")}</p> : <>
          {refusing && <ReasonField lang={lang} label={t("سبب الرفض", "Reason for the refusal")} most={mostRefusal} value={words} change={value => { type(value); setEmpty(false); }} empty={empty} wrong={wrong} busy={!!work.busy}
            help={t(`يقرأ المتجر هذا النص كما هو. حتى ${mostRefusal} حرف.`, `The store reads exactly this text. Up to ${mostRefusal} characters.`)} />}
          {!wrong && <Problem lang={lang} work={work} at="listing" here={here} />}
          <div className={own.buttons}>
            {refusing ? <>
              <button type="button" className={css.main + " " + css.delete} aria-disabled={work.blocked || undefined} onClick={() => decide("refuse", close)}>{work.busy ? t("جارٍ الإرسال…", "Sending…") : t("رفض المنتج", "Refuse the product")}</button>
              <button type="button" className={css.second + " " + css.quiet} disabled={!!work.busy} onClick={() => step(false)}>{t("رجوع", "Back")}</button>
            </> : <>
              <button type="button" className={css.main} aria-disabled={work.blocked || undefined} onClick={() => decide("approve", close)}>{work.busy ? t("جارٍ النشر…", "Publishing…") : t("قبول ونشر", "Approve and publish")}</button>
              <button type="button" className={css.second + " " + css.bad} disabled={!!work.busy} onClick={() => step(true)}>{t("رفض", "Refuse")}</button>
            </>}
          </div>
        </>}
      </>}
    </Window>
  );
}
