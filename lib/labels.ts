import { searchProducts, type Product } from "./catalog.ts";

export function selectedBrand(products: Product[], value: string) {
  if (!value.trim()) return undefined;
  return searchProducts(products, { brand: value })[0]?.brand;
}

function label(slug: string, ar: string, en: string) {
  return { slug, ar, en };
}
export const categories = [
  label("snacks", "الحلويات والتسالي", "Sweets & snacks"),
  label("dairy", "الألبان", "Dairy"),
  label("frozen", "أطعمة مجمدة", "Frozen foods"),
  label("produce", "فواكه وخضروات", "Fresh produce"),
  label("electronics", "إلكترونيات", "Electronics"),
  label("baby", "رعاية الطفل", "Baby care"),
  label("home", "الرعاية المنزلية", "Home care"),
  label("fashion", "الأزياء", "Fashion"),
  label("beauty", "العناية والعطور", "Beauty & fragrance"),
  label("pets", "العناية بالحيوانات الأليفة", "Pet care"),
  label("furniture", "الأثاث", "Furniture"),
];
export const stores = [
  label("apple", "متجر آبل", "Apple Store"),
  label("market", "سوق واو", "Wow Market"),
  label("living", "ركن المفروشات", "Living Corner"),
  label("bags", "متجر جيلان", "Jilan Store"),
];

// Featured home tiles stay editorial. Search facets come from the complete
// public projection for this browser, never from drafts or already filtered rows.
export function visibleLabels(products: Product[]) {
  const categoryKeys = new Set(products.map((p) => p.category));
  const storeKeys = new Set(products.map((p) => p.store));
  return {
    categories: [
      ...categories,
      label("kitchen", "أدوات المطبخ", "Kitchenware"),
    ].filter((c) => categoryKeys.has(c.slug)),
    stores: [...stores, label("clay-house", "دار الخزف", "Clay House")].filter(
      (s) => storeKeys.has(s.slug),
    ),
  };
}
