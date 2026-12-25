"use client";
import { ImageOff, ShoppingBasket, Store } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { Locale, Product } from "../../lib/catalog";
import { keepChoice } from "../../lib/checkout";
import { price } from "../../lib/price";
import { changedPrices, forgetSeen, keepSeen, readSeen, type Prices } from "../../lib/seen-prices";
import { countItems, payable, readListings, refusedWords, shortWords, sums, type Line, type Refused } from "../../lib/shop-basket";
import type { Basket as StoredBasket, Listing } from "../../lib/server/shopper-basket";
import type { Visitor } from "../../lib/visitor";
import { StoreHeader } from "./header";
import { changed, moved, openQuestion } from "./question";
import { useShopBasket, type ShopBasket } from "./shop-basket";
import { productAddress } from "../../lib/product-page";
import css from "./basket-page.module.css";

type Words = (ar: string, en: string) => string;

/** W036, W037 when it is empty, and the question of W038 before a product leaves. */
export function Basket({ lang, products, pictures, categories, visitor, owner, first, address }: {
  lang: Locale;
  products: Product[];
  pictures: Record<string, string | null>;
  categories: { slug: string; ar: string; en: string }[];
  visitor: Visitor;
  /** The account this page was drawn for, null for a guest. */
  owner: string | null;
  first: StoredBasket | null;
  /** The default address in one line. Null for a guest, "" when there is none, "failed" when it could not be read. */
  address: string | null;
}) {
  const t: Words = (ar, en) => lang === "ar" ? ar : en;
  const basket = useShopBasket({ lang, products, pictures, visitor, owner, first });
  // Chosen for payment. The choice belongs to this page, and everything starts chosen.
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState<Line | "all" | null>(null);
  const [said, setSaid] = useState("");
  /** Takes out everything, but only the basket that the question was opened for. */
  const clear = useRef<() => Promise<boolean>>(null);
  const title = useRef<HTMLHeadingElement>(null);

  const sold = basket.lines.filter(line => line.priceMinor !== null);
  const gone = basket.lines.filter(line => line.priceMinor === null);
  const groups = Map.groupBy(sold, line => line.store ?? "");
  const { count, total, saving } = sums(sold.filter(line => !left.has(line.key)));
  // A basket that nobody could read has no sum. Zero would be a lie.
  const sum = (minor: number) => basket.loaded ? <bdi dir="ltr">{price(minor)}</bdi> : <><span aria-hidden="true">–</span><span className="spoken">{t("غير معروف الآن", "Not known just now")}</span></>;
  // Rows have moved, so another one may lie under the pointer now. A notice above them moves them too, and so does a line that
  // one of them gets. Measured without the scrolling, and without the box of this device, which says it itself.
  const rows = [...sold, ...gone].map(({ key }) => key).join(), drawn = useRef<{ rows: string; high: number; lines: string }>(null), notice = useRef<HTMLDivElement>(null), stores = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const top = stores.current?.getBoundingClientRect().top ?? 0;
    const before = drawn.current, high = notice.current!.offsetHeight, lines = [...stores.current?.querySelectorAll("li") ?? []].map(line => Math.round(line.getBoundingClientRect().top - top)).join();
    drawn.current = { rows, high, lines };
    if (!before) return;
    // The title and "Clear all" stand above the notice and stay.
    if (before.rows !== rows) moved(); else if (before.high !== high) moved(notice.current); else if (before.lines !== lines) moved(stores.current);
  });
  const nothing = basket.loaded && !basket.lines.length;
  const choose = (lines: Line[], on: boolean) => setLeft(before => {
    const next = new Set(before);
    for (const { key } of lines) next[on ? "delete" : "add"](key);
    return next;
  });
  const now: Prices = Object.fromEntries(sold.map(line => [line.key, line.priceMinor!]));
  const priced = basket.loaded ? JSON.stringify(now) : "";
  // Why each line cannot be ordered, and its name, which a product that left the shop no longer has.
  const whys = JSON.stringify(Object.fromEntries(basket.lines.map(line => [line.key, { why: line.priceMinor === null ? "gone" : line.short, name: line.name }])));
  const known = useRef<Record<string, { why: Line["short"] | "gone"; name: Line["name"] }> | null>(null);
  const seen = useRef<Prices | null>(null);
  const seer = useRef(owner);
  const [was, setWas] = useState<Prices>({});
  const ended = basket.refused === "signed_out";
  // Nothing of the last person stays, not even the address.
  const away = !basket.loaded && (ended || basket.refused === "other_account");
  /** A name nobody translated comes as "": the other language stands in for it. */
  const named = (name?: Line["name"]) => name && t(name.ar || name.en, name.en || name.ar);
  const name = (line: Line) => named(line.name) || t("منتج من سلتك", "A product from your basket");

  useEffect(() => {
    if (ended || away) return forgetSeen();
    if (!priced) return;
    // Signing out keeps this page open: what the account was shown is not the guest's.
    const other = seer.current !== owner;
    // One account after another: the second one is not told what the first one was shown.
    if (other && seer.current !== null) forgetSeen();
    seer.current = owner;
    const last = other ? readSeen() : seen.current ?? readSeen();
    seen.current = now;
    keepSeen(now);
    setWas(told => changedPrices(now, last, other ? {} : told));
    const changed = sold.filter(({ key }) => key in changedPrices(now, last));
    // What cannot be ordered any more leaves the total, and that is said, also when only the reason changes.
    const before = known.current, after: NonNullable<typeof before> = JSON.parse(whys);
    known.current = after;
    const out = before ? basket.lines.filter(({ key }) => after[key]!.why && after[key]!.why !== before[key]?.why) : [];
    if (changed.length + out.length) setSaid([...changed.map(line => `${name(line)}: ${priceWords(last[line.key]!)}`),
      ...out.map(line => line.short ? `${name(line)}: ${shortWords(line.short, lang)}`
        : `${named(before![line.key]?.name) || name(line)}: ${t("لم يعد معروضًا للبيع، ولا يدخل في الإجمالي.", "No longer for sale. Not in the total.")}`)].join(" "));
  }, [priced, whys, ended, away, owner]);
  const priceWords = (before: number) => t(`تغيّر السعر. كان ${price(before)}.`, `The price changed. It was ${price(before)}.`);

  // The keyboard's place when the button that was pressed goes away.
  const top = () => title.current?.focus();
  const retried = useRef(false);
  useEffect(() => {
    if (!basket.loaded || !retried.current) return;
    retried.current = false;
    top();
  }, [basket.loaded]);

  async function remove() {
    const what = asking;
    setAsking(null);
    top();
    // Only what is saved is said. If it was not, the page says why.
    if (what === "all") { if (await clear.current!()) setSaid(t("السلة فارغة الآن.", "The basket is empty now.")); }
    else if (what && await basket.set(what, null)) { choose([what], true); setSaid(t("أُزيل من السلة: ", "Removed from the basket: ") + name(what)); }
  }

  const picked = sold.filter(line => payable(line) && !left.has(line.key));
  const [going, setGoing] = useState(false);
  async function pay() {
    // A guest's products join the account on this page, after signing in.
    if (visitor === "out") return location.assign("/sign-in?next=%2Fbasket");
    if (going) return;
    setGoing(true);
    // The last press may still be on its way, and the order counts what the server has.
    // Refused meanwhile: the person reads why first.
    if (!await basket.settled()) return setGoing(false);
    if (owner !== null) keepChoice(owner, { lines: picked.map(({ slug, optionId }) => ({ slug, optionId })) });
    location.assign("/checkout");
  }
  useEffect(() => {
    // The browser's Back button can show this very page again.
    const back = () => setGoing(false);
    addEventListener("pageshow", back);
    return () => removeEventListener("pageshow", back);
  }, []);
  const whyWait = visitor === "closed" ? t("الدفع غير متاح هنا بعد.", "Payment is not available here yet.")
    : !basket.loaded ? t("السلة غير معروفة الآن.", "The basket is not known just now.")
    : !picked.length ? t("اختر منتجًا واحدًا على الأقل يمكن طلبه.", "Choose at least one product that can be ordered.")
    : visitor === "out" ? t("تسجّل الدخول أولًا، ثم تختار الشحن.", "You sign in first, then choose the shipping.") : null;
  const box = (label: string, checked: boolean, some: boolean, change: (on: boolean) => void, why?: string | false) => (
    <label className={css.round}>
      <input type="checkbox" aria-label={label} checked={checked} disabled={why !== undefined} aria-describedby={why || undefined} ref={input => { if (input) input.indeterminate = some; }}
        onChange={event => change(event.target.checked)} />
      <Check />
    </label>
  );
  const product = (line: Line) => {
    const id = "line-" + line.key;
    return (
      <li className={css.product} key={line.key} data-testid="basket-line">
        {line.priceMinor !== null && box(t("اختيار للدفع: ", "Choose for payment: ") + name(line), payable(line) && !left.has(line.key), false, on => choose([line], on), line.short ? id + "-why" : undefined)}
        <div className={css.shot}>{line.image ? <img src={line.image} alt="" /> : <ImageOff size={40} strokeWidth={1.2} aria-hidden="true" />}</div>
        <div className={css.details}>
          <h3 id={id}>{line.name ? <a href={productAddress(line.slug) + (line.optionId ? "?option=" + encodeURIComponent(line.optionId) : "")}>{name(line)}</a> : name(line)}</h3>
          {line.option && <p className={css.was}><bdi>{line.option}</bdi></p>}
          {line.short && <p className={css.short} id={id + "-why"}>{shortWords(line.short, lang)}</p>}
          {line.priceMinor !== null && was[line.key] !== undefined && (
            <p className={css.was}>{t("تغيّر السعر. كان ", "The price changed. It was ")}<bdi dir="ltr">{price(was[line.key]!)}</bdi>.</p>
          )}
          <div className={css.meta}>
            {line.priceMinor === null ? <>
              <p className={css.quantity}>{t("الكمية", "Quantity")} {line.quantity}</p>
              <button type="button" className={css.out} aria-describedby={id} onClick={() => setAsking(line)}>{t("إزالة", "Remove")}</button>
            </> : <>
              <p className={css.prices}><strong><bdi dir="ltr">{price(line.priceMinor)}</bdi></strong>
                {line.originalMinor! > line.priceMinor && <s><bdi dir="ltr">{price(line.originalMinor!)}</bdi></s>}</p>
              <div className={css.stepper} role="group" aria-labelledby={id}>
                <button type="button" className={css.step} aria-label={t("زيادة الكمية", "Increase quantity")}
                  // Not `disabled`: the press that takes the last one must not lose the keyboard's place.
                  aria-disabled={line.short || line.quantity >= 99 ? true : undefined} aria-describedby={line.short ? id + "-why" : undefined}
                  onClick={() => { if (!line.short && line.quantity < 99) void basket.set(line, line.quantity + 1); }}><Sign plus /></button>
                <span className={css.qty} role="status"><span className="spoken">{t("الكمية", "Quantity")} </span>{line.quantity}</span>
                {/* One less than one is taking it out, and that asks first. */}
                <button type="button" className={css.step} aria-label={line.quantity > 1 ? t("تقليل الكمية", "Decrease quantity") : t("إزالة من السلة", "Remove from the basket")}
                  onClick={() => line.quantity > 1 ? void basket.set(line, line.quantity - 1) : setAsking(line)}><Sign /></button>
              </div>
            </>}
          </div>
        </div>
      </li>
    );
  };

  // Beside a button the words need not say it again.
  const problem = basket.refused && (basket.refused === "unavailable" && !basket.loaded ? basket.busy ? t("جارٍ تحميل السلة…", "Loading the basket…") : t("تعذّر الوصول إلى السلة الآن.", "The basket cannot be reached just now.") : refusedWords(basket.refused, lang));
  return (
    <>
      <StoreHeader lang={lang} categories={categories} basket={basket.loaded ? basket.count : null} visitor={visitor} here="/basket" />
      <main className={css.checkout}>
        <div className={nothing ? css.columns + " " + css.none : css.columns}>
          <div className={css.cart}>
            <div className={css["cart-head"]}>
              <h1 ref={title} tabIndex={-1}>{t("عرباتك", "Your basket")}{basket.loaded && ` (${countItems(basket.count, lang)})`}</h1>
              {basket.lines.length > 0 && <button type="button" className={css.clear} onClick={() => { clear.current = basket.prepareClear(); setAsking("all"); }}>{t("مسح الكل", "Clear all")}</button>}
            </div>
            <p className="spoken" role="status">{said}</p>
            <div role="alert" ref={notice}>{problem && (
              <p className={css.problem}><span>{problem}</span>
                {basket.refused === "signed_out" ? <a href="/sign-in?next=%2Fbasket">{t("تسجيل الدخول", "Sign in")}</a>
                  : away ? <button type="button" onClick={() => location.reload()}>{t("حمّل الصفحة من جديد", "Load the page again")}</button>
                  : !basket.loaded && <button type="button" aria-disabled={basket.busy || undefined} onClick={() => { if (basket.busy) return; retried.current = true; void basket.retry(); }}>{t("حاول مرة أخرى", "Try again")}</button>}</p>
            )}</div>
            {basket.account && basket.loaded && <FromDevice key={owner} lang={lang} t={t} basket={basket} done={setSaid} top={top} />}
            {!basket.loaded ? !problem && <p className={css.wait} role="status">{t("جارٍ تحميل السلة…", "Loading the basket…")}</p>
              : nothing ? (
                <div className={css.empty}>
                  <span className={css.art} aria-hidden="true"><ShoppingBasket size={56} strokeWidth={1} /></span>
                  <h2>{t("لا توجد منتجات بعد", "No products yet")}</h2>
                  <p>{t("ستظهر المنتجات المضافة هنا", "Added products will appear here")}</p>
                  <a className={css.explore} href="/search">{t("استكشف المنتجات", "Explore products")}</a>
                </div>
              ) : (
                <div className={css.stores} ref={stores}>
                  {[...groups].map(([store, lines], i) => {
                    const can = lines.filter(payable), on = can.filter(line => !left.has(line.key)).length;
                    return (
                      <section className={css.store} key={store} aria-labelledby={"store-" + i}>
                        <div className={css["store-head"]}>
                          {box(t("اختيار كل منتجات ", "Choose everything from ") + store, on > 0 && on === can.length, on > 0 && on < can.length, all => choose(can, all), can.length ? undefined : false)}
                          <span className={css["store-logo"]} aria-hidden="true"><Store size={18} strokeWidth={1.6} /></span>
                          <h2 id={"store-" + i}><bdi>{store}</bdi></h2>
                        </div>
                        <ul>{lines.map(product)}</ul>
                      </section>
                    );
                  })}
                  {gone.length > 0 && (
                    <section className={css.store} aria-labelledby="store-gone">
                      <div className={css["store-head"]}><h2 id="store-gone">{t("لم تعد معروضة للبيع", "No longer for sale")}</h2></div>
                      <p className={css.was}>{t("لا تدخل في الإجمالي.", "Not in the total.")}</p>
                      <ul>{gone.map(product)}</ul>
                    </section>
                  )}
                </div>
              )}
          </div>
          <div className={css.side}>
            <div className={css["ship-box"]}>
              <div className={css["ship-to"]}>
                <span className={css.pin}><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" d="M12 10a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2zM12 10v4.6M6 13.4c-2.2.9-3.5 2.2-3.5 3.6 0 2.3 4.2 4.1 9.5 4.1s9.5-1.8 9.5-4.1c0-1.4-1.3-2.7-3.5-3.6M8.6 17c1.8 1.3 5 1.3 6.8 0" /></svg></span>
                <div className={css["ship-text"]}>
                  <h2>{t("الشحن إلى", "Ship to")}</h2>
                  <p>{away && !ended ? t("غير معروف الآن.", "Not known just now.") : address === "failed" && !ended ? t("تعذّر تحميل عنوانك الآن.", "Your address cannot be loaded just now.")
                    : address && !ended ? <bdi>{address}</bdi>
                    : address === "" && !ended ? t("لا يوجد عنوان محفوظ بعد.", "No saved address yet.")
                    : visitor === "out" || ended ? <a href="/sign-in?next=%2Fbasket">{t("سجّل الدخول لترى عنوانك", "Sign in to see your address")}</a>
                    : t("العناوين غير متاحة هنا بعد.", "Addresses are not available here yet.")}</p>
                </div>
              </div>
              <section className={css.summary} aria-labelledby="summary-title">
                <h2 id="summary-title">{t("ملخص الطلب", "Order summary")}</h2>
                <dl aria-live="polite">
                  <div className={css.row}><dt>{t("المجموع الفرعي", "Subtotal")}{basket.loaded && ` (${countItems(count, lang)})`}</dt><dd>{sum(total + saving)}</dd></div>
                  {saving > 0 && <div className={css.row + " " + css.good}><dt>{t("التوفير", "Savings")}</dt><dd><bdi dir="ltr">-{price(saving)}</bdi></dd></div>}
                  <div className={css.row + " " + css.ruled}><dt>{t("الشحن", "Shipping")}</dt><dd>{t("يُعرض عند الدفع", "Shown at payment")}</dd></div>
                  <div className={`${css.row} ${css.total} ${css.ruled}`}><dt>{t("الإجمالي المقدر", "Estimated total")} <small>{t("دون الشحن", "Without shipping")}</small></dt><dd>{sum(total)}</dd></div>
                </dl>
                <button type="button" className={css.confirm} disabled={visitor === "closed" || !basket.loaded || !picked.length} aria-disabled={going || undefined} aria-describedby={whyWait ? "why-next" : undefined} onClick={() => void pay()}>{t("المتابعة إلى الدفع", "Continue to payment")}</button>
                {whyWait && <p className={css.note} id="why-next">{whyWait}</p>}
              </section>
            </div>
            <div className={css.gift}>
              <label className={css.round}><input type="checkbox" disabled aria-labelledby="gift-title" aria-describedby="why-gift" /><Check /></label>
              <div className={css["gift-text"]}>
                <h2 id="gift-title">{t("اطلب كهدية", "Order as a gift")}</h2>
                <p>{t("قدم مفاجأة لأحبائك، أسهل مع خدمة سوقك", "Surprise your loved ones, easier with Souqak service")}</p>
                <p className={css.note} id="why-gift">{t("الإهداء غير متاح بعد.", "Gifting is not available yet.")}</p>
              </div>
            </div>
          </div>
        </div>
      </main>
      <Question t={t} what={asking} name={asking && asking !== "all" ? name(asking) : ""} keep={() => setAsking(null)} remove={() => void remove()} />
    </>
  );
}

