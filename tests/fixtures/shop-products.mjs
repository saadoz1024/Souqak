// Puts the sample products of lib/data.ts into a store, so that shop pages have more than the test products.
import { entries } from "../../lib/data.ts";

/** `as` comes from openTestPeople. Answers how many of them everybody can see. */
export async function addShopProducts(as, store = "test-one") {
  const products = entries.filter(entry => entry.published && entry.activeStore);
  for (const p of products)
    await as(null, "INSERT INTO souqak.products VALUES ($1,$12,$1,true,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,1)",
      [p.slug, p.name.ar, p.name.en, p.description.ar, p.description.en, p.category, p.brand,
        p.priceHalalas, p.originalHalalas, p.rating, p.store, store]);
  return products.length;
}
