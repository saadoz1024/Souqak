"use client";
import { ChevronDown, ChevronLeft, ChevronRight, CirclePower, EllipsisVertical, Eye, EyeOff, ImageOff, Search, SlidersVertical, SquarePen, SquarePlus, Trash, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useOptimistic, useRef, useState, useSyncExternalStore, useTransition } from "react";
import type { Locale } from "../../lib/catalog";
import { countProducts } from "../../lib/count";
import { pageNumbers } from "../../lib/search-results";
import type { ListedProduct, ProductList } from "../../lib/server/products";
import { countPieces } from "../../lib/supplier-orders";
import { can, categoryName, changeOne, listAddress, pageSizes, readAddress, refusalWords, shownStatus, statusWords, type Change, type ListAddress, type Shown } from "../../lib/vendor-products";
import { FigureIcon, type FigureName } from "./dashboard-icons";
import { ProductPanel } from "./product-panel";
import { changed, hold, leaves, moved, openQuestion, pause } from "./question";
import css from "./products.module.css";

const tones: Record<Shown, string> = { published: css.on!, draft: css.off!, archived: css.off!, waiting: css.wait!, out: css.out!, low: css.wait! };
const amount = (minor: number) => (minor / 100).toLocaleString("en-US", { minimumFractionDigits: minor % 100 ? 2 : 0 });

const never = () => () => {};

