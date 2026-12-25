"use client";
import { ImageOff } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { keepChoice } from "../../lib/checkout";
import type { Picked } from "../../lib/option-choice";
import { price } from "../../lib/price";
import {
  basketWords, choiceWords, firstPick, heartWords, inWords, most, named, offerOf, openValues, percentOff, pick, productAddress, setHeart, specificationGroups, starFills,
  storeOf, textBlocks, valuePrices, whyNot, type Details, type HeartProblem,
} from "../../lib/product-page";
import type { Basket } from "../../lib/server/shopper-basket";
import { lineKey, type ShopProduct } from "../../lib/shop-basket";
import type { Visitor } from "../../lib/visitor";
import { StoreHeader } from "./header";
import { ProductCompare } from "./product-compare";
import { ProductShare } from "./product-share";
import { openQuestion } from "./question";
import { useShopBasket } from "./shop-basket";
import { ProductGallery } from "./product-gallery";
import { ProductReviews } from "./product-reviews";
import css from "./product-page.module.css";

type Words = (ar: string, en: string) => string;
const tabs = ["about", "specifications", "warnings", "reviews", "compare"] as const;
type Tab = typeof tabs[number];
type Added = { choice: string; amount: number; total: number; priceMinor: number };

/** The product (W022) with its tabs (W023, W025, W026), the saved message (W029), the link to share (W030) and what comes after adding (W028). */
export function ProductPage({ lang, product, details, wanted, products, gallery, pictures, categories, visitor, owner, first }: {
  lang: Locale;
  product: ShopProduct;
  details: Details;
  /** The combination that the address names, such as after signing in. */
  wanted: string | null;
  /** The whole public list: the basket on this device forgets a product that is not in it. */
  products: ShopProduct[];
  /** All pictures of this product, the main one first. Empty: the one of the list is shown. */
  gallery: string[];
  /** The picture of each product, by slug. Null where there is no file. */
  pictures: Record<string, string | null>;
  categories: { slug: string; ar: string; en: string }[];
  visitor: Visitor;
  /** The account this page was drawn for, null for a guest. */
  owner: string | null;
  /** The basket of the account, null for a guest. */
  first: Basket | null;
}) {
  const t: Words = (ar, en) => lang === "ar" ? ar : en;
  const { slug } = product, id = useId();
  const title = inWords(product.name, lang);
  const basket = useShopBasket({ lang, products, pictures, visitor, owner, first });
  const [picked, choose] = useState<Picked>(() => firstPick(details, wanted));
  const [asked, ask] = useState(1);
  const [busy, setBusy] = useState<"add" | "buy" | null>(null);
  const [added, setAdded] = useState<Added | null>(null);
  const working = useRef(false);

  const offer = offerOf(product, details, picked);
  const inBasket = basket.items[lineKey(slug, offer.optionId)] ?? 0;
  const amount = Math.min(asked, Math.max(1, most - inBasket));
  const reason = whyNot({ offer, details, visitor, inBasket }, lang);
  // The choice comes back with the person.
  const here = productAddress(slug) + (offer.optionId ? "?option=" + encodeURIComponent(offer.optionId) : "");
  const signIn = "/sign-in?next=" + encodeURIComponent(here);
  // The only thing left to do is to sign in, so that is the main button.
  const mustSignIn = visitor === "out" && details.options.length > 0 && offer.state === "ready";
  const off = percentOff(offer.priceMinor, offer.originalMinor);
  const store = storeOf(product, lang);

  /** "Buy now" orders the number on this page and nothing else of the basket. */
  async function put(buy: boolean) {
    if (working.current || reason) return;
    if (buy && visitor !== "in") return location.assign(signIn);
    working.current = true;
    setBusy(buy ? "buy" : "add");
    try {
      // Without knowing what lies in the basket, a number sent now could replace more than it adds.
      if (basket.account && !basket.loaded) return void await basket.retry();
      const place = { slug, optionId: offer.optionId };
      const saved = !buy && amount === 1 && !offer.optionId ? await basket.add(slug) : await basket.set(place, buy ? amount : inBasket + amount);
      if (!saved) return;
      if (buy) {
        if (owner !== null) keepChoice(owner, { lines: [place] });
        return location.assign("/checkout");
      }
      setAdded({ choice: choiceWords(details, picked, lang), amount, total: inBasket + amount, priceMinor: offer.priceMinor });
      ask(1);
    } finally {
      working.current = false;
      setBusy(null);
    }
  }

  const again = <button type="button" onClick={() => location.reload()}>{t("حمّل الصفحة من جديد", "Load the page again")}</button>;
  const way = !basket.refused ? null
    : basket.refused === "signed_out" ? <a href={signIn + "&ended=1"}>{t("تسجيل الدخول", "Sign in")}</a>
    : ["other_account", "choose_option", "not_for_sale"].includes(basket.refused) ? again
    : ["unavailable", "device_unread"].includes(basket.refused) ? <button type="button" disabled={basket.busy} onClick={() => void basket.retry()}>{t("حاول مرة أخرى", "Try again")}</button> : null;

  return (
    <>
      <StoreHeader lang={lang} categories={categories} basket={basket.loaded ? basket.count : null} visitor={visitor} here={here} />
      <main className={css.product}>
        <div className={css.media}>
          <ProductGallery lang={lang} name={title} pictures={gallery.length ? gallery : pictures[slug] ? [pictures[slug]!] : []}>
            {off > 0 && <p className={css.discount}>{t(`خصم ${off}%`, `${off}% off`)}</p>}
            <div className={css.tools}>
              <Heart {...{ t, lang, slug, owner, signIn }} name={title} visitor={visitor} known={visitor === "in" && basket.saved.includes(slug)} />
              <ProductShare lang={lang} slug={slug} name={title} className={css.round!} />
            </div>
          </ProductGallery>
        </div>

        <section className={css.info} aria-labelledby={id + "name"}>
          <h1 className={css.title} id={id + "name"}>{title}</h1>
          <p className={css.price}>
            {offer.from && <span>{t("من", "From")}</span>}
            <strong><bdi dir="ltr">{price(offer.priceMinor)}</bdi></strong>
            {off > 0 && <s><span className="spoken">{t("السعر السابق", "Previous price")} </span><bdi dir="ltr">{price(offer.originalMinor)}</bdi></s>}
          </p>
          {(product.rating > 0 || store) && (
            <div className={css.about}>
              {product.rating > 0 && <p className={css.rating}><Stars rating={product.rating} /><span className="spoken">{t("التقييم", "Rating")} </span><bdi>{product.rating.toFixed(1)}</bdi></p>}
              {store && <p>{t("يبيعه", "Sold by")} <bdi>{store}</bdi></p>}
            </div>
          )}

          {details.options.map(option => {
            const open = openValues(details, picked, option.slug), prices = valuePrices(details, picked, option.slug);
            return (
              <fieldset className={css.options} key={option.slug}>
                <legend>{named(option, lang)}</legend>
                <div className={css.choices}>
                  {option.values.map(value => (
                    <label className={css.choice} key={value.id}>
                      <input type="radio" name={id + option.slug} value={value.id} checked={picked[option.slug] === value.id} disabled={!open.has(value.id)}
                        onChange={() => choose(pick(details, picked, option.slug, value.id))} />
                      {value.colour && <span className={css.dot} style={{ background: value.colour }} aria-hidden="true" />}
                      <span>{named(value, lang)}</span>
                      {prices.has(value.id) && <bdi dir="ltr">({price(prices.get(value.id)!)})</bdi>}
                      {!open.has(value.id) && <small>{t("نفد", "Sold out")}</small>}
                    </label>
                  ))}
                </div>
              </fieldset>
            );
          })}

          {offer.state !== "sold_out" && !mustSignIn && (
            <div className={css.amount}>
              <p id={id + "amount"}>{t("الكمية", "Quantity")}</p>
              <div className={css.stepper} role="group" aria-labelledby={id + "amount"} dir="ltr">
                <button type="button" aria-label={t("إنقاص الكمية", "Decrease quantity")} aria-disabled={amount <= 1 || undefined} onClick={() => ask(Math.max(1, amount - 1))}><Icon d="M5 12h14" width={2.25} /></button>
                <output aria-live="polite">{amount}</output>
                <button type="button" aria-label={t("زيادة الكمية", "Increase quantity")} aria-disabled={amount + inBasket >= most || undefined} onClick={() => ask(Math.min(Math.max(1, most - inBasket), amount + 1))}><Icon d="M5 12h14M12 5v14" width={2.25} /></button>
              </div>
            </div>
          )}

          <div className={css.buy}>
            {reason && <p className={css.reason} id={id + "reason"}>{reason}</p>}
            {!reason && inBasket > 0 && <p className={css.reason}>{t("في سلتك الآن من هذا الاختيار: ", "In your basket of this choice: ")}<bdi>{inBasket}</bdi></p>}
            {mustSignIn ? <a className={css.main} href={signIn}>{t("تسجيل الدخول", "Sign in")}</a> : (
              <>
                {/* Without accounts nobody can order. */}
                {visitor !== "closed" && (
                  <button type="button" className={css.main} aria-disabled={!!reason || !!busy || undefined} aria-describedby={reason ? id + "reason" : undefined} onClick={() => void put(true)}>
                    <Icon d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h11M15 13.5h5" />{busy === "buy" ? t("لحظة من فضلك", "One moment") : t("اشترِ الآن", "Buy now")}
                  </button>
                )}
                <button type="button" className={visitor === "closed" ? css.main : css.second} aria-disabled={!!reason || !!busy || undefined} aria-describedby={reason ? id + "reason" : undefined} onClick={() => void put(false)}>
                  <Icon d="M3 4h2l2.5 11h10l2.5-8H6M9 20h.01M17 20h.01" />{busy === "add" ? t("تجري الإضافة", "Adding") : t("أضف إلى السلة", "Add to basket")}
                </button>
              </>
            )}
            <div role="alert">{basket.refused && <p className={css.problem}>{basketWords(basket.refused, lang)} {way}</p>}</div>
          </div>
        </section>

        <Panel lang={lang} t={t} product={product} details={details} products={products} pictures={pictures} owner={owner} signIn={signIn} />
      </main>
      {added && <InBasket t={t} added={added} name={title} picture={pictures[slug] ?? null} close={() => setAdded(null)} />}
    </>
  );
}

