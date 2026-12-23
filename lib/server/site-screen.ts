// What the two pages of "My website" need: who is asking, for which store, and its draft. Server only.
import type { Text } from "../catalog.ts";
import { permits } from "../membership.ts";
import { productPicture } from "../product-picture.ts";
import type { Draft } from "../site-editor.ts";
import { listProducts } from "./products.ts";
import { app, type Business } from "./request.ts";
import { readSitePage } from "./site.ts";
import { readPage } from "./store-settings.ts";

export type SiteProduct = { id: string; name: Text; priceMinor: number; originalMinor: number; picture: string | null; category: string };
export type SiteScreen =
  | { kind: "closed" | "failed" | "denied" | "signed_out" }
  /** No store that Souqak has approved and that is open. The builder starts only after that (owner, 23 December 2026). */
  | { kind: "unapproved" }
  | { kind: "choose"; stores: { id: string; name: Text }[] }
  | { kind: "open"; owner: string; store: string; name: Text; draft: Draft; mayEdit: boolean; products: SiteProduct[] };

/** `asked` is the store in the address. Each right is checked here and once more in the database. */
export async function siteScreen(headers: Headers, asked: string): Promise<SiteScreen> {
  let running, businesses: readonly Business[] | null | undefined;
  try {
    running = await app();
    businesses = await running?.who.businesses(headers);
  } catch {
    return { kind: "failed" };
  }
  if (!running) return { kind: "closed" };
  if (!businesses) return { kind: "signed_out" };
  if (!businesses.length) return { kind: "unapproved" };
  const mine = businesses.filter(({ permissions }) => permissions.includes("vendor.store.read"));
  if (!asked && mine.length > 1) return { kind: "choose", stores: mine.map(({ id, name }) => ({ id, name })) };
  const business = asked ? mine.find(({ id }) => id === asked) : mine[0];
  if (!business) return { kind: "denied" };
  if (!business.active) return { kind: "unapproved" };
  const member = await running.who.member(headers, business.id).catch(() => null);
  if (!member) return { kind: "failed" };
  // Without the right to see products the page still opens. Its product sections are then empty in the editor.
  const [site, page, list] = await Promise.all([readSitePage(member, "home"), readPage(member), listProducts(member, { status: "published", size: "100" })]);
  if (!site.ok) return { kind: site.code === "denied" ? "denied" : "failed" };
  const named = (page.ok ? (page.value.page as { profile?: { name?: Partial<Text> } } | null)?.profile?.name : null) ?? {};
  const { revision, data, savedAt, live } = site.value as unknown as Draft;
  return {
    kind: "open", owner: member.accountId, store: business.id, draft: { revision, data, savedAt, live },
    name: { ar: named.ar || business.name.ar, en: named.en || business.name.en },
    mayEdit: permits({ userId: member.accountId, merchantId: member.merchantId }, member.memberships, "vendor.store.write", member.merchantId),
    products: list.ok ? list.value.items.map(({ id, slug, nameAr, nameEn, priceMinor, originalPriceMinor, category }) =>
      ({ id, name: { ar: nameAr, en: nameEn }, priceMinor, originalMinor: originalPriceMinor, picture: productPicture(slug), category })) : [],
  };
}
