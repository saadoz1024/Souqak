import { useState } from "react";
import { Search, X } from "lucide-react";
import type { Locale, Product } from "../lib/catalog";
import { selectedBrand, visibleLabels } from "../lib/labels";
import { priceRange, ratingLevels } from "../lib/filters";
import { money } from "./basket";
import { priceDistribution } from "./price-distribution";

type ResultsProps = { lang: Locale; list: Product[] };

export function PriceChart({
  list,
  lang,
  low,
  high,
  summary,
}: ResultsProps & { low: number; high: number; summary: string }) {
  if (!list.length) return null;
  const buckets = priceDistribution(list.map((p) => p.priceHalalas));
  const peak = Math.max(...buckets.map((bucket) => bucket.count));
  const title = lang === "ar" ? "توزيع الأسعار" : "Price distribution";
  const labels = buckets.map(({ from, to, count }) => {
    const start = money(from, lang);
    return (
      (from === to ? start : start + " – " + money(to, lang)) +
      " (" +
      count +
      ")"
    );
  });
  return (
    <div
      className="priceChart"
      role="img"
      aria-label={
        title +
        " — " +
        summary +
        (lang === "ar" ? "، قبل تحديد السعر " : " before price filtering ") +
        labels.filter((_, i) => buckets[i].count).join(", ")
      }
    >
      <div className="priceBars">
        {buckets.map(({ from, count }, i) => (
          <span
            key={from}
            className={
              from > high || buckets[i].to < low ? "outside" : undefined
            }
            title={labels[i]}
            style={{ height: (count / peak) * 100 + "%" }}
          />
        ))}
      </div>
    </div>
  );
}

export function BrandFilter({
  list,
  lang,
  initial,
  unknown,
}: ResultsProps & { initial: string; unknown: boolean }) {
  // Keep the current draft selected across a sort while the next list loads.
  const [brand, setBrand] = useState(initial);
  const [search, setSearch] = useState("");
  const counts = new Map<string, number>();
  for (const p of list) counts.set(p.brand, (counts.get(p.brand) ?? 0) + 1);
  const ar = lang === "ar";
  const visible = [...counts]
    .filter(
      ([name]) =>
        name === brand ||
        name.toLowerCase().includes(search.trim().toLowerCase()),
    )
    .sort((a, b) => b[1] - a[1]);
  const title = ar ? "العلامة التجارية" : "Brand";
  const hint = ar ? "ابحث عن علامة تجارية" : "Search brands";
  const missing = brand && !counts.has(brand);
  const rows = Math.min(6, visible.length + 1 + (missing ? 1 : 0));
  return (
    <fieldset className="brandFacet">
      <legend>{title}</legend>
      <div className="brandSearch">
        <Search size={17} aria-hidden="true" />
        <input
          type="search"
          aria-label={hint}
          aria-controls="brand-list"
          placeholder={hint}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              document.getElementById("brand-list")?.focus();
            }
          }}
        />
      </div>
      <select
        id="brand-list"
        aria-label={title}
        size={Math.max(2, rows)}
        style={{ height: rows * 44 + 2 }}
        name="brand"
        value={brand}
        onChange={(e) => setBrand(e.target.value)}
        aria-invalid={unknown}
        aria-describedby={unknown ? "filter-error" : undefined}
      >
        <option value="">{ar ? "كل العلامات" : "All brands"}</option>
        {missing && (
          <option value={brand} disabled={unknown}>
            {unknown ? (ar ? "غير متاح" : "Unavailable") : brand + " (0)"}
          </option>
        )}
        {visible.map(([name, count]) => (
          <option key={name} value={name}>
            {name} ({count})
          </option>
        ))}
      </select>
      {search &&
        !visible.some(([name]) =>
          name.toLowerCase().includes(search.trim().toLowerCase()),
        ) && (
          <p role="status">
            {ar ? "لا توجد علامة مطابقة" : "No matching brand"}
          </p>
        )}
    </fieldset>
  );
}

export function RatingFilter({
  lang,
  list,
  initial,
  unknown,
}: ResultsProps & { initial: string; unknown: boolean }) {
  const ar = lang === "ar";
  return (
    <fieldset className="ratingFacet">
      <legend>{ar ? "التقييمات" : "Ratings"}</legend>
      {[0, ...ratingLevels].map((level) => {
        const count = list.filter((p) => p.rating >= level).length;
        const value = level ? String(level) : "";
        const title = level
          ? value + (ar ? " فأعلى" : " & up")
          : ar
            ? "كل التقييمات"
            : "All ratings";
        return (
          <label key={level}>
            <input
              type="radio"
              name="rating"
              value={value}
              defaultChecked={unknown ? !level : initial === value}
              aria-invalid={!level && unknown}
              aria-describedby={!level && unknown ? "filter-error" : undefined}
            />
            <span className="ratingName">{title}</span>
            {level > 0 && (
              <span
                aria-hidden="true"
                className="stars"
                dir="ltr"
                style={{ backgroundSize: level * 20 + "% 100%" }}
              >
                ★★★★★
              </span>
            )}
            <span className="facetCount">{count}</span>
          </label>
        );
      })}
    </fieldset>
  );
}

export function AppliedFilters({
  lang,
  params,
  products,
}: {
  lang: Locale;
  params: URLSearchParams;
  products: Product[];
}) {
  const {categories,stores} = visibleLabels(products);
  const ar = lang === "ar";
  const { min, max } = priceRange(params);
  const filters = [
    [
      "category",
      categories.find((c) => c.slug === params.get("category"))?.[lang],
    ],
    ["brand", selectedBrand(products, params.get("brand") ?? "")],
    [
      "rating",
      params.get("rating") && params.get("rating") + (ar ? " فأعلى" : " & up"),
    ],
    ["store", stores.find((s) => s.slug === params.get("store"))?.[lang]],
    ["min", min !== undefined && (ar ? "من " : "From ") + money(min, lang)],
    ["max", max !== undefined && (ar ? "حتى " : "Up to ") + money(max, lang)],
  ] as const;
  if (!filters.some(([, label]) => label)) return null;
  return (
    <div
      className="appliedFilters"
      role="group"
      aria-label={ar ? "الفلاتر المطبقة" : "Applied filters"}
    >
      {filters.map(([key, label]) => {
        if (!label) return null;
        const rest = new URLSearchParams(params);
        rest.delete(key);
        return (
          <a
            key={key}
            id={"remove-" + key}
            href={"?" + (rest.toString() || "shop=1")}
            aria-label={(ar ? "إزالة فلتر " : "Remove filter ") + label}
          >
            <bdi>{label}</bdi>
            <X size={16} aria-hidden="true" />
          </a>
        );
      })}
    </div>
  );
}