/** W038. A number: so many products that lie only on this device, and `name` names them. */
function Question({ t, what, name, keep, remove }: { t: Words; what: Line | "all" | number | null; name: string; keep: () => void; remove: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (what && !dialog.current!.open) openQuestion(dialog.current!);
    if (!what) dialog.current?.close();
  }, [what]);
  const id = useId();
  const all = what === "all", line = what && typeof what === "object" ? what : null, device = typeof what === "number", one = what === 1;
  return (
    <dialog ref={dialog} className={css.remove} aria-labelledby={id + "title"} aria-describedby={id + "text"} onClose={keep}>
      <button type="button" className={css.close} aria-label={t("إغلاق", "Close")} onClick={keep}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg></button>
      <h2 id={id + "title"}>{device ? one ? t("إزالته من هذا الجهاز؟", "Remove it from this device?") : t("إزالتها من هذا الجهاز؟", "Remove them from this device?") : all ? t("مسح السلة كلها؟", "Clear the whole basket?") : t("إزالة العنصر من السلة؟", "Remove the item from the basket?")}</h2>
      <p className={css["remove-text"]} id={id + "text"}>{device ? <>{name && <><bdi>{name}</bdi><br /></>}{t(`${countItems(what, "ar")}. لا يمكن التراجع عن ذلك.`, `${countItems(what, "en")}. This cannot be undone.`)}</> : all ? t("ستخرج كل المنتجات من السلة. تبقى المفضلة كما هي.", "Every product leaves the basket. Your favourites stay as they are.")
        : line?.priceMinor === null ? t("هل تريد إزالة هذا العنصر؟ لم يعد معروضًا للبيع، فلا يمكنك إضافته مرة أخرى الآن.", "Do you want to remove this item? It is no longer for sale, so you cannot add it again now.")
        : t("هل تريد إزالة هذا العنصر؟ يمكنك إضافته مرة أخرى لاحقًا إذا غيرت رأيك.", "Do you want to remove this item? You can add it again later if you change your mind.")}</p>
      {line && (
        <div className={css.chosen}>
          <span className={css["chosen-art"]}>{line.image ? <img src={line.image} alt="" /> : <ImageOff size={28} strokeWidth={1.2} aria-hidden="true" />}</span>
          <div><p>{name}</p>{line.priceMinor !== null && <strong><bdi dir="ltr">{price(line.priceMinor)}</bdi></strong>}</div>
        </div>
      )}
      <button type="button" className={css["choice-remove"]} onClick={() => { dialog.current?.close(); remove(); }}>{all ? t("مسح الكل", "Clear all") : t("إزالة", "Remove")}</button>
      <button type="button" className={css["choice-keep"]} autoFocus data-safe onClick={keep}>{device ? one ? t("لا، احتفظ به", "No, keep it") : t("لا، احتفظ بها", "No, keep them") : all ? t("لا، احتفظ بها", "No, keep it") : t("لا، احتفظ بهذا", "No, keep it")}</button>
    </dialog>
  );
}