/** Signed in only: a guest signs in and comes back to this page. */
function Heart({ t, lang, slug, name, owner, visitor, known, signIn }: {
  t: Words; lang: Locale; slug: string; name: string; owner: string | null; visitor: Visitor; known: boolean; signIn: string;
}) {
  // What the server answered to this page counts more than the basket that was read before.
  const [answered, setAnswered] = useState<{ owner: string; saved: boolean } | null>(null);
  const [told, tell] = useState<"saved" | HeartProblem | null>(null);
  const [waiting, wait] = useState(false);
  const saved = answered && answered.owner === owner ? answered.saved : known;
  useEffect(() => {
    if (told !== "saved") return;
    const timer = setTimeout(() => tell(null), 6000);
    return () => clearTimeout(timer);
  }, [told]);
  if (visitor === "closed") return null;

  async function press() {
    if (visitor !== "in") return location.assign(signIn);
    if (waiting) return;
    tell(null);
    // Nobody could check who is signed in, so there is no account to save it for.
    if (owner === null) return tell("failed");
    wait(true);
    const answer = await setHeart(owner, slug, !saved);
    wait(false);
    if ("problem" in answer) return tell(answer.problem);
    setAnswered({ owner, saved: answer.saved });
    if (answer.saved) tell("saved");
  }
  return (
    <>
      <button type="button" className={css.round} aria-pressed={visitor === "in" ? saved : undefined} aria-busy={waiting || undefined} aria-label={t("أضف إلى المفضلة", "Add to favourites")} onClick={() => void press()}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill={saved ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20C6 16 3 12.5 3 9a4.5 4.5 0 0 1 9-1 4.5 4.5 0 0 1 9 1c0 3.5-3 7-9 11z" /></svg>
      </button>
      <div className={css.toast} role="status">
        {told && (
          <div>
            {told === "saved" && <span className={css.mark} aria-hidden="true"><Icon d="m5 12.5 4.5 4.5L19 7.5" /></span>}
            <div className={css.told}>
              {told === "saved" ? <><p>{t("أضيف إلى المفضلة", "Added to favourites")}</p><p className={css.what}>{name}</p></> : <p>{heartWords(told, lang)}</p>}
              {told === "signed_out" && <a href={signIn + "&ended=1"}>{t("تسجيل الدخول", "Sign in")}</a>}
              {(told === "other_account" || told === "missing") && <button type="button" onClick={() => location.reload()}>{t("حمّل الصفحة من جديد", "Load the page again")}</button>}
            </div>
            <button type="button" className={css.dismiss} aria-label={t("إغلاق الرسالة", "Close the message")} onClick={() => tell(null)}><Icon d="m6 6 12 12M18 6 6 18" /></button>
          </div>
        )}
      </div>
    </>
  );
}

function Panel({ lang, t, product, details, products, pictures, owner, signIn }: {
  owner: string | null; signIn: string;
  lang: Locale; t: Words; product: ShopProduct; details: Details; products: ShopProduct[]; pictures: Record<string, string | null>;
}) {
  const id = useId();
  const [open, setOpen] = useState<Tab>("about");
  // A link can name its tab, such as #warnings.
  useEffect(() => {
    const look = () => setOpen(tabs.find(tab => "#" + tab === location.hash) ?? "about");
    look();
    addEventListener("hashchange", look);
    return () => removeEventListener("hashchange", look);
  }, []);
  function show(tab: Tab) {
    setOpen(tab);
    history.replaceState(null, "", tab === "about" ? location.pathname + location.search : "#" + tab);
  }
  function step(event: React.KeyboardEvent<HTMLElement>) {
    const at = tabs.indexOf(open), ahead = lang === "ar" ? "ArrowLeft" : "ArrowRight", back = lang === "ar" ? "ArrowRight" : "ArrowLeft";
    const to = { [ahead]: at + 1, [back]: at - 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length]!;
    show(next);
    document.getElementById(id + next)?.focus();
  }
  const names: Record<Tab, string> = { about: t("حول", "About"), specifications: t("المواصفات", "Specifications"), warnings: t("تحذيرات", "Warnings"), reviews: t("المراجعات", "Reviews"), compare: t("قارن", "Compare") };
  const panel = (tab: Tab, children: React.ReactNode) =>
    <div className={css.view} role="tabpanel" id={id + tab + "-view"} aria-labelledby={id + tab} hidden={open !== tab} tabIndex={0}>{children}</div>;
  const groups = specificationGroups(details.specifications, lang), about = textBlocks(inWords(product.description, lang));
  return (
    <section className={css.panel} aria-label={t("معلومات المنتج", "Product information")}>
      <div className={css.tabs} role="tablist" aria-label={t("معلومات المنتج", "Product information")} onKeyDown={step}>
        {tabs.map(tab => (
          <button type="button" role="tab" key={tab} id={id + tab} aria-controls={id + tab + "-view"} aria-selected={open === tab} tabIndex={open === tab ? 0 : -1} onClick={() => show(tab)}>{names[tab]}</button>
        ))}
      </div>
      {panel("about", (
        <div className={css.prose}>
          <h2>{t("حول هذا المنتج", "About this product")}</h2>
          {about.length ? <Text blocks={about} /> : <p>{t("لم يضف المتجر وصفًا لهذا المنتج بعد.", "The store has not described this product yet.")}</p>}
        </div>
      ))}
      {panel("specifications", groups.length ? groups.map(({ name, lines }) => (
        <section className={css.group} key={name ?? ""}>
          {name && <h2>{name}</h2>}
          <table aria-label={name ?? names.specifications}>
            <tbody>
              {lines.map(({ label, text, yes }, at) => (
                <tr key={at}><th scope="row">{label}</th><td>{yes === null ? <bdi>{text}</bdi> : <Answer yes={yes} text={text} />}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )) : <p className={css.empty}>{t("لم يضف المتجر مواصفات لهذا المنتج بعد.", "The store has not added specifications for this product yet.")}</p>)}
      {/* Silence is not the same as "none". */}
      {panel("warnings", !details.warnings ? <p className={css.empty}>{t("لم يذكر المتجر شيئًا عن تحذيرات هذا المنتج. هذا لا يعني أنه بلا تحذيرات.", "The store has said nothing about warnings for this product. That does not mean that there are none.")}</p>
        : !details.warnings.length ? <p className={css.empty}>{t("أكّد المتجر أن هذا المنتج بلا تحذيرات.", "The store has confirmed that this product has no warnings.")}</p>
        : (
          <div className={css.folds}>
            {details.warnings.map((warning, at) => (
              <details key={at} open={at < 2}>
                <summary><h2>{inWords({ ar: warning.titleAr, en: warning.titleEn }, lang)}</h2><Icon d="m6.5 9.5 5.5 5.5 5.5-5.5" /></summary>
                <div className={css.fold}><Text blocks={textBlocks(inWords({ ar: warning.textAr, en: warning.textEn }, lang))} /></div>
              </details>
            ))}
          </div>
        ))}
      {panel("reviews", open === "reviews" && <ProductReviews lang={lang} slug={product.slug} owner={owner} signIn={signIn} />)}
      {panel("compare", <ProductCompare lang={lang} here={{ product, details }} products={products} pictures={pictures} />)}
    </section>
  );
}

const Text = ({ blocks }: { blocks: ReturnType<typeof textBlocks> }) => blocks.map((block, at) =>
  "text" in block ? <p key={at}>{block.text}</p> : <ul key={at}>{block.list.map((entry, n) => <li key={n}>{entry}</li>)}</ul>);

function Answer({ yes, text }: { yes: boolean; text: string }) {
  return <span className={yes ? css.yes : css.no}><Icon d={yes ? "m6 12.5 4 4 8-9" : "m7 7 10 10M17 7 7 17"} width={2} />{text}</span>;
}

/** W028. The server says nothing about running low, so neither does the page. */
function InBasket({ t, added, name, picture, close }: { t: Words; added: Added; name: string; picture: string | null; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => openQuestion(box.current!), []);
  return (
    <dialog className={css.added} ref={box} aria-labelledby={id} aria-describedby={id + "how"} onClose={close}>
      <button type="button" className={css.close} aria-label={t("إغلاق", "Close")} onClick={() => box.current!.close()}><Icon d="m6 6 12 12M18 6 6 18" /></button>
      <span className={css.done} aria-hidden="true"><Icon d="m5 12.5 4.5 4.5L19 7.5" /></span>
      <h2 id={id}>{t("تمت الإضافة إلى السلة بنجاح", "Added to your basket")}</h2>
      <p id={id + "how"}>{t("في سلتك الآن من هذا الاختيار: ", "In your basket of this choice: ")}<bdi>{added.total}</bdi></p>
      <div className={css.item}>
        <span className={css.shot} aria-hidden="true">{picture ? <img src={picture} alt="" /> : <ImageOff size={28} strokeWidth={1.2} />}</span>
        <div>
          <p className={css.itemName}>{name}</p>
          {added.choice && <p className={css.itemChoice}>{added.choice}</p>}
          <p className={css.itemPrice}><bdi dir="ltr">{added.amount > 1 && `${added.amount} × `}{price(added.priceMinor)}</bdi></p>
        </div>
      </div>
      <a className={css.main} href="/basket">{t("اذهب إلى السلة", "Go to basket")}</a>
      <button type="button" className={css.second} data-safe onClick={() => box.current!.close()}>{t("تابع التسوق", "Continue shopping")}</button>
    </dialog>
  );
}

/** From the left in both languages, as drawn. */
function Stars({ rating }: { rating: number }) {
  const star = "M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5-5.9-3.2-5.9 3.2 1.2-6.5-4.8-4.6 6.6-.9z";
  return (
    <span className={css.stars} dir="ltr" aria-hidden="true">
      {starFills(rating).map((fill, at) => (
        <svg key={at} viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
          <path className={css.pale} d={star} />
          {fill > 0 && <path d={fill === 1 ? star : "M12 2.5v15.8l-5.9 3.2 1.2-6.5-4.8-4.6 6.6-.9z"} />}
        </svg>
      ))}
    </span>
  );
}

const Icon = ({ d, width = 1.5 }: { d: string; width?: number }) =>
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
