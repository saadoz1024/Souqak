import { useState } from "react";
import type { Locale, Product } from "../lib/catalog";
import { priceRange } from "../lib/filters";
import { money } from "./basket";
import { PriceChart } from "./result-filters";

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
  const applied = priceRange(params);
  const { min, max, invalid } = priceRange(new URLSearchParams(draft));
  const prices = available.map((p) => p.priceHalalas);
  const start = prices.length ? Math.min(...prices) : 0;
  const end = prices.length ? Math.max(...prices) : 0;
  const clamp = (n: number) => Math.max(start, Math.min(end, n));
  const low = invalid ? start : clamp(min ?? start);
  const high = invalid ? end : clamp(max ?? end);
  const fields = ["min", "max"] as const;
  const labels = {
    min: ar ? "الحد الأدنى" : "Minimum",
    max: ar ? "الحد الأعلى" : "Maximum",
  };
  const percent = (n: number) => (100 * (n - start)) / (end - start);
  const overlap = end > start && percent(high) - percent(low) < 24;
  const selected = matches?.map((p) => p.priceHalalas) ?? [];
  return (
    <fieldset className="priceFacet">
      <legend>{ar ? "نطاق السعر (ر.س)" : "Price range (SAR)"}</legend>
      {selected.length > 0 && available.length > 0 && (
        <PriceChart
          lang={lang}
          list={available}
          low={low}
          high={high}
          summary={
            money(Math.min(...selected), lang) +
            " – " +
            money(Math.max(...selected), lang)
          }
        />
      )}
      {end > start && (
        <div className={overlap ? "priceTrack separated" : "priceTrack"}>
          <div className="priceLine" aria-hidden="true">
            <span
              style={{
                insetInlineStart: percent(low) + "%",
                insetInlineEnd: 100 - percent(high) + "%",
              }}
            />
          </div>
          {fields.map((k) => {
            const lower = k === "min";
            const value = lower ? low : high;
            return (
              <input
                key={k}
                aria-label={labels[k] + (ar ? " للسعر" : " price")}
                aria-controls={"price-" + k}
                type="range"
                min={start / 100}
                max={end / 100}
                step="0.01"
                value={value / 100}
                aria-valuetext={money(value, lang)}
                onChange={(e) => {
                  const proposed = Math.round(
                    e.currentTarget.valueAsNumber * 100,
                  );
                  const price = lower
                    ? Math.min(high, proposed)
                    : Math.max(low, proposed);
                  setDraft({ ...draft, [k]: (price / 100).toFixed(2) });
                }}
              />
            );
          })}
        </div>
      )}
      <div className="range">
        {fields.map((k) => (
          <label key={k}>
            {labels[k]}
            <input
              id={"price-" + k}
              type="text"
              inputMode="decimal"
              name={k}
              placeholder={
                prices.length
                  ? ((k === "min" ? start : end) / 100).toFixed(2)
                  : undefined
              }
              aria-invalid={applied.reversed || Number.isNaN(applied[k])}
              aria-describedby={applied.invalid ? "price-error" : undefined}
              value={draft[k]}
              onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
            />
          </label>
        ))}
      </div>
      {applied.invalid && (
        <p id="price-error" role="alert">
          {applied.format
            ? ar
              ? "أدخل سعراً مثل 14.95 بمنزلتين عشريتين كحد أقصى."
              : "Use a price such as 14.95 with at most two decimal places."
            : ar
              ? "أدخل نطاقاً صحيحاً يبدأ بالسعر الأقل."
              : "Enter a valid range, lowest price first."}
        </p>
      )}
    </fieldset>
  );
}
