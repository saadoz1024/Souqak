import { useState, useEffect, useMemo, useRef } from "react";
import { Minus, Plus, ShoppingCart, Trash2 } from "lucide-react";
import {
  applyEdit,
  pendingEdits,
  retire,
  type Edit,
} from "../lib/device-journal";
import { restore, total, visibleDevice, type Device } from "../lib/basket";
import type { Locale, Product } from "../lib/catalog";
import { key, withDeviceLock, accessDevice } from "../lib/device-storage";
const empty: Device = { items: {}, saved: [] };
export function useBasket(products: Product[]) {
  const [device, set] = useState(empty);
  const data = useMemo(
    () => visibleDevice(device, products),
    [device, products],
  );
  const [error, setError] = useState(false);
  const [before, setBefore] = useState<{
    device: Device;
    expected: string | null;
    origin: Element | null;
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
  function present(device: Device, raw: string | null, unsaved = false) {
    snapshot.current = { data: device, raw, unsaved };
    set(device);
    setError(unsaved);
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

  function update(
    apply: (previous: Device) => Device,
    expected?: string | null,
    intent?: Edit,
  ) {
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
            return;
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
        return;
      }
      present(next ?? apply(previous), committed, failed);
      setBefore(
        expected === undefined
          ? { device: previous, expected: committed, origin }
          : undefined,
      );
      if (!failed) channel.current?.postMessage("refresh");
    }
    void withDeviceLock((ticket) => edit(ticket), intent).catch(() => {
      // A denied lock never invoked the callback. Never replay a started edit.
      if (!started) return edit(undefined, true);
      setError(true);
    });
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
  function submit(intent: Edit) {
    update((previous) => applyEdit(previous, intent), undefined, intent);
  }
  function quantity(id: string, n: number) {
    const delta = n - (data.items[id] ?? 0);
    if (n === 0 || delta !== 0)
      submit({ slug: id, delta: n === 0 ? 0 : delta });
  }
  function toggle(id: string) {
    submit({ slug: id, saved: !data.saved.includes(id) });
  }
  const count = Object.values(data.items).reduce((a, b) => a + b, 0);
  return {
    ...data,
    count,
    error,
    quantity,
    toggle,
    clear,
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
export function Cart({
  lang,
  basket,
  products,
}: {
  lang: Locale;
  basket: Basket;
  products: Product[];
}) {
  const ar = lang === "ar";
  return (
    <>
      {!basket.count ? (
        <p className="collectionEmpty">
          <ShoppingCart size={32} aria-hidden="true" />
          {ar ? "السلة فارغة" : "Your cart is empty"}
        </p>
      ) : (
        <>
          {products
            .filter((p) => basket.items[p.slug])
            .map((p) => (
              <div
                key={p.slug}
                role="group"
                aria-label={p.name[lang]}
                className="line"
                data-testid="cart-item"
              >
                <img width="72" height="72" src={p.image} alt="" />
                <div>
                  <a href={"?product=" + p.slug}>{p.name[lang]}</a>
                  <p>{money(p.priceHalalas * basket.items[p.slug], lang)}</p>
                  <Quantity
                    lang={lang}
                    n={basket.items[p.slug]}
                    set={(n) => basket.quantity(p.slug, n)}
                  />
                </div>
                <button
                  className="icon"
                  aria-label={(ar ? "إزالة " : "Remove ") + p.name[lang]}
                  onClick={() => basket.quantity(p.slug, 0)}
                >
                  <Trash2 size={18} />
                </button>
              </div>
            ))}
          <h3 className="subtotal">
            {ar ? "المجموع الفرعي" : "Subtotal"}{" "}
            <bdi>{money(total(basket.items, products), lang)}</bdi>
          </h3>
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
    </>
  );
}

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
  useEffect(() => {
    if (status === "confirm") cancel.current?.focus();
    if (status === "cleared" || status === "failed") note.current?.focus();
  }, [status]);
  return (
    <div className="devicePrivacy">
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
