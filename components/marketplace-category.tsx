"use client";

import { useCallback } from "react";
import type { Locale } from "../lib/catalog";
import { Choice } from "./choice";

export function MarketplaceCategory({ lang, categories, value, onChange, fallbackFocusId }: {
  lang: Locale;
  categories: readonly { slug: string; ar: string; en: string }[];
  value: string;
  onChange: (value: string) => void;
  fallbackFocusId?: string;
}) {
  const ar = lang === "ar";
  const all = ar ? "جميع الفئات" : "All categories";
  const label = ar ? "فئة البحث" : "Search category";
  const selection = categories.find(category => category.slug === value)?.[lang] ?? all;
  const focusSearch = useCallback((button: HTMLButtonElement) => {
    const query = button.form?.querySelector<HTMLInputElement>('input[name="q"]');
    if (query?.getClientRects().length) query.focus({ preventScroll: true });
    else if (fallbackFocusId) document.getElementById(fallbackFocusId)?.focus({ preventScroll: true });
  }, [fallbackFocusId]);
  return (
    <Choice
      name={value ? "category" : undefined}
      value={value}
      onChange={event => onChange(event.currentTarget.value)}
      aria-label={`${selection} (${label})`}
      filter={{
        initial: all,
        popupLabel: label,
        onCollapse: focusSearch,
        label: ar ? "ابحث في الفئات" : "Filter categories",
        empty: ar ? "لا توجد فئات مطابقة" : "No matching categories",
      }}
    >
      <option value="">{all}</option>
      {categories.map(item => <option key={item.slug} value={item.slug}>{item[lang]}</option>)}
    </Choice>
  );
}
