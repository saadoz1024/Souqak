// What the two pages of "My website" need: who is asking, for which store, and its draft. Server only.
import type { Text } from "../catalog.ts";
import { limits } from "../site-blocks.ts";
import { permits } from "../membership.ts";
import { productPicture } from "../product-picture.ts";
import type { Draft, Site } from "../site-editor.ts";
import { listProducts, readProduct, type Product } from "./products.ts";
import { app, type Business, type Member, type Who } from "./request.ts";
import { refuse as refuseRequest, send } from "./route.ts";
import { isId, receive } from "./settings-shared.ts";
import { readSitePage } from "./site.ts";
import { readPage } from "./store-settings.ts";

export type SiteProduct = { id: string; name: Text; priceMinor: number; originalMinor: number; picture: string | null; category: string; published: boolean };
/** What the editor knows of the store's products. `total` counts the published ones; `list` may hold fewer. */
export type SiteProducts = { state: "ok" | "denied" | "failed"; total: number; list: SiteProduct[]; categories: string[] };
export type SiteScreen =
  | { kind: "closed" | "failed" | "denied" | "signed_out" }
  /** No store that Souqak has approved and that is open. The builder starts only after that (owner, 23 December 2026). */
  | { kind: "unapproved" }
  | { kind: "choose"; stores: { id: string; name: Text }[] }
  | { kind: "open"; owner: string; store: string; name: Text; draft: Draft; /** Whether shoppers see anything of the store. */ open: boolean; mayEdit: boolean; mayPublish: boolean; products: SiteProducts };

const card = ({ id, slug, nameAr, nameEn, priceMinor, originalPriceMinor, category, status }: Omit<Product, "descriptionAr" | "descriptionEn">): SiteProduct =>
  ({ id, name: { ar: nameAr, en: nameEn }, priceMinor, originalMinor: originalPriceMinor, picture: productPicture(slug), category, published: status === "published" });

/** The newest hundred published products. The editor asks for others by name or by id. */
async function productsFor(member: Member): Promise<SiteProducts> {
  const found = await listProducts(member, { status: "published", size: "100" });
  if (!found.ok) return { state: found.code === "denied" ? "denied" : "failed", total: 0, list: [], categories: [] };
  const { items, total, categories } = found.value, list = items.map(card);
  // While all of them are here, only the categories that shoppers find something in.
  return { state: "ok", total, list, categories: total > items.length ? categories : [...new Set(list.map(({ category }) => category))] };
}

/** GET /api/vendor/site-products/{store}?search= finds published products by name. With ?id=&id= it answers those products
 * whatever their state; one that is missing in the answer no longer exists. */
export const createSiteProducts = (resolve: Who["member"], origin: string) => (request: Request, store: string): Promise<Response> =>
  receive(request, origin, ["GET"], async () => isId(store) ? resolve(request.headers, store) : null, async member => {
    if (member.merchantId !== store) return refuseRequest(403, "denied");
    const asked = new URL(request.url).searchParams, ids = [...new Set(asked.getAll("id"))];
    if (ids.length > limits.products) return refuseRequest(400, "invalid");
    if (ids.length) {
      const list: SiteProduct[] = [];
      for (const id of ids) {
        const one = await readProduct(member, id);
        if (one.ok) { if (one.value.product) list.push(card(one.value.product)); }
        else if (one.code !== "missing") return send(one);
      }
      return send({ ok: true, value: { total: list.length, list } });
    }
    const found = await listProducts(member, { status: "published", size: "30", search: asked.get("search") ?? "" });
    return send(found.ok ? { ok: true, value: { total: found.value.total, list: found.value.items.map(card) } } : found);
  });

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
  const [site, page] = await Promise.all([readSitePage(member, "home"), readPage(member)]);
  if (!site.ok) return { kind: site.code === "denied" ? "denied" : "failed" };
  const named = (page.ok ? (page.value.page as { profile?: { name?: Partial<Text> } } | null)?.profile?.name : null) ?? {};
  const { revision, data, savedAt, live, open } = site.value as unknown as Site;
  const may = (right: string) => permits({ userId: member.accountId, merchantId: member.merchantId }, member.memberships, right, member.merchantId);
  return {
    kind: "open", owner: member.accountId, store: business.id, draft: { revision, data, savedAt, live }, open,
    name: { ar: named.ar || business.name.ar, en: named.en || business.name.en },
    mayEdit: may("vendor.store.write"), mayPublish: may("vendor.store.publish"),
    // Without the right to see products the page still opens, and the editor says why it shows none.
    products: await productsFor(member),
  };
}
