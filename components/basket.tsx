import { useState, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Minus, Plus, ShoppingCart, Trash2 } from "lucide-react";
import {
  applyEdit,
  pendingEdits,
  retire,
  type Edit,
} from "../lib/device-journal";
import { hiddenItems, restore, total, visibleDevice, type Device } from "../lib/basket";
import { guard } from "./store/question";
import type { Locale, Product } from "../lib/catalog";
import { visibleLabels } from "../lib/labels";
import { readProtectedEstimate, type EstimateLine } from "../lib/protected-basket-estimate";
import {
  accessDevice,
  clearBasketAtRevision,
  key,
  withDeviceLock,
} from "../lib/device-storage";

type BasketClearResult = "cleared" | "changed" | "failed";
const empty: Device = { items: {}, saved: [] };
export function useBasket(products: Product[]) {
  const [device, set] = useState(empty);
  const data = useMemo(
    () => visibleDevice(device, products),
    [device, products],
  );
  // Selection belongs to this page. A removed line is selected if added again.
  const [excluded, setExcluded] = useState(() => new Set<string>());
  useEffect(() => {
    setExcluded((previous) => {
      const current = new Set([...previous].filter((slug) => Object.hasOwn(data.items, slug)));
      return current.size === previous.size ? previous : current;
    });
  }, [data.items]);
  function selectLines(slugs: string[], selected: boolean) {
    setExcluded((previous) => {
      const next = new Set(previous);
      for (const slug of slugs) {
        if (selected) next.delete(slug);
        else next.add(slug);
      }
      return next;
    });
  }
  // What the list does not have just now still lies in the basket of this device.
  const [stored, setStored] = useState<string | null>(null);
  const hidden = useMemo(() => hiddenItems(stored, products), [stored, products]);
  const [error, setError] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [before, setBefore] = useState<{
    device: Device;
    expected: string | null;
    origin: Element | null;
    added?: { slug: string; quantity: number; total: number };
  }>();
  const undoTarget = useRef<Element | null>(null);
  const stale =
    before &&
    (data !== device ||
      visibleDevice(before.device, products) !== before.device);
  useEffect(() => {
    if (stale) setBefore(undefined);
  }, [stale]);
  useEffect(() => {
    if (before || !undoTarget.current) return;
    const target = undoTarget.current;
    undoTarget.current = null;
    if (
      document.activeElement === document.body &&
      !document.querySelector("dialog[open]")
    ) {
      if (target instanceof HTMLElement && target.isConnected) target.focus();
      if (document.activeElement === document.body)
        document.getElementById("main")?.focus();
    }
  }, [before]);
  const snapshot = useRef<{
    data: Device;
    raw: string | null;
    unsaved: boolean;
  }>({ data: empty, raw: null, unsaved: false });
  const channel = useRef<BroadcastChannel | null>(null);
  const reread = useRef(() => {});
  function present(device: Device, raw: string | null, unsaved = false) {
    snapshot.current = { data: device, raw, unsaved };
    set(device);
    setStored(raw);
    setError(unsaved);
    if (!unsaved) setLoaded(true);
  }
  useEffect(() => {
    let active = true;
    let startup = pendingEdits();
    function sync() {
      void withDeviceLock(async () => {
        const raw = await accessDevice(products, undefined, startup);
        if (startup.length) {
          startup = [];
          channel.current?.postMessage("refresh");
        }
        if (!active) return;
        if (raw === snapshot.current.raw) {
          setLoaded(true);
          setError(snapshot.current.unsaved);
          return;
        }
        present(raw ? restore(raw, products) : empty, raw);
        setBefore(undefined);
      }).catch(() => {
        if (active) setError(true);
      });
    }
    if (typeof BroadcastChannel !== "undefined") {
      channel.current = new BroadcastChannel(key);
      channel.current.onmessage = sync;
    }
    reread.current = sync;
    sync();
    window.addEventListener("pageshow", sync);
    window.addEventListener("focus", sync);
    return () => {
      active = false;
      channel.current?.close();
      channel.current = null;
      window.removeEventListener("focus", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, [products]);

  /** True once it is saved on this device. */
  function update(
    apply: (previous: Device) => Device,
    expected?: string | null,
    intent?: Edit,
    announceAddition = false,
  ): Promise<boolean> {
    const origin = document.activeElement;
    let started = false;
    async function edit(ticket?: string, memoryOnly = false) {
      started = true;
      let { raw: baseline, data: previous } = snapshot.current;
      previous = visibleDevice(previous, products);
      let next: Device | undefined;
      function modify(raw: string | null) {
        // Pending edits belong only to the revision they were made against.
        // A newer commit (including an explicit clear) supersedes them.
        if (raw !== baseline || !snapshot.current.unsaved)
          previous = raw ? restore(raw, products) : empty;
        baseline = raw;
        if (expected !== undefined && raw !== expected) return raw;
        next = apply(previous);
        return JSON.stringify({ ...next, revision: crypto.randomUUID() });
      }
      let committed = baseline;
      let failed = memoryOnly;
      if (!memoryOnly) {
        try {
          committed = await accessDevice(
            products,
            modify,
            ticket ? [ticket] : [],
          );
          if (!next) {
            // A different tab cleared this pending edit, or it was already applied.
            present(
              committed ? restore(committed, products) : empty,
              committed,
            );
            setBefore(undefined);
            return false;
          }
        } catch {
          if (ticket) retire([ticket]);
          // An aborted transaction may have read a newer revision before failing.
          committed = baseline;
          failed = true;
        }
      }
      if (expected !== undefined && baseline !== expected) {
        present(previous, baseline);
        setBefore(undefined);
        return false;
      }
      const updated = next ?? apply(previous);
      const slug = announceAddition ? intent?.slug : undefined;
      const total = slug ? (updated.items[slug] ?? 0) : 0;
      // The persisted revision can have fewer available units than the detail showed.
      const quantity = slug ? total - (previous.items[slug] ?? 0) : 0;
      present(updated, committed, failed);
      setBefore(
        expected === undefined
          ? {
              device: previous,
              expected: committed,
              origin,
              added: slug && quantity > 0 ? { slug, quantity, total } : undefined,
            }
          : undefined,
      );
      if (!failed) channel.current?.postMessage("refresh");
      return !failed;
    }
    return withDeviceLock((ticket) => edit(ticket), intent).catch(() => {
      // A denied lock never invoked the callback. Never replay a started edit.
      if (!started) return edit(undefined, true);
      setError(true);
      return false;
    });
  }
  /** In one step, also what the list does not have. True once it is saved. */
  async function drop(slugs: string[], favourites: boolean) {
    try {
      return await withDeviceLock(async () => {
        const raw = await accessDevice(products, { drop: slugs, saved: favourites });
        present(raw ? restore(raw, products) : empty, raw);
        setBefore(undefined);
        channel.current?.postMessage("refresh");
        return true;
      });
    } catch {
      setError(true);
      return false;
    }
  }
  async function clear() {
    try {
      return await withDeviceLock(async () => {
        const marker = await accessDevice(products, "clear");
        setBefore(undefined);
        present(empty, marker);
        channel.current?.postMessage("refresh");
        return true;
      });
    } catch {
      setBefore(undefined);
      setError(true);
      return false;
    }
  }
  function prepareBasketClear() {
    const expected =
      snapshot.current.data === device && !snapshot.current.unsaved
        ? snapshot.current.raw
        : null;
    return async (): Promise<BasketClearResult> => {
      if (expected === null) {
        if (snapshot.current.data !== device) return "changed";
        setError(true);
        return "failed";
      }
      try {
        return await withDeviceLock(async () => {
          if (snapshot.current.raw !== expected || snapshot.current.unsaved)
            return "changed";
          const { raw, cleared } = await clearBasketAtRevision(
            products,
            expected,
          );
          present(raw ? restore(raw, products) : empty, raw);
          setBefore(undefined);
          if (!cleared) return "changed";
          channel.current?.postMessage("refresh");
          return "cleared";
        });
      } catch {
        setError(true);
        return "failed";
      }
    };
  }

  function submit(intent: Edit, announceAddition = false) {
    return update(
      (previous) => applyEdit(previous, intent),
      undefined,
      intent,
      announceAddition,
    );
  }
  function add(id: string, delta: number) {
    return submit({ slug: id, delta }, true);
  }
  async function quantity(id: string, n: number) {
    if (n === 0 && hidden[id]) return drop([id], false);
    const delta = n - (data.items[id] ?? 0);
    return n !== 0 && delta === 0 || submit({ slug: id, delta: n === 0 ? 0 : delta });
  }
  function toggle(id: string) {
    submit({ slug: id, saved: !data.saved.includes(id) });
  }
  const count = Object.values(data.items).reduce((a, b) => a + b, 0);
  return {
    ...data,
    hidden,
    drop,
    count,
    excluded,
    selectLines,
    error,
    loaded,
    added: stale ? undefined : before?.added,
    add,
    quantity,
    toggle,
    clear,
    read: () => reread.current(),
    prepareBasketClear,
    undo:
      before && !stale
        ? () => {
            undoTarget.current = before.origin;
            update(() => before.device, before.expected);
          }
        : undefined,
  };
}
export type Basket = ReturnType<typeof useBasket>;
export function money(n: number, lang: Locale) {
  return (
    (n / 100).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }) +
    " " +
    (lang === "ar" ? "ر.س" : "SAR")
  );
}
// Native disabling blurs the button as soon as its limit is reached.
// Keep its focus and disabled semantics until the keyboard user moves on.
export function LimitButton({
  disabled,
  onClick,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const [focused, setFocused] = useState(false);
  return (
    <button
      {...props}
      disabled={disabled && !focused}
      aria-disabled={(disabled && focused) || undefined}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onClick={disabled ? undefined : onClick}
    />
  );
}
export function Quantity({
  lang,
  n,
  set,
  max = 99,
}: {
  lang: Locale;
  n: number;
  set: (n: number) => void;
  max?: number;
}) {
  return (
    <div className="stepper" dir="ltr">
      <LimitButton
        aria-label={lang === "ar" ? "تقليل الكمية" : "Decrease quantity"}
        disabled={n <= 1}
        onClick={() => set(n - 1)}
      >
        <Minus size={16} />
      </LimitButton>
      <b aria-live="polite">{n}</b>
      <LimitButton
        aria-label={lang === "ar" ? "زيادة الكمية" : "Increase quantity"}
        disabled={n >= max}
        onClick={() => set(n + 1)}
      >
        <Plus size={16} />
      </LimitButton>
    </div>
  );
}
function ClearBasket({ basket, lang }: { basket: Basket; lang: Locale }) {
  const ar = lang === "ar";
  const [confirm, setConfirm] = useState<() => Promise<BasketClearResult>>();
  const [working, setWorking] = useState(false);
  const [result, setResult] = useState<BasketClearResult>();
  const start = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  const question = useRef<HTMLDivElement>(null);

  // "Confirm" comes in the place of "Clear basket".
  useLayoutEffect(() => confirm && guard(question.current!), [confirm]);
  useEffect(() => {
    if (confirm) cancel.current?.focus();
    else if (result) feedback.current?.focus();
  }, [confirm, result]);

  function dismiss() {
    setConfirm(undefined);
    requestAnimationFrame(() => start.current?.focus());
  }

  return (
    <div
      ref={question}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !confirm || working) return;
        event.preventDefault();
        event.stopPropagation();
        dismiss();
      }}
    >
      {confirm ? (
        <>
          <p id="basket-clear-warning">
            {ar
              ? "هل تريد إزالة كل المنتجات من السلة التجريبية؟ ستبقى المفضلة محفوظة."
              : "Remove all items from the demo basket? Your saved items will stay."}
          </p>
          <div className="clearActions">
            <button
              type="button"
              className="outline"
              disabled={working}
              ref={cancel}
              onClick={dismiss}
            >
              {ar ? "إلغاء" : "Cancel"}
            </button>
            <button
              type="button"
              className="primary"
              disabled={working}
              aria-describedby="basket-clear-warning"
              onClick={async () => {
                setWorking(true);
                const outcome = await confirm();
                setConfirm(undefined);
                setWorking(false);
                setResult(outcome);
              }}
            >
              {ar ? "تأكيد مسح السلة" : "Confirm clear basket"}
            </button>
          </div>
        </>
      ) : (
        <>
          {result && (
            <p ref={feedback} tabIndex={-1} role="status">
              {result === "changed"
                ? ar
                  ? "تغيّرت السلة. راجع المنتجات قبل مسحها."
                  : "The basket changed. Review its items before clearing it."
                : result === "cleared"
                  ? ar
                    ? "تم مسح السلة التجريبية."
                    : "Demo basket cleared."
                  : ar
                    ? "تعذّر مسح السلة."
                    : "The basket could not be cleared."}
            </p>
          )}
          {basket.count > 0 && (
            <button
              className="outline"
              type="button"
              ref={start}
              onClick={() => {
                setResult(undefined);
                const confirm = basket.prepareBasketClear();
                setConfirm(() => confirm);
              }}
            >
              {ar ? "مسح السلة" : "Clear basket"}
            </button>
          )}
        </>
      )}
    </div>
  );
}
function BasketCheckbox({
  name,
  label,
  checked,
  mixed = false,
  onChange,
}: {
  name: string;
  label?: string;
  checked: boolean;
  mixed?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="basketSelect">
      <span className="basketCheckbox">
        <input
          type="checkbox"
          aria-label={name}
          checked={checked}
          ref={(input) => {
            if (input) input.indeterminate = mixed;
          }}
          onChange={(event) => onChange(event.currentTarget.checked)}
        />
        <span aria-hidden="true" />
      </span>
      {label}
    </label>
  );
}

