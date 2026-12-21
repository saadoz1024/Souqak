"use client";

import { useState } from "react";
import { Cart } from "../../../components/basket";
import type { Locale, Product } from "../../../lib/catalog";

export function LocalCart({ lang, quantities, products, revision, scope }: {
  lang: Locale;
  quantities: Record<string, number>;
  products: Product[];
  revision: string | null;
  scope: string;
}) {
  const [excluded, setExcluded] = useState(new Set<string>());
  function selectLines(slugs: string[], selected: boolean) {
    setExcluded(previous => {
      const next = new Set(previous);
      for (const slug of slugs) {
        if (selected) next.delete(slug);
        else next.add(slug);
      }
      return next;
    });
  }
  return (
    <Cart lang={lang} products={products}
      basket={{ items: quantities, excluded, selectLines, loaded: true, error: false }}
      protectedEstimate={{ revision, scope }} />
  );
}