/** The vendor's product list, V056, on the stored products. */
export function Products({ lang, owner, store, storeName, open, address, list, pictures, rights, base = "/vendor/products" }: {
  lang: Locale;
  /** The account that this page was drawn for. */
  owner: string;
  store: string;
  storeName: { ar: string; en: string };
  /** Whether the store itself is open. A closed one can hide products, but not publish them. */
  open: boolean;
  address: ListAddress;
  list: ProductList;
  /** By product. Null where there is no picture. */
  pictures: Record<string, string | null>;
  /** `orders` and `figures`: what the product panel may show. */
  rights: { write: boolean; publish: boolean; delete: boolean; orders: boolean; figures: boolean };
  /** The address of this list: the vendor's, or the supplier's. */
  base?: string;
}) {
  const router = useRouter();
  const [waiting, start] = useTransition();
  const [chosen, choose] = useOptimistic(address);
  const [words, setWords] = useState(address.search);
  const [more, setMore] = useState(address.stock === "in");
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  // Products that are being saved, with what their switch will show. One stays here until the new list arrives.
  const [saving, setSaving] = useState<Readonly<Record<string, boolean>>>({});
  const [message, setMessage] = useState<string[]>([]);
  const [asking, setAsking] = useState<ListedProduct[]>([]);
  // The product beside the list. Its button waits for the scripts, or an early press would be lost.
  const [looking, setLooking] = useState<string | null>(null);
  const live = useSyncExternalStore(never, () => true, () => false);
  const sent = useRef(address.search);
  // The new status of what was saved, until the new list is here.
  const [saved, setSaved] = useState<Readonly<Record<string, ListedProduct["status"]>>>({});
  const moving = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const dialog = useRef<HTMLDialogElement>(null);
  const top = useRef<HTMLHeadingElement>(null);
  const again = useRef<HTMLButtonElement>(null);
  // Saves that are still on their way: their results are shown together.
  const running = useRef(0);
  // After a save the product may leave the list, and the keyboard's place with it.
  const returning = useRef(false);
  // When the newest save was pressed, and the rows it was pressed on.
  const pressed = useRef({ at: 0, rows: "" });
  // The list may be old, because an answer was lost. `ended` means that the session is over.
  const [old, setOld] = useState<"unconfirmed" | "ended" | null>(null);
  const ended = useRef(false);
  // Somebody else has signed in on this browser: nothing of this list stays.
  const [other, setOther] = useState(false);
  // Only the newest of several quick choices opens its list.
  const turn = useRef(0);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { items, counts, total, page, size } = list;
  const rows = items.map(({ id }) => id).join(), drawn = useRef(rows), panel = useRef<HTMLElement>(null), room = useRef<HTMLDivElement>(null);
  const seesStock = counts.outOfStock !== null;
  // A supplier's list (S009): sold by the piece to traders, from a minimum order on.
  const wholesale = counts.totalStock !== undefined;
  const pages = Math.max(1, Math.ceil(total / size));
  const picked = items.filter(({ id }) => ticked.has(id));
  const filtered = !!(address.search || address.category || address.status || address.stock);
  // One language is enough for a name, and then it stands on both pages.
  const name = ({ nameAr, nameEn }: ListedProduct) => lang === "ar" ? nameAr || nameEn : nameEn || nameAr;
  const word = ([ar, en]: readonly [string, string]) => t(ar, en);

  // Back and Forward change the words too. An answer to what was typed a moment ago does not.
  useEffect(() => {
    if (address.search === sent.current) return;
    sent.current = address.search;
    setWords(address.search);
  }, [address.search]);
  useEffect(() => {
    // Back, Forward or leaving the page wins over a choice that is still testing the connection.
    const stop = () => { clearTimeout(timer.current); turn.current++; };
    // Words that were typed but never sent are in no address, so the box is set from the new one.
    const moved = () => {
      stop();
      sent.current = readAddress(new URLSearchParams(location.search)).search;
      setWords(sent.current);
    };
    addEventListener("popstate", moved);
    return () => { removeEventListener("popstate", moved); stop(); };
  }, []);
  useEffect(() => {
    // The last page may be gone, and the server showed the one before. Never while another list is on its way.
    if (waiting) return;
    // Through the router: with history.replaceState Next still knew the old address, so Back showed the wrong list
    // and the next save jumped to the top.
    if ((new URLSearchParams(location.search).get("page") ?? "1") !== address.page)
      router.replace(listAddress(store, address, { page: address.page }, base), { scroll: false });
  }, [list, waiting]);
  // Another row may lie under the pointer now: the second press of a double click must not change that one. At once with the
  // new rows: an ordinary effect comes a moment later, and a press gets in between.
  useLayoutEffect(() => {
    // The filters stay where they are, and so does the bar above the rows, unless it has just come or gone.
    if (drawn.current !== rows) moved(drawn.current && rows ? panel.current!.querySelector("table") : panel.current);
    drawn.current = rows;
  }, [rows]);
  // The message leaves with the next press. At the end of the page everything would slide down then, and the second press of a
  // double click would change the next product. So the page never gets shorter: the room of the highest message stays.
  useLayoutEffect(() => {
    const box = room.current;
    if (box?.childElementCount) box.style.minBlockSize = box.getBoundingClientRect().height + "px";
  }, [message, old]);
  useEffect(() => {
    setSaving(now => Object.fromEntries(Object.entries(now).filter(([id]) => moving.current.has(id))));
    // Its button goes now, also when nobody pressed it.
    if (old) shrinks();
    setOld(null);
    ended.current = false;
    setSaved({});
    if (!returning.current) return;
    returning.current = false;
    if (pressed.current.rows !== rows) hold(pause - (performance.now() - pressed.current.at));
    // The button that reads the list again is still here, and goes with the next drawing.
    const at = document.activeElement;
    if (!at || at === document.body || at === again.current) top.current?.focus({ preventScroll: true });
  }, [list]);
  useEffect(() => {
    if (old !== "unconfirmed") return;
    const back = () => void readAgain();
    addEventListener("online", back);
    return () => removeEventListener("online", back);
  }, [old]);

  const noConnection = t("تعذّر الوصول إلى سوقك. تحقق من اتصالك ثم حاول مرة أخرى.", "Souqak cannot be reached. Check your connection, then try again.");
  const say = (line: string) => setMessage(now => [...now.filter(other => other !== line), line]);
  /** The message lies over the list. When a part of it goes by itself, it gets smaller or leaves just when somebody reaches for a button of it. */
  const shrinks = () => { if (room.current?.firstElementChild) leaves(room.current.firstElementChild); };
  /** Souqak is reached again, so the line about that goes. */
  function reached() {
    if (room.current?.textContent?.includes(noConnection)) shrinks();
    setMessage(now => now.filter(line => line !== noConnection));
  }
  /** Next opens the browser's own error page when a list cannot be fetched, so the way there is tried first. */
  const reachable = () => fetch("/design/logo.svg", { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(8000) }).then(({ ok }) => ok, () => false);
  async function readAgain(asked = false) {
    // Its button lies over the list, and may leave before the second press of a double click.
    if (asked) changed();
    if (!await reachable()) return asked && say(noConnection);
    // The button leaves with the message about the old list.
    if (asked) returning.current = true;
    reached();
    start(() => router.refresh());
  }

  function go(change: Partial<ListAddress>, replace = false) {
    clearTimeout(timer.current);
    const next = { ...chosen, search: words.trim(), page: "1", ...change }, mine = ++turn.current;
    start(async () => {
      choose(next);
      const way = await reachable();
      if (mine !== turn.current) return;
      if (!way) return say(noConnection);
      reached();
      sent.current = next.search;
      // After an await React needs to be told again that this belongs to the transition.
      start(() => router[replace ? "replace" : "push"](listAddress(store, next, { page: next.page }, base), { scroll: false }));
    });
  }
  const toPage = (n: number) => ({
    href: listAddress(store, address, { page: String(n) }, base),
    scroll: false,
    // Not called for a new tab or window.
    onNavigate: (event: { preventDefault: () => void }) => { event.preventDefault(); go({ page: String(n) }); },
  });
  function type(value: string) {
    setWords(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => go({ search: value.trim() }, true), 400);
  }

  function tick(ids: string[], on: boolean) {
    setTicked(now => {
      const next = new Set(items.filter(({ id }) => now.has(id)).map(({ id }) => id));
      for (const id of ids) if (on) next.add(id); else next.delete(id);
      return next;
    });
  }

  /** One request for each product, one after the other. What was refused stays ticked and is named. */
  async function save(change: Change, products: ListedProduct[], before: string[] = []) {
    const list = products.filter(({ id }) => !(id in saving) && !moving.current.has(id));
    if (!list.length) {
      // Saved, but the list is old: without the new list nothing more can be changed here.
      // One that is still on its way is not saved yet.
      if (old === "ended") say(refusalWords("signed_out", lang));
      else if (old && products.some(({ id }) => !moving.current.has(id))) say(t("هذا التغيير محفوظ. حدّث القائمة قبل تغييره مرة أخرى.", "This change is saved. Load the list again before you change it once more."));
      return;
    }
    pressed.current = { at: performance.now(), rows };
    for (const { id } of list) moving.current.add(id);
    if (!running.current++) setMessage([]);
    setSaving(now => ({ ...now, ...Object.fromEntries(list.map(({ id }) => [id, change === "publish"])) }));
    const refused: string[] = [], kept = new Set<string>();
    let count = 0, lost: typeof old = null;
    for (const product of list) {
      // Once the session is over every other request would be refused too.
      const refusal = lost === "ended" ? "signed_out" : await changeOne(owner, store, product, change, fetch, status => setSaved(now => ({ ...now, [product.id]: status })));
      moving.current.delete(product.id);
      if (!refusal) {
        count++;
        continue;
      }
      if (refusal === "other_account") {
        setOther(true);
        // The header looks again whose basket it shows.
        dispatchEvent(new Event("focus"));
        return;
      }
      kept.add(product.id);
      if (refusal === "signed_out") lost = "ended";
      else refused.push(`${name(product)}: ${refusalWords(refusal, lang)}`);
      if (refusal === "unconfirmed") lost ??= "unconfirmed";
    }
    const unsaved = list.length - count - refused.length;
    if (unsaved) refused.push(t(`لم يتغير: ${countProducts(unsaved, lang)}. `, `Not changed: ${countProducts(unsaved, lang)}. `) + refusalWords("signed_out", lang));
    running.current--;
    setSaving(now => Object.fromEntries(Object.entries(now).filter(([id]) => !kept.has(id))));
    tick(list.filter(({ id }) => !kept.has(id)).map(({ id }) => id), false);
    const done = countProducts(count, lang);
    setMessage(earlier => [...earlier,
      ...(count ? [change === "publish" ? t(`نُشر: ${done}`, `Published: ${done}`)
        : change === "unpublish" ? t(`أُخفي عن المتجر: ${done}`, `Hidden from the store: ${done}`) : t(`حُذف: ${done}`, `Deleted: ${done}`)] : []),
      ...refused, ...before,
    ]);
    // Reading the list now would lose this message, or the whole page.
    if (lost === "ended") ended.current = true;
    if (lost || ended.current) return setOld(now => ended.current ? "ended" : lost ?? now);
    if (!await reachable()) {
      say(noConnection);
      return setOld(now => now ?? "unconfirmed");
    }
    // Another save may have found the session over meanwhile.
    if (ended.current) return;
    returning.current = true;
    // Reads the newest address: a filter chosen meanwhile stays.
    start(() => router.refresh());
  }

  function bulk(change: Change) {
    if (!picked.length) return setMessage([t("اختر منتجًا واحدًا على الأقل أولًا.", "Select at least one product first.")]);
    const busy = picked.filter(({ id }) => id in saving || moving.current.has(id));
    const free = picked.filter(product => !busy.includes(product));
    const fit = free.filter(product => can(change, product));
    const rest = free.length - fit.length;
    const late = busy.length ? [t(`ما زال يُحفظ، فلم يشمله هذا التغيير: ${countProducts(busy.length, lang)}`, `Still being saved, so not part of this change: ${countProducts(busy.length, lang)}`)] : [];
    const why = !rest ? late : [...late, change === "delete" ? t(`${countProducts(rest, lang)} في المتجر أو في الأرشيف. أخفِ المنتج أولًا ثم احذفه.`, `${countProducts(rest, lang)} in the store or archived. Hide a product first, then delete it.`)
      : change === "publish" ? t(`لا يحتاج إلى نشر: ${countProducts(rest, lang)}`, `Nothing to publish: ${countProducts(rest, lang)}`)
        : t(`مخفي من قبل: ${countProducts(rest, lang)}`, `Already hidden: ${countProducts(rest, lang)}`)];
    // Already as asked: without its tick the next button cannot catch it by surprise.
    if (change !== "delete") tick(free.filter(product => !fit.includes(product)).map(({ id }) => id), false);
    if (!fit.length) return setMessage(why);
    if (change !== "delete") return void save(change, fit, why);
    setMessage(why);
    setAsking(fit);
    openQuestion(dialog.current!);
  }

  const figures: { key: string; name: FigureName; tone?: string; label: string; value: number }[] = wholesale ? [
    ...(counts.outOfStock == null ? [] : [{ key: "out", name: "box" as const, tone: css.rose!, label: t("نفد من المخزون", "Out of stock"), value: counts.outOfStock }]),
    ...(counts.low == null ? [] : [{ key: "low", name: "box" as const, tone: css.yellow!, label: t("منخفض المخزون", "Low stock"), value: counts.low }]),
    { key: "all", name: "bag", label: t("إجمالي المنتجات", "Total products"), value: counts.all },
    ...(counts.totalStock == null ? [] : [{ key: "stock", name: "done" as const, tone: css.green!, label: t("إجمالي المخزون", "Total stock"), value: counts.totalStock }]),
  ] : [
    ...(counts.outOfStock === null ? [] : [{ key: "out", name: "box" as const, tone: css.rose!, label: t("نفد من المخزون", "Out of stock"), value: counts.outOfStock }]),
    { key: "draft", name: "hidden", tone: css.yellow!, label: t("غير منشور", "Not published"), value: counts.draft + counts.waiting },
    { key: "published", name: "done", tone: css.green!, label: t("منشور", "Published"), value: counts.published },
    { key: "all", name: "bag", label: t("إجمالي المنتجات", "All products"), value: counts.all },
  ];
  const statuses: Shown[] = ["published", "draft", ...(seesStock ? ["out" as const] : []), ...(wholesale && seesStock ? ["low" as const] : []),
    ...(counts.waiting || chosen.status === "waiting" ? ["waiting" as const] : []),
    ...(counts.archived || chosen.status === "archived" ? ["archived" as const] : [])];
  const hint = wholesale ? t("ابحث بالاسم أو SKU ...", "Search by name or SKU ...") : t("ابحث باسم المنتج", "Search by product name");
  const priceWord = wholesale ? t("سعر الجملة", "Wholesale price") : t("السعر", "Price"), least = t("الحد الأدنى للطلب", "Minimum order");
  const allTicked = picked.length === items.length;
  // In a closed store the server allows hiding and nothing else. So the form does not open there either: it could never be saved.
  const closed = open ? undefined : "closed-note";
  const seen = items.find(({ id }) => id === looking);
  const add = <><SquarePlus size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("إضافة منتج", "Add product")}</span></>;
  if (other) return <Notice lang={lang} kind="other" />;

  return (
    <div className={css.page}>
      <div className={css.head}>
        <div>
          <h1 ref={top} tabIndex={-1}>{t("المنتجات", "Products")}</h1>
          <p><bdi className={css.storeName}>{storeName[lang]}</bdi> · {wholesale ? t("إدارة منتجاتك ومخزونك في مكان واحد", "Manage your products and stock in one place") : t("إدارة منتجات متجرك بسهولة", "Manage your store's products easily")}</p>
        </div>
        {rights.write && <div className={css.add}>
          {open ? <a href={`${base}/new?` + new URLSearchParams({ store })}>{add}</a> : <button type="button" disabled aria-describedby={closed}>{add}</button>}
        </div>}
      </div>

      {!open && <p className={css.closed} id="closed-note">{t("متجرك مغلق الآن، فلا يظهر أي منتج للعملاء. يمكنك إخفاء منتج، ولا يمكن إضافة منتج أو تعديله أو نشره أو حذفه قبل فتح المتجر. لإعادة فتحه تواصل مع فريق سوقك.", "Your store is closed, so shoppers see no products. You can hide a product, but not add, change, publish or delete one until the store is open. To open it again, ask the Souqak team.")}</p>}

      <ul className={css.figures} data-n={figures.length}>
        {figures.map(({ key, name, tone, label, value }) => (
          <li key={key} className={[css.figure, tone, key === "all" && css.tall].filter(Boolean).join(" ")}>
            <FigureIcon name={name} size={76} className={css.mark} cut={css.cut} />
            <span className={css.round}><FigureIcon name={name} size={27} soft={css.soft} /></span>
            <span className={css.figureText}><span>{label}</span><b><bdi>{value.toLocaleString("en-US")}</bdi></b></span>
          </li>
        ))}
      </ul>

      <form className={css.filters} role="search" aria-label={t("البحث والتصفية", "Search and filter")}
        onSubmit={event => { event.preventDefault(); go({}, true); }}>
        <div className={css.row}>
          <label className={css.find}>
            <Search size={20} strokeWidth={1.5} aria-hidden="true" />
            <input type="search" value={words} maxLength={200} enterKeyHint="search" onChange={event => type(event.target.value)}
              aria-label={hint} placeholder={hint} />
          </label>
          <Pick label={t("الفئة:", "Category:")} value={chosen.category} change={category => go({ category })}
            options={[["", t("الكل", "All")], ...[...new Set([...list.categories, ...(chosen.category ? [chosen.category] : [])])]
              .map(slug => [slug, categoryName(slug, lang)] as const)]} />
          <Pick label={t("الحالة:", "Status:")} value={chosen.stock === "out" || chosen.stock === "low" ? chosen.stock : chosen.status}
            change={value => go(value === "out" || value === "low" ? { status: "", stock: value } : { status: value, stock: chosen.stock === "in" ? "in" : "" })}
            options={[["", t("الكل", "All")], ...statuses.map(status => [status, word(statusWords[status])] as const)]} />
          {seesStock && (
            <button type="button" className={css.more} aria-expanded={more} aria-controls="more-filters" onClick={() => setMore(!more)}>
              <SlidersVertical size={16} aria-hidden="true" /><span>{t("تصفية متقدمة", "Advanced filter")}</span>
            </button>
          )}
        </div>
        {seesStock && (
          <div className={css.morePanel} id="more-filters" hidden={!more}>
            <label className={css.tick}>
              <input type="checkbox" checked={chosen.stock === "in"} onChange={event => go({ stock: event.target.checked ? "in" : "" })} />
              <span>{t("المتوفر في المخزون فقط", "In stock only")}</span>
            </label>
          </div>
        )}
      </form>

      <section ref={panel} className={waiting ? css.panel + " " + css.waiting : css.panel} aria-label={t("قائمة المنتجات", "Product list")} aria-busy={waiting}>
        {/* Nothing to choose without products. */}
        {items.length > 0 && <div className={css.bar}>
          {(rights.publish || rights.delete) && (
            <>
              <label className={css.tick}>
                <input type="checkbox" checked={allTicked}
                  ref={box => { if (box) box.indeterminate = picked.length > 0 && !allTicked; }}
                  onChange={event => tick(items.map(({ id }) => id), event.target.checked)} />
                <span>{t("اختر الكل", "Select all")}</span>
              </label>
              <p className={css.picked}>{t(`${picked.length} محدد`, `${picked.length} selected`)}</p>
              <div className={css.bulks}>
                {rights.delete && <button type="button" disabled={!open} aria-describedby={closed} onClick={() => bulk("delete")}><Trash size={16} strokeWidth={1.4} aria-hidden="true" /><span>{t("حذف", "Delete")}</span></button>}
                {rights.publish && <button type="button" disabled={!open} aria-describedby={closed} onClick={() => bulk("publish")}><CirclePower size={16} strokeWidth={1.4} aria-hidden="true" /><span>{t("نشر", "Publish")}</span></button>}
                {rights.publish && <button type="button" aria-describedby={closed} onClick={() => bulk("unpublish")}><EyeOff size={16} strokeWidth={1.4} aria-hidden="true" /><span>{t("إخفاء", "Hide")}</span></button>}
              </div>
            </>
          )}
          <p className={css.note} id="row-note">{t("المزيد: غير متاح بعد", "More: not available yet")}</p>
        </div>}

        {items.length > 0 ? (
          <table className={css.list} role="table" aria-label={t("المنتجات", "Products")}>
            <thead role="rowgroup"><tr role="row">
              <th role="columnheader" scope="col" className={css.cName}>{t("المنتج", "Product")}</th>
              <th role="columnheader" scope="col" className={css.cPrice}>{priceWord}</th>
              <th role="columnheader" scope="col" className={css.cCategory}>{t("الفئة", "Category")}</th>
              {seesStock && <th role="columnheader" scope="col" className={css.cStock}>{t("المخزون", "Stock")}</th>}
              <th role="columnheader" scope="col" className={css.cStatus}>{t("الحالة", "Status")}</th>
              {wholesale && <th role="columnheader" scope="col" className={css.cStock}>{least}</th>}
              <th role="columnheader" scope="col">{t("الإجراءات", "Actions")}</th>
            </tr></thead>
            <tbody role="rowgroup">
              {items.map(product => {
                const { id, number, status, category, priceMinor, stock, low, sku, minimum } = product;
                const busy = id in saving;
                const shown = saving[id] ?? (status === "published" || status === "waiting");
                const state = shownStatus({ status: saved[id] ?? status, stock, low });
                const picture = pictures[id];
                const edit = { className: css.act, "aria-label": t("تعديل: ", "Edit: ") + name(product), children: <SquarePen size={18} strokeWidth={1.5} aria-hidden="true" /> };
                return (
                  <tr role="row" key={id} aria-busy={busy}>
                    <td role="cell" className={css.cName}>
                      <span className={css.who}>
                        {(rights.publish || rights.delete) && (
                          <label className={css.hit}><input type="checkbox" checked={ticked.has(id)} onChange={event => tick([id], event.target.checked)}
                            aria-label={t("اختيار: ", "Select: ") + name(product)} /></label>
                        )}
                        <span className={css.picture}>
                          {picture ? <img src={picture} alt="" width="48" height="48" loading="lazy" /> : <ImageOff size={18} strokeWidth={1.5} aria-hidden="true" />}
                        </span>
                        <span className={css.name}><span className={css.cutText} title={name(product)}><bdi>{name(product)}</bdi></span><small><bdi>{sku ? "SKU: " + sku : "#" + number}</bdi></small></span>
                      </span>
                    </td>
                    <td role="cell" className={css.cPrice} data-l={priceWord}><span><bdi>{amount(priceMinor)}</bdi> {t("ر.س", "SAR")}</span></td>
                    <td role="cell" className={css.cCategory} data-l={t("الفئة", "Category")}><span className={css.cutText} title={categoryName(category, lang)}>{categoryName(category, lang)}</span></td>
                    {seesStock && (
                      <td role="cell" className={css.cStock} data-l={t("المخزون", "Stock")}>
                        {stock === null ? <span className={css.unknown}>{t("لم يُدخل بعد", "Not entered yet")}</span> : <bdi>{stock.toLocaleString("en-US")}</bdi>}
                      </td>
                    )}
                    <td role="cell" className={css.cStatus} data-l={t("الحالة", "Status")}><span className={css.pill + " " + tones[state]}>{word(statusWords[state])}</span></td>
                    {/* A minimum of one piece is no minimum. */}
                    {wholesale && <td role="cell" className={css.cStock} data-l={least}>{minimum && minimum > 1 ? countPieces(minimum, lang) : t("بلا حد أدنى", "No minimum")}</td>}
                    <td role="cell" className={css.end}>
                      <span className={css.acts}>
                        <label className={css.hit}><input type="checkbox" role="switch" checked={shown} aria-label={t("إظهار في المتجر: ", "Show in the store: ") + name(product)}
                          disabled={!rights.publish || status === "archived" || (!open && !shown)} aria-describedby={closed}
                          onChange={event => void save(event.target.checked ? "publish" : "unpublish", [product])} /></label>
                        <span className={css.gap} />
                        {/* The form does not open an archived product. */}
                        {rights.write && status !== "archived" && (open ? <a {...edit} href={`${base}/${id}?` + new URLSearchParams({ store })} /> : <button {...edit} type="button" disabled aria-describedby={closed} />)}
                        {([[Eye, t("عرض التفاصيل: ", "View details: ")], [EllipsisVertical, t("المزيد: ", "More: ")]] as const).map(([Icon, label]) => (
                          <button key={label} type="button" className={css.act} disabled={Icon !== Eye || !live} aria-describedby={Icon === Eye ? undefined : "row-note"} aria-label={label + name(product)} onClick={() => setLooking(id)}><Icon size={18} strokeWidth={1.5} aria-hidden="true" /></button>
                        ))}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className={css.empty}>{filtered ? t("لا توجد نتائج مطابقة. غيّر البحث أو التصفية.", "Nothing matches. Change the search or the filters.")
            : t("لا توجد منتجات في متجرك بعد.", "Your store has no products yet.")}</p>
        )}
      </section>

      <div className={css.pager}>
        <p role="status">{total ? t(`عرض ${(page - 1) * size + 1} إلى ${(page - 1) * size + items.length} من ${total} نتيجة`,
          `Showing ${(page - 1) * size + 1} to ${(page - 1) * size + items.length} of ${total} results`) : t("0 نتيجة", "0 results")}</p>
        {pages > 1 && (
          <nav aria-label={t("الصفحات", "Pages")}>
            <Step to={page - 1} pages={pages} link={toPage}>
              {lang === "ar" ? <ChevronRight size={16} aria-hidden="true" /> : <ChevronLeft size={16} aria-hidden="true" />}<span>{t("السابق", "Previous")}</span></Step>
            {pageNumbers(page, pages).map((n, i) => !n ? <span key={"dots" + i} aria-hidden="true">....</span>
              : <Link key={n} className={css.num} {...toPage(n)}
                aria-current={n === page ? "page" : undefined} aria-label={t("صفحة ", "Page ") + n}>{n}</Link>)}
            <Step to={page + 1} pages={pages} link={toPage}>
              <span>{t("التالي", "Next")}</span>{lang === "ar" ? <ChevronLeft size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}</Step>
          </nav>
        )}
        <div className={css.size}><span id="size-label">{t("عرض", "Show")}</span>
          <span className={css.pick}><select aria-labelledby="size-label" value={chosen.size} onChange={event => { hold(); go({ size: event.target.value }); }}>
            {pageSizes.map(n => <option key={n}>{n}</option>)}</select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></span></div>
      </div>

      {/* The last thing on the page, so that nothing lies below it that it could push. */}
      <div ref={room} className={css.messageBox} role="status">
        {(message.length > 0 || old) && (
          <div className={css.message}>
            <ul>{(message.length ? message : [old === "ended" ? refusalWords("signed_out", lang) : t("قد تكون هذه القائمة قديمة.", "This list may be old.")]).map((line, i) => <li key={i}>{line}</li>)}</ul>
            {old === "unconfirmed" && <button ref={again} type="button" className={css.again} onClick={() => void readAgain(true)}>{t("حدّث القائمة", "Load the list again")}</button>}
            {old === "ended" && <a className={css.again} href={"/sign-in?next=" + encodeURIComponent(listAddress(store, address, { page: address.page }, base)) + "&ended=1"}>{t("تسجيل الدخول", "Sign in")}</a>}
            {/* As long as the list is old, the way to read it again stays. */}
            {message.length > 0 && <button type="button" aria-label={t("إغلاق الرسالة", "Close message")} onClick={() => { changed(); setMessage([]); top.current?.focus({ preventScroll: true }); }}><X size={20} strokeWidth={1.5} aria-hidden="true" /></button>}
          </div>
        )}
      </div>

      {/* V054 */}
      {seen && <ProductPanel key={seen.id} lang={lang} owner={owner} store={store} storeName={storeName} product={seen} picture={pictures[seen.id] ?? null} rights={rights} open={open}
        close={() => setLooking(null)} remove={() => { setAsking([seen]); openQuestion(dialog.current!); }} />}

      {/* V055. The server cannot bring a deleted product back, so the page asks first. */}
      <dialog ref={dialog} className={css.ask} aria-labelledby="ask-title" aria-describedby="ask-text">
        <div className={css.askIcon}><Trash2 size={52} aria-hidden="true" /></div>
        <h2 id="ask-title">{asking.length > 1 ? t(`متأكد من حذف ${countProducts(asking.length, "ar")}؟`, `Delete ${countProducts(asking.length, "en")}?`)
          : t("متأكد من حذف المنتج ؟", "Delete this product?")}</h2>
        <p id="ask-text">{asking.length === 1 && <><bdi>{name(asking[0]!)}</bdi><br /></>}{t("لا يمكن التراجع عن الحذف.", "This cannot be undone.")}</p>
        <button type="button" className={css.askYes} onClick={() => { dialog.current?.close(); void save("delete", asking); }}>{t("حذف", "Delete")}</button>
        <button type="button" className={css.askNo} autoFocus data-safe onClick={() => dialog.current?.close()}>{t("لا ، احتفظ بهذا", "No, keep this")}</button>
      </dialog>
    </div>
  );
}

/** The open list of a select lies over the page and closes with the choice, so no pointer gets through for a moment. */
function Pick({ label, value, options, change }: {
  label: string; value: string; options: (readonly [string, string])[]; change: (value: string) => void;
}) {
  return (
    <label className={css.pick}><span>{label}</span>
      <select value={value} onChange={event => { hold(); change(event.target.value); }}>
        {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" />
    </label>
  );
}

export function Step({ to, pages, link, children }: { to: number; pages: number; link: (page: number) => React.ComponentProps<typeof Link>; children: React.ReactNode }) {
  return to < 1 || to > pages ? <a className={css.step} role="link" aria-disabled="true">{children}</a>
    : <Link className={css.step} {...link(to)}>{children}</Link>;
}

/** In place of the list. */
export function Notice({ lang, kind, title = { ar: "المنتجات", en: "Products" } }: { lang: Locale; kind: "closed" | "denied" | "failed" | "other"; title?: { ar: string; en: string } }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <div className={css.page}>
      <div className={css.head}><h1>{title[lang]}</h1></div>
      <div className={css.notice}>
        <p role={kind === "failed" || kind === "other" ? "alert" : undefined}>{kind === "other" ? refusalWords("other_account", lang) : kind === "failed" ? t("تعذّر تحميل منتجاتك الآن.", "Your products could not be loaded just now.")
          : kind === "denied" ? t("ليست لديك صلاحية لرؤية منتجات هذا المتجر. اطلبها من مالك المتجر.", "You do not have the right to see this store's products. Ask the store's owner for it.")
            : t("لوحة التحكم غير متاحة هنا بعد.", "The dashboard is not available here yet.")}</p>
        {kind === "other" ? <a href="" onClick={event => { event.preventDefault(); location.reload(); }}>{t("حمّل الصفحة من جديد", "Load the page again")}</a> : kind === "failed" ? <a href="">{t("حاول مرة أخرى", "Try again")}</a> : <a href="/">{t("العودة إلى الصفحة الرئيسية", "Back to the home page")}</a>}
      </div>
    </div>
  );
}

/** For a person with several stores. */
export function StoreChoice({ lang, stores, title = { ar: "المنتجات", en: "Products" }, path = "/vendor/products" }: { lang: Locale; stores: { id: string; name: { ar: string; en: string } }[]; title?: { ar: string; en: string }; path?: string }) {
  return (
    <div className={css.page}>
      <div className={css.head}><div><h1>{title[lang]}</h1><p>{lang === "ar" ? "اختر المتجر" : "Choose the store"}</p></div></div>
      <ul className={css.stores}>
        {stores.map(({ id, name }) => <li key={id}><a href={path + "?store=" + id}><bdi>{name[lang]}</bdi></a></li>)}
      </ul>
    </div>
  );
}