function ProtectedSubtotal({ revision, scope, lines, lang, unavailable }: {
  revision: string | null; scope: string; lines: EstimateLine[]; lang: Locale; unavailable: string;
}) {
  const [amount, setAmount] = useState<number | null>(null);
  // Cart remounts this subtotal whenever the selected lines or authority change.
  const [selection] = useState(lines);

  useEffect(() => {
    let pending: AbortController | undefined;
    function recheck() {
      pending?.abort();
      setAmount(null);
      if (!revision || document.visibilityState !== "visible" || !selection.length) return;
      pending = new AbortController();
      const { signal } = pending;
      void readProtectedEstimate(revision, scope, selection, AbortSignal.any([signal, AbortSignal.timeout(3_000)]))
        .then((subtotal) => { if (!signal.aborted) setAmount(subtotal); })
        .catch(() => {});
    }

    recheck();
    const interval = window.setInterval(recheck, 4_000);
    window.addEventListener("focus", recheck);
    window.addEventListener("pageshow", recheck);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      pending?.abort();
      window.clearInterval(interval);
      window.removeEventListener("focus", recheck);
      window.removeEventListener("pageshow", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [revision, scope, selection]);

  return <dd aria-live="polite">{amount === null ? unavailable : <bdi>{money(amount, lang)}</bdi>}</dd>;
}

export function Cart({
  lang,
  basket,
  products,
  protectedEstimate,
}: { lang: Locale; products: Product[] } & (
  | { basket: Basket; protectedEstimate?: undefined }
  | {
      basket: Pick<Basket, "items" | "excluded" | "selectLines" | "loaded" | "error">;
      protectedEstimate: { revision: string | null; scope: string };
    }
)) {
  const ar = lang === "ar";
  const lines = products.filter((product) => Object.hasOwn(basket.items, product.slug));
  const bySeller = new Map<string, Product[]>();
  for (const product of lines) {
    const group = bySeller.get(product.store);
    if (group) group.push(product);
    else bySeller.set(product.store, [product]);
  }
  const { stores } = visibleLabels(lines);
  const selected = lines.filter((product) => !basket.excluded.has(product.slug));
  const estimateLines = protectedEstimate ? selected.map((product) => ({
    slug: product.slug, merchantId: product.store, quantity: basket.items[product.slug],
  })) : [];
  const subtotal = total(basket.items, selected);
  const savings = selected.reduce(
    (sum, product) =>
      sum +
      (basket.items[product.slug] ?? 0) *
        Math.max(0, product.originalHalalas - product.priceHalalas),
    0,
  );
  const EstimateHeading = protectedEstimate ? "h2" : "h3";
  const unavailable = ar ? "غير متاح" : "Unavailable";
  return (
    <>
      {!protectedEstimate && <ClearBasket basket={basket} lang={lang} />}
      {!lines.length && basket.loaded && !basket.error && (
        <p className="collectionEmpty">
          <ShoppingCart size={32} aria-hidden="true" />
          {ar ? "السلة فارغة" : "Your cart is empty"}
        </p>
      )}
      {lines.length > 0 && (
        <>
          {Array.from(bySeller, ([store, sellerLines]) => {
            const seller = stores.find((entry) => entry.slug === store)?.[lang] ?? store;
            const slugs = sellerLines.map((product) => product.slug);
            const selectedCount = slugs.filter((slug) => !basket.excluded.has(slug)).length;
            return (
              <div key={store} role="group" aria-label={seller} className="basketSeller">
                <BasketCheckbox
                  name={ar ? `اختيار منتجات ${seller}` : `Select items from ${seller}`}
                  label={seller}
                  checked={selectedCount === slugs.length}
                  mixed={selectedCount > 0 && selectedCount < slugs.length}
                  onChange={(checked) => basket.selectLines(slugs, checked)}
                />
                {sellerLines.map((p) => (
                  <div
                    key={p.slug}
                    role="group"
                    aria-label={p.name[lang]}
                    className="line"
                    data-testid="cart-item"
                  >
                    <BasketCheckbox
                      name={(ar ? "اختيار " : "Select ") + p.name[lang]}
                      checked={!basket.excluded.has(p.slug)}
                      onChange={(checked) => basket.selectLines([p.slug], checked)}
                    />
                    <img width="72" height="72" src={p.image} alt="" />
                    <div>
                      {protectedEstimate ? p.name[lang] : <a href={"?product=" + p.slug}>{p.name[lang]}</a>}
                      {!protectedEstimate && <p>{money(p.priceHalalas * basket.items[p.slug], lang)}</p>}
                      {protectedEstimate ? (
                        <p>{ar ? "الكمية" : "Quantity"} {basket.items[p.slug]}</p>
                      ) : (
                        <Quantity lang={lang} n={basket.items[p.slug]} set={(n) => basket.quantity(p.slug, n)} />
                      )}
                    </div>
                    {!protectedEstimate && <button
                      className="icon"
                      aria-label={(ar ? "إزالة " : "Remove ") + p.name[lang]}
                      onClick={() => basket.quantity(p.slug, 0)}
                    >
                      <Trash2 size={18} />
                    </button>}
                  </div>
                ))}
              </div>
            );
          })}
          <section className="basketEstimate" aria-labelledby="basket-estimate">
            <EstimateHeading id="basket-estimate">{ar ? "تقدير السلة" : "Basket estimate"}</EstimateHeading>
            <dl>
              <div>
                <dt>{ar ? "المجموع الفرعي" : "Subtotal"}{" "}</dt>
                {protectedEstimate ? (
                  <ProtectedSubtotal
                    key={JSON.stringify([protectedEstimate.scope, protectedEstimate.revision, estimateLines])}
                    revision={protectedEstimate.revision}
                    scope={protectedEstimate.scope}
                    lines={estimateLines}
                    lang={lang}
                    unavailable={unavailable}
                  />
                ) : <dd><bdi>{money(subtotal, lang)}</bdi></dd>}
              </div>
              <div>
                <dt>{ar ? "التوفير" : "Savings"}{" "}</dt>
                <dd>
                  {protectedEstimate ? unavailable : <bdi>{money(savings, lang)}</bdi>}
                </dd>
              </div>
              <div>
                <dt>{ar ? "الشحن" : "Shipping"}{" "}</dt>
                <dd>{unavailable}</dd>
              </div>
              <div>
                <dt>{ar ? "الضريبة" : "Tax"}{" "}</dt>
                <dd>{unavailable}</dd>
              </div>
              <div>
                <dt>{ar ? "الإجمالي النهائي" : "Final total"}{" "}</dt>
                <dd>{unavailable}</dd>
              </div>
            </dl>
          </section>
          <button className="primary" disabled aria-describedby="demo-ordering">
            {ar ? "إتمام الطلب" : "Checkout"}
          </button>
        </>
      )}
      <p className="orderingNote" id="demo-ordering">
        {ar
          ? "نسخة تجريبية. الطلب والدفع غير متاحين."
          : "Local demo. Ordering and payment are unavailable."}
      </p>
      {basket.loaded && !basket.error && selected.length > 0 && (
        <GuestCheckoutPreview
          lang={lang}
          lines={selected.map((product) => ({
            slug: product.slug,
            name: product.name[lang],
            quantity: basket.items[product.slug],
          }))}
          subtotal={money(subtotal, lang)}
        />
      )}
    </>
  );
}

import { GuestCheckoutPreview } from "./guest-checkout-preview/guest-checkout-preview";

export function DevicePrivacy({
  basket,
  lang,
}: {
  basket: Basket;
  lang: Locale;
}) {
  const ar = lang === "ar";
  const [status, setStatus] = useState<
    "idle" | "confirm" | "working" | "cleared" | "failed"
  >("idle");
  const cancel = useRef<HTMLButtonElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  const note = useRef<HTMLParagraphElement>(null);
  const confirming = status === "confirm" || status === "working";
  const hasData = !!basket.count || !!basket.saved.length || basket.error;
  const question = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => confirming ? guard(question.current!) : undefined, [confirming]);
  useEffect(() => {
    if (status === "confirm") cancel.current?.focus();
    if (status === "cleared" || status === "failed") note.current?.focus();
  }, [status]);
  return (
    <div className="devicePrivacy" ref={question}>
      <p data-testid="notice">
        {ar
          ? "يمكن لكل من يستخدم هذا المتصفح رؤية السلة والمفضلة."
          : "Anyone using this browser can see your cart and saved items."}
      </p>
      {confirming ? (
        <>
          <p id="clear-warning">
            {ar
              ? "ستُمسح السلة والمفضلة التجريبيتان في كل علامات تبويب سوقك في هذا المتصفح. لا يمكن التراجع."
              : "Clear the demo cart and saved items in all Souqak tabs in this browser? This cannot be undone."}
          </p>
          <div className="clearActions">
            <button
              disabled={status === "working"}
              className="outline"
              data-testid="cancel-clear"
              ref={cancel}
              onClick={() => {
                setStatus("idle");
                requestAnimationFrame(() => start.current?.focus());
              }}
            >
              {ar ? "إلغاء" : "Cancel"}
            </button>
            <button
              disabled={status === "working"}
              className="primary"
              data-testid="confirm-clear"
              aria-describedby="clear-warning"
              onClick={async () => {
                setStatus("working");
                setStatus((await basket.clear()) ? "cleared" : "failed");
              }}
            >
              {ar ? "مسح السلة والمفضلة" : "Clear cart and saved items"}
            </button>
          </div>
        </>
      ) : (
        <>
          {status === "cleared" && !hasData && (
            <p tabIndex={-1} role="status" data-testid="cleared" ref={note}>
              {ar
                ? "تم مسح السلة والمفضلة من هذا المتصفح."
                : "Cart and saved items cleared from this browser."}
            </p>
          )}
          {status === "failed" && (
            <p tabIndex={-1} role="alert" ref={note}>
              {ar
                ? "تعذّر التأكد من مسح البيانات المحفوظة. تحقّق من إعدادات المتصفح."
                : "Could not confirm removal from storage. Check your browser settings."}
            </p>
          )}
          {(hasData || status !== "cleared") && (
            <button
              ref={start}
              className="text"
              data-testid="clear-device"
              onClick={() => setStatus("confirm")}
            >
              {ar ? "مسح بيانات التجربة" : "Clear demo data"}
            </button>
          )}
        </>
      )}
    </div>
  );
}
