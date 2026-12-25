"use client";
import type { Locale, Product } from "../../lib/catalog";
import { pieces, storedLines } from "../../lib/shop-basket";
import type { HeaderData } from "./dashboard";
import { StoreHeader } from "./header";
import { useShopBasket } from "./shop-basket";

/** The shop header of a page that has no basket of its own. It still counts what is in the person's basket. */
export function PageHeader({ lang, header }: { lang: Locale; header: HeaderData }) {
  const { products, first, categories, visitor, here } = header;
  // The list could not be read, so the basket of this device cannot be checked against it.
  if (products) return <Counted lang={lang} header={header} products={products} />;
  return <StoreHeader lang={lang} categories={categories} visitor={visitor} here={here}
    basket={first && pieces(storedLines(first, lang))} />;
}

function Counted({ lang, header, products }: { lang: Locale; header: HeaderData; products: Product[] }) {
  const { categories, visitor, owner, first, here } = header;
  const { count, loaded } = useShopBasket({ lang, products, visitor, owner, first });
  return <StoreHeader lang={lang} categories={categories} visitor={visitor} here={here} basket={loaded ? count : null} />;
}