/** After signing in: what this device still holds joins the account only after the person has seen it. */
function FromDevice({ lang, t, basket, done, top }: { lang: Locale; t: Words; basket: ShopBasket; done: (words: string) => void; top: () => void }) {
  const { device } = basket;
  const [listings, setListings] = useState<Listing[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  // What the basket did not take, and why. It stays on this device until the person removes it.
  const [kept, setKept] = useState<Record<string, Refused>>({});
  // The server takes 100 at a time. The next hundred is offered after this one.
  const every = device.loaded ? [...new Set([...Object.keys(device.items), ...Object.keys(device.hidden), ...device.saved])].sort() : [];
  const slugs = every.slice(0, 100);
  // The shop may know one that this page's list does not have.
  const amount = (slug: string) => device.items[slug] ?? device.hidden[slug] ?? null;
  const key = JSON.stringify(slugs.map(slug => [slug, amount(slug), device.saved.includes(slug)]));
  useEffect(() => {
    let here = true;
    setListings(null);
    if (slugs.length) void readListings(slugs, fetch, basket.owner).then(answer => {
      if (!here) return;
      setFailed(!("value" in answer));
      if ("value" in answer) setListings(answer.value.listings);
    });
    return () => { here = false; };
  }, [key, tries]);
  // All in one step: each step of its own would ask the shop for the next hundred again.
  const remove = (which: string[]) => device.drop(which, true);
  // Exactly these, also when the box changes under the question.
  const [asking, setAsking] = useState<{ slugs: string[]; names: string } | null>(null);
  const question = <Question t={t} what={asking && asking.slugs.length} name={asking?.names ?? ""} keep={() => setAsking(null)}
    remove={() => { const which = asking!.slugs; setAsking(null); void remove(which).then(top); }} />;
  const later = () => { setHidden(true); top(); };
  // The first button changes what it does ("Add" becomes "Remove"), and the box goes away. The second press of a double
  // click, or a key held down, must not reach what comes in its place: `key` makes it another button.
  const step = hidden || !slugs.length || !listings && !failed ? null : !listings ? "again" : !listings.length ? "gone"
    : listings.some(({ slug }) => !kept[slug]) ? "join" : "refused";
  const shown = useRef<typeof step>(null);
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = step;
    if (before === step) return;
    // It arrives when the shop has answered, and pushes the basket down.
    if (before) changed(); else moved();
    if (before && step && document.activeElement === document.body) top();
  }, [step]);
  // What it says can get longer or shorter, and the basket below it moves.
  const section = useRef<HTMLElement>(null), high = useRef(0);
  useLayoutEffect(() => {
    const now = section.current?.offsetHeight ?? 0;
    if (now && high.current && now !== high.current) moved();
    high.current = now;
  });
  if (hidden || !slugs.length || !listings && !failed) return null;
  if (!listings?.length) return (
    <section ref={section} className={css.device} aria-labelledby="device-title">
      <h2 id="device-title">{t("منتجات اخترتها على هذا الجهاز", "Products chosen on this device")}</h2>
      <p role="status">{listings ? t("لم تعد معروضة للبيع، فلا يمكن إضافتها إلى سلتك.", "They are no longer for sale, so they cannot be added to your basket.")
        : t("تعذّر تحميلها الآن. لم يُحذف منها شيء.", "They cannot be loaded just now. Nothing was removed.")}</p>
      <div>
        {listings ? <button key="gone" type="button" className={css.later} onClick={() => setAsking({ slugs, names: "" })}>{t("إزالتها من هذا الجهاز", "Remove them from this device")}</button>
          : <button key="again" type="button" className={css.join} onClick={() => setTries(tries + 1)}>{t("حاول مرة أخرى", "Try again")}</button>}
        <button type="button" className={css.later} onClick={later}>{t("ليس الآن", "Not now")}</button>
      </div>
      {question}
    </section>
  );

  const words = (listing: Listing) => {
    const [mine, theirs] = [basket.items[listing.slug], amount(listing.slug)];
    return theirs === null ? t("إلى المفضلة", "to your favourites")
      : mine ? t(`في سلتك من قبل، وتبقى الكمية ${mine}`, `already in your basket, the quantity stays ${mine}`) : t(`الكمية ${theirs}`, `quantity ${theirs}`);
  };
  const offered = listings.filter(({ slug }) => !kept[slug]), refused = listings.filter(({ slug }) => kept[slug]);
  async function join() {
    if (busy) return;
    setBusy(true);
    const out: Record<string, Refused> = {};
    let list = offered, once = true;
    while (list.length) {
      const items = list.map(({ slug, productId, merchantId }) => ({ slug, quantity: amount(slug), saved: device.saved.includes(slug), selection: { productId, merchantId } }));
      const refusal = await basket.save({ type: "merge", id: joinNumber(basket.owner, items), items }, true);
      // One product that cannot join does not keep the others out.
      const one = refusal && list.find(({ slug }) => slug === refusal.field);
      if (one) {
        out[one.slug] = refusal.refused;
        list = list.filter(listing => listing !== one);
        continue;
      }
      if (!refusal || refusal.refused === "used") {
        // This device forgets only what really lies in the basket of this account.
        const there = new Map(basket.held().filter(({ optionId }) => !optionId).map(item => [item.slug, item]));
        const joined = items.filter(({ slug, quantity, saved }) => { const item = there.get(slug); return item && (quantity === null || item.quantity !== null) && (!saved || item.saved); });
        if (joined.length) await remove(joined.map(({ slug }) => slug));
        // The next try is a new one.
        try { localStorage.removeItem("souqak.join"); } catch { /* It is only a number. */ }
        if (joined.length) { done(t("أُضيفت المنتجات إلى سلتك.", "The products were added to your basket.")); top(); }
        // Added by an earlier try and removed from the basket since: the person wants it now, so it is asked with a new number.
        const rest = list.filter(({ slug }) => !joined.some(item => item.slug === slug));
        if (refusal && rest.length && once) { once = false; list = rest; continue; }
      }
      break;
    }
    setKept(before => ({ ...before, ...out }));
    setBusy(false);
  }
  return (
    <section ref={section} className={css.device} aria-labelledby="device-title">
      <h2 id="device-title">{t("منتجات اخترتها على هذا الجهاز", "Products chosen on this device")}</h2>
      {offered.length > 0 && <>
        <p>{t("اختيرت قبل تسجيل الدخول. هل تضيفها إلى سلة حسابك؟", "They were chosen before signing in. Add them to the basket of your account?")}</p>
        <ul>{offered.map(listing => <li key={listing.slug}><bdi>{t(listing.nameAr || listing.nameEn, listing.nameEn || listing.nameAr)}</bdi> <span>{words(listing)}</span> <bdi dir="ltr">{price(listing.priceMinor)}</bdi></li>)}</ul>
      </>}
      {refused.length > 0 && <>
        <p role="status">{t("لم تُضف هذه المنتجات، وبقيت على هذا الجهاز:", "These products were not added, and stay on this device:")}</p>
        <ul className={css.reasons}>{refused.map(({ slug, nameAr, nameEn }) => <li key={slug}><bdi>{t(nameAr || nameEn, nameEn || nameAr)}</bdi> <span>{refusedWords(kept[slug]!, lang)}</span></li>)}</ul>
      </>}
      {listings.length < slugs.length && <p>{t("منتجات أخرى لم تعد معروضة للبيع ولن تُضاف.", "Other products are no longer for sale and will not be added.")}</p>}
      <div>
        {offered.length > 0 ? <button key="join" type="button" className={css.join} aria-disabled={busy || undefined} onClick={() => void join()}>{t("أضفها إلى سلتي", "Add them to my basket")}</button>
          : <button key="refused" type="button" className={css.later} aria-disabled={busy || undefined} onClick={() => { if (!busy) setAsking({ slugs: refused.map(({ slug }) => slug), names: refused.map(({ nameAr, nameEn }) => t(nameAr || nameEn, nameEn || nameAr)).join(lang === "ar" ? "، " : ", ") }); }}>{t("إزالتها من هذا الجهاز", "Remove them from this device")}</button>}
        <button type="button" className={css.later} aria-disabled={busy || undefined} onClick={() => { if (!busy) later(); }}>{t("ليس الآن", "Not now")}</button>
      </div>
      {question}
    </section>
  );
}

/** The same request of the same account keeps the same number, so that trying again after a broken connection adds nothing twice. */
function joinNumber(owner: string | null, items: unknown): string {
  const key = JSON.stringify([owner, items]);
  try {
    const [before, was] = JSON.parse(localStorage.getItem("souqak.join") ?? "[]");
    if (was === key && typeof before === "string") return before;
  } catch { /* Not ours, or storage is closed. */ }
  const id = crypto.randomUUID();
  try { localStorage.setItem("souqak.join", JSON.stringify([id, key])); } catch { /* Then only this try has the number. */ }
  return id;
}

const Check = () => <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4 12 5 5 11-11" /></svg>;
const Sign = ({ plus }: { plus?: boolean }) => <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d={plus ? "M4.5 12h15M12 4.5v15" : "M4.5 12h15"} /></svg>;
