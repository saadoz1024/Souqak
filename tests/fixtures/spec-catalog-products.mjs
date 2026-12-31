import { readFileSync } from "node:fs";

const imagePath = (slug) => `/design/${slug}.webp`;
export const entries = ["cup-one", "cup-two", "cup-three", "cup-four", "cup-five", "cup-red"].map((slug, index) => ({
  slug, brand: "Sample", store: "clay-house", category: "home", name: { ar: "كوب", en: "Cup" },
  description: { ar: "وصف", en: "Text" }, priceHalalas: 4500 + index * 100, originalHalalas: 5500,
  image: imagePath(slug), rating: 4.5, published: true, activeStore: true,
}));
export const restricted = [
  { ...entries[0], slug: "draft-cup", image: imagePath("draft-cup"), published: false },
  {
    ...entries[0], slug: "inactive-cup", image: imagePath("inactive-cup"),
    name: { ar: "كوب خزفي منقوش", en: "Engraved ceramic cup" }, activeStore: false,
  },
];

// The catalog validates each image URL against the product slug. All six synthetic URLs
// use the tracked cup image bytes without changing that contract.
const publicImages = new Set(entries.map(({ image }) => image));
const cup = readFileSync(new URL("../../public/design/cup.webp", import.meta.url));

export function serveSpecCatalogImage(request, response) {
  if (request.method !== "GET" || !publicImages.has(request.url)) return false;
  response.writeHead(200, { "Content-Type": "image/webp", "Content-Length": cup.length });
  response.end(cup);
  return true;
}
