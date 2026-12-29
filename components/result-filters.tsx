import { useId, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import type { Locale, Product } from "../lib/catalog";
import { selectedBrand, visibleLabels } from "../lib/labels";
import {
  discountLimits,
  matchesDiscount,
  priceRange,
  ratingLevels,
  selectedDiscount,
  type Discount,
} from "../lib/filters";
import { selectedSpecs, type SpecFilters } from "../lib/spec-filters";
import { money } from "./basket";
import { priceDistribution } from "./price-distribution";
import styles from "./spec-filter.module.css";

type ResultsProps = { lang: Locale; list: Product[] };

export function PriceChart({
  prices,
  selected,
  start,
  end,
  lang,
}: {
  prices: number[];
  selected: number[];
  start: number;
  end: number;
  lang: Locale;
}) {
  const buckets = priceDistribution(prices, start, end);
  const active = priceDistribution(selected, start, end);
  const peak = Math.max(...buckets.map((b) => b.count));
  const title = lang === "ar" ? "توزيع الأسعار" : "Price distribution";
  const first = Math.min(...selected);
  const last = Math.max(...selected);
  const summary =
    first === last
      ? money(first, lang)
      : money(first, lang) + " – " + money(last, lang);
  const labels = active.map(({ from, to, count }) => {
    if (!count) return "";
    const low = Math.max(from, first),
      high = Math.min(to, last);
    return (
      money(low, lang) +
      (low === high ? "" : " – " + money(high, lang)) +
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
        " · " +
        labels.filter(Boolean).join(lang === "ar" ? "، " : ", ")
      }
    >
      <div className="priceBars" dir="ltr">
        {buckets.map(({ from, count }, i) => (
          <span
            key={from}
            className={active[i].count ? "" : "outside"}
            title={labels[i]}
            style={{ height: (100 * count) / peak + "%" }}
          >
            {count > 0 && (
              <span style={{ height: (100 * active[i].count) / count + "%" }} />
            )}
          </span>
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
  const field = useRef<HTMLInputElement>(null);
  const options = useRef<HTMLDivElement>(null);
  const choices = [
    {
      name: "",
      label: ar ? "كل العلامات" : "All brands",
      count: null,
      disabled: false,
    },
    ...(missing
      ? [
          {
            name: brand,
            label: unknown ? (ar ? "غير متاح" : "Unavailable") : brand,
            count: unknown ? null : 0,
            disabled: unknown,
          },
        ]
      : []),
    ...visible.map(([name, count]) => ({
      name,
      label: name,
      count,
      disabled: false,
    })),
  ];
  const selected = choices.findIndex((item) => item.name === brand);
  function select(index: number) {
    const option = choices[index];
    if (!option || option.disabled) return;
    setBrand(option.name);
    options.current?.focus({ preventScroll: true });
    options.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }
  const firstMatch = choices.findIndex(
    (item) =>
      item.name &&
      !item.disabled &&
      item.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <fieldset className="brandFacet">
      <legend>{title}</legend>
      <div className="brandSearch">
        <Search size={17} aria-hidden="true" />
        <input
          type="search"
          aria-label={hint}
          ref={field}
          aria-controls="brand-options"
          aria-invalid={unknown && brand === initial}
          aria-describedby={
            unknown && brand === initial ? "filter-error" : undefined
          }
          placeholder={hint}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" ||
              e.key === "ArrowDown" ||
              e.key === "ArrowUp"
            ) {
              e.preventDefault();
              if (e.key === "ArrowUp") select(choices.length - 1);
              else if (firstMatch > 0) select(firstMatch);
              else options.current?.focus();
            }
          }}
        />
      </div>
      <select
        id="brand-list"
        name="brand"
        hidden
        value={brand}
        onChange={(e) => setBrand(e.target.value)}
      >
        {choices.map((item) => (
          <option key={item.name} value={item.name} disabled={item.disabled}>
            {item.label}
            {item.count === null ? "" : " (" + item.count + ")"}
          </option>
        ))}
      </select>
      <div
        role="listbox"
        id="brand-options"
        aria-label={title}
        ref={options}
        tabIndex={0}
        aria-activedescendant={
          selected >= 0 ? "brand-option-" + selected : undefined
        }
        onKeyDown={(e) => {
          const direction =
            e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
          if (direction) {
            e.preventDefault();
            let next = selected + direction;
            while (choices[next]?.disabled) next += direction;
            select(next);
          } else if (e.key === "Home" || e.key === "End") {
            e.preventDefault();
            select(e.key === "Home" ? 0 : choices.length - 1);
          } else if (e.key === "Escape") {
            e.preventDefault();
            field.current?.focus();
          } else if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            select(selected);
          }
        }}
      >
        {choices.map((item, index) => (
          <div
            key={item.name}
            role="option"
            id={"brand-option-" + index}
            data-brand={item.name}
            aria-selected={item.name === brand}
            aria-disabled={item.disabled}
            onClick={() => select(index)}
          >
            <span className="brandIndicator" aria-hidden="true">
              {item.name === brand && <Check size={13} strokeWidth={3} />}
            </span>
            <bdi>{item.label}</bdi>{" "}
            {item.count !== null && (
              <span className="facetCount">({item.count})</span>
            )}
          </div>
        ))}
      </div>
      {search && firstMatch < 0 && (
        <p role="status">{ar ? "لا توجد علامة مطابقة" : "No matching brand"}</p>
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

function discountLabel(value: Discount, ar: boolean) {
  if (value === "") return ar ? "كل المنتجات" : "All products";
  if (value === "any") return ar ? "أي خصم" : "Any discount";
  return (ar ? "حتى " : "Up to ") + value + "%";
}

export function DiscountFilter({
  lang,
  list,
  initial,
}: ResultsProps & { initial: Discount | null }) {
  const ar = lang === "ar";
  return (
    <fieldset className="ratingFacet">
      <legend>{ar ? "الخصم" : "Discount"}</legend>
      {(["", "any", ...discountLimits] as const).map((value) => (
        <label key={value}>
          <input
            type="radio"
            name="discount"
            value={value}
            defaultChecked={(initial ?? "") === value}
            aria-invalid={initial === null && value === ""}
            aria-describedby={
              initial === null && value === "" ? "filter-error" : undefined
            }
          />
          <span>
            {value && value !== "any" ? (
              <>
                {ar ? "حتى " : "Up to "}
                <bdi dir="ltr">{value}%</bdi>
              </>
            ) : discountLabel(value, ar)}
          </span>
          <span className="facetCount">
            {list.filter((p) => matchesDiscount(p, value)).length}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export function SpecFilter({
  lang,
  groups,
  chosen,
}: {
  lang: Locale;
  groups: SpecFilters["groups"];
  chosen: string[];
}) {
  const id = useId();
  const [search, setSearch] = useState("");
  // Only the groups that the person opened or closed. The others follow the rule below.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const ar = lang === "ar";
  const title = ar ? "مواصفات المنتج" : "Product specifications";
  const hint = ar ? "ابحث عن الفلتر" : "Search filters";
  const wanted = search.trim().toLowerCase();
  const listed = new Set(
    groups.flatMap(({ slug, values }) => values.map(({ value }) => slug + ":" + value)),
  );
  const found = groups.map((group) => {
    const named = (ar ? group.nameAr : group.nameEn).toLowerCase().includes(wanted);
    return group.values.map(
      ({ nameAr, nameEn }) => named || (ar ? nameAr : nameEn).toLowerCase().includes(wanted),
    );
  });
  return (
    <>
      {/* A choice that cannot be shown now still belongs to the search. */}
      {chosen.filter((pair) => !listed.has(pair)).map((pair) => (
        <input type="hidden" key={pair} name="spec" value={pair} />
      ))}
      {groups.length > 0 && (
        <section className={styles.specs} aria-labelledby={id}>
          <h3 id={id}>{title}</h3>
          <div className={styles.search}>
            <Search size={16} strokeWidth={2} aria-hidden="true" />
            <input
              type="search"
              aria-label={hint}
              placeholder={hint}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setToggled({});
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.preventDefault();
              }}
            />
          </div>
          {groups.map((group, index) => {
            // The first group starts open, and so does one that holds a choice or a search result.
            const expanded = toggled[group.slug] ?? (wanted !== "" || index === 0 ||
              group.values.some(({ value }) => chosen.includes(group.slug + ":" + value)));
            const valuesId = id + "-" + group.slug;
            return (
              // Hidden, not removed: a tick that is not applied yet has to survive the search.
              <fieldset
                key={group.slug}
                className={styles.group}
                data-spec={group.slug}
                hidden={!found[index].includes(true)}
              >
                <legend>
                  <button
                    type="button"
                    className={styles.toggle}
                    aria-expanded={expanded}
                    aria-controls={valuesId}
                    onClick={() => setToggled({ ...toggled, [group.slug]: !expanded })}
                  >
                    {ar ? group.nameAr : group.nameEn}
                    <ChevronDown size={20} strokeWidth={1.8} aria-hidden="true" />
                  </button>
                </legend>
                <div id={valuesId} className={styles.values} hidden={!expanded}>
                  {group.values.map(({ value, nameAr, nameEn, count }, position) => {
                    const pair = group.slug + ":" + value;
                    return (
                      <label key={value} className={styles.value} hidden={!found[index][position]}>
                        <input
                          type="checkbox"
                          name="spec"
                          value={pair}
                          defaultChecked={chosen.includes(pair)}
                        />
                        <bdi>{ar ? nameAr : nameEn}</bdi>
                        <span className="facetCount">{count}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            );
          })}
          <p role="status">
            {!found.flat().includes(true) && (ar ? "لا توجد مواصفة مطابقة" : "No matching specification")}
          </p>
        </section>
      )}
    </>
  );
}

function specLabel(pair: string, { groups }: SpecFilters, ar: boolean) {
  for (const group of groups)
    for (const value of group.values)
      if (group.slug + ":" + value.value === pair)
        return ar
          ? group.nameAr + ": " + value.nameAr
          : group.nameEn + ": " + value.nameEn;
  return ar ? "غير متاح" : "Unavailable";
}

export function AppliedFilters({
  lang,
  params,
  products,
  specs,
  onClearDiscount,
}: {
  lang: Locale;
  params: URLSearchParams;
  products: Product[];
  specs?: SpecFilters;
  onClearDiscount?: (url: string) => void;
}) {
  const { categories, stores } = visibleLabels(products);
  const ar = lang === "ar";
  const { min, max } = priceRange(params);
  const discount = selectedDiscount(params);
  const filters: [
    key: string,
    label: string | false | null | undefined,
    value?: string,
  ][] = [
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
    ["discount", discount && discountLabel(discount, ar)],
    // Each specification is removed on its own.
    ...selectedSpecs(params).map((pair): [string, string | undefined, string] => [
      "spec",
      specs && specLabel(pair, specs, ar),
      pair,
    ]),
  ];
  if (!filters.some(([, label]) => label)) return null;
  return (
    <div
      className="appliedFilters"
      role="group"
      aria-label={ar ? "الفلاتر المطبقة" : "Applied filters"}
    >
      {filters.map(([key, label, value]) => {
        if (!label) return null;
        const rest = new URLSearchParams(params);
        rest.delete(key, value);
        rest.delete("page");
        const href = "?" + (rest.toString() || "shop=1");
        return (
          <a
            key={value ?? key}
            id={"remove-" + (value ?? key)}
            href={href}
            onClick={(event) => {
              if (
                key !== "discount" || !onClearDiscount ||
                event.button !== 0 || event.metaKey || event.ctrlKey ||
                event.shiftKey || event.altKey
              ) return;
              event.preventDefault();
              onClearDiscount(href);
            }}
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
