import type { Locale, Product, Text } from "./catalog";

export const appearances = ["living", "market"] as const;
export const themes = ["signature", "linen", "grove"] as const;
export const sections = ["welcome", "featured", "about"] as const;

export type Store = (typeof appearances)[number];
export type Theme = (typeof themes)[number];
export type Section = (typeof sections)[number];
export type Layout = {
  theme: Theme;
  heading: Text;
  sections: { id: Section; visible: boolean }[];
  products: string[];
};

export type Storefront = {
  id: Store;
  name: Text;
  about: Text;
  products: Product[];
};
export type AppearanceState = {
  revision: number;
  publishedVersion: number;
  previousVersion: number | null;
  draft: Layout;
  published: Layout;
  canPublish: boolean;
};
export type AppearanceCommand =
  | { action: "save"; revision: number; draft: Layout }
  | { action: "publish" | "restore"; revision: number };

export const sectionNames: Record<Section, Text> = {
  welcome: { ar: "الترحيب", en: "Welcome" },
  featured: { ar: "المنتجات المختارة", en: "Featured products" },
  about: { ar: "نبذة عن المتجر", en: "About the store" },
};

export function includes<T extends string>(
  options: readonly T[],
  value: unknown,
): value is T {
  return (
    typeof value === "string" && options.some((option) => option === value)
  );
}

export function appearanceHref(store: Store, lang: Locale) {
  return `/vendor/appearance?store=${store}&lang=${lang}`;
}

export function shopHref(store: Store, lang: Locale) {
  return `/store/${store}?lang=${lang}`;
}

export function direction(lang: Locale) {
  return lang === "ar" ? "rtl" : "ltr";
}
