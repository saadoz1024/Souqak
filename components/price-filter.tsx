import { useRef, useState, type PointerEvent } from "react";
import type { Locale, Product } from "../lib/catalog";
import { priceRange } from "../lib/filters";
import { money } from "./basket";
import { PriceChart } from "./result-filters";
import {
  type Boundary,
  type Scale,
  keyPrice,
  limits,
  nearestBoundary,
  priceAt,
  priceSelection,
} from "./price-distribution";

const fields = ["min", "max"] as const;

function PriceRail({
  lang,
  scale,
  onPrice,
}: {
  lang: Locale;
  scale: Scale;
  onPrice: (which: Boundary, value: number) => void;
}) {
  const line = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    pointer: number;
    which: Boundary;
    origin: number;
    joined: boolean;
  } | null>(null);
  const { start, end, low, high } = scale;
  const percent = (n: number) => (100 * (n - start)) / (end - start);
  const ar = lang === "ar";
  function down(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0 || !line.current) return;
    e.preventDefault();
    const box = line.current.getBoundingClientRect();
    const x = e.clientX - box.left;
    const at = priceAt(scale, x, box.width);
    const midpoint = (box.width * (percent(low) + percent(high))) / 200;
    // Touch coordinates can round half a CSS pixel either way.
    const centered = at >= low && at <= high && Math.abs(x - midpoint) <= 1;
    const which = centered ? "min" : nearestBoundary(scale, at);
    const joined = low === high && Math.abs(x - midpoint) <= 11;
    drag.current = { pointer: e.pointerId, which, origin: e.clientX, joined };
    e.currentTarget.setPointerCapture(e.pointerId);
    focus(which);
    if (
      !joined &&
      Math.abs(x - (box.width * percent(limits(scale, which).value)) / 100) > 1
    )
      onPrice(which, at);
  }
  function focus(which: Boundary) {
    line.current
      ?.querySelector<HTMLInputElement>('[data-bound="' + which + '"]')
      ?.focus({ preventScroll: true });
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || e.pointerId !== active.pointer || !line.current) return;
    if (active.joined) {
      if (e.clientX === active.origin) return;
      active.which = e.clientX > active.origin ? "max" : "min";
      active.joined = false;
      focus(active.which);
    }
    const box = line.current.getBoundingClientRect();
    const { min, max } = limits(scale, active.which);
    const value = priceAt(scale, e.clientX - box.left, box.width);
    onPrice(active.which, Math.max(min, Math.min(max, value)));
  }
  return (
    <div
      className="priceTrack"
      dir="ltr"
      onPointerDown={down}
      onPointerMove={move}
      onLostPointerCapture={(e) => {
        if (drag.current?.pointer === e.pointerId) drag.current = null;
      }}
    >
      <div className="priceLine" ref={line}>
        <span
          aria-hidden="true"
          style={{ left: percent(low) + "%", right: 100 - percent(high) + "%" }}
        />
        {fields.map((which) => {
          const { min, max, value } = limits(scale, which);
          const label =
            which === "min"
              ? ar
                ? "الحد الأدنى للسعر"
                : "Minimum price"
              : ar
                ? "الحد الأعلى للسعر"
                : "Maximum price";
          return (
            <input
              key={which}
              type="range"
              data-bound={which}
              aria-label={label}
              aria-controls={"price-" + which}
              aria-valuetext={money(value, lang)}
              min={min / 100}
              max={max / 100}
              value={value / 100}
              step="0.01"
              style={{ left: percent(value) + "%" }}
              onChange={(e) =>
                onPrice(which, Math.round(e.currentTarget.valueAsNumber * 100))
              }
              onKeyDown={(e) => {
                if (e.ctrlKey || e.metaKey || e.altKey) return;
                const n = keyPrice(scale, which, e.key, e.shiftKey);
                if (n === undefined) return;
                e.preventDefault();
                onPrice(which, n);
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

export function PriceFilter({
  lang,
  params,
  available,
  matches,
}: {
  lang: Locale;
  params: URLSearchParams;
  available: Product[];
  matches: Product[] | null | undefined;
}) {
  const ar = lang === "ar";
  const [draft, setDraft] = useState({
    min: params.get("min") || "",
    max: params.get("max") || "",
  });
  const changed = fields.some((k) => draft[k] !== (params.get(k) || ""));
  const range = priceRange(new URLSearchParams(draft));
  const prices = available.map((p) => p.priceHalalas);
  const scale = priceSelection(prices, range);
  const count = scale?.selected.length;
  const reset = new URLSearchParams(params);
  for (const k of fields) reset.delete(k);
  reset.delete("page");
  const labels = {
    min: ar ? "الحد الأدنى" : "Minimum",
    max: ar ? "الحد الأعلى" : "Maximum",
  };
  const hints = {
    min: scale?.start ?? Math.min(...prices),
    max: scale?.end ?? Math.max(...prices),
  };
  const set = (k: Boundary, value: string) =>
    setDraft((previous) => ({ ...previous, [k]: value }));
  const cleared =
    !draft.min && !draft.max && !params.get("min") && !params.get("max");
  return (
    <fieldset className="priceFacet">
      <legend>{ar ? "نطاق السعر (ر.س)" : "Price range (SAR)"}</legend>
      {scale && scale.selected.length > 0 && (changed || matches?.length) ? (
        <PriceChart
          prices={prices}
          selected={scale.selected}
          start={scale.start}
          end={scale.end}
          lang={lang}
        />
      ) : null}
      {count === 0 && scale && scale.end > scale.start && (
        <div className="emptyPriceBars" aria-hidden="true" />
      )}
      {scale && scale.end > scale.start && (
        <PriceRail
          lang={lang}
          scale={scale}
          onPrice={(k, n) => set(k, (n / 100).toFixed(2))}
        />
      )}
      <div className="range" dir="ltr">
        {fields.map((k) => (
          <label key={k} dir={ar ? "rtl" : "ltr"}>
            {labels[k]}
            <input
              id={"price-" + k}
              type="text"
              dir="ltr"
              inputMode="decimal"
              name={k}
              placeholder={
                prices.length ? (hints[k] / 100).toFixed(2) : undefined
              }
              aria-invalid={range.reversed || Number.isNaN(range[k])}
              aria-describedby={range.invalid ? "price-error" : undefined}
              value={draft[k]}
              onChange={(e) => set(k, e.target.value)}
            />
          </label>
        ))}
      </div>
      {range.invalid && (
        <p id="price-error" role="alert">
          {range.format
            ? ar
              ? "أدخل سعراً مثل 14.95 بمنزلتين عشريتين كحد أقصى."
              : "Use a price such as 14.95 with at most two decimal places."
            : ar
              ? "يجب ألا يتجاوز الحد الأدنى الحد الأعلى."
              : "Minimum price must not exceed maximum price."}
        </p>
      )}
      <div className="priceHint" role="status" aria-atomic="true">
        {count === 0
          ? ar
            ? "لا توجد منتجات في هذا النطاق. جرّب نطاقاً أوسع."
            : "No products in this range. Try a wider range."
          : changed && !range.invalid && count !== undefined
            ? ar
              ? "المنتجات ضمن النطاق (" +
                count +
                "). طبّق الفلاتر لتحديث النتائج."
              : (count === 1 ? "1 product" : count + " products") +
                " in this range. Apply filters to update results."
            : null}
      </div>
      {!cleared && (
        <a
          id="clear-price"
          className="text"
          href={"?" + (reset.toString() || "shop=1")}
          onClick={(e) => {
            if (
              !params.has("min") &&
              !params.has("max") &&
              !e.ctrlKey &&
              !e.shiftKey &&
              !e.metaKey &&
              !e.altKey
            ) {
              e.preventDefault();
              setDraft({ min: "", max: "" });
              document.getElementById("price-min")?.focus();
            }
          }}
        >
          {ar ? "مسح السعر" : "Clear price"}
        </a>
      )}
    </fieldset>
  );
}
