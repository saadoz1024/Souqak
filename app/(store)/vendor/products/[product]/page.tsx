import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Dashboard, type HeaderData } from "../../../../../components/store/dashboard";
import { ProductForm, ProductGone, type Terms } from "../../../../../components/store/product-form";
import { Notice } from "../../../../../components/store/products";
import { publicSnapshot } from "../../../../../lib/dashboard-server";
import { visibleLabels } from "../../../../../lib/labels";
import { pathName, termName, type Details, type Stored } from "../../../../../lib/product-form";
import type { Actor } from "../../../../../lib/server/catalog-input";
import { readOptions } from "../../../../../lib/server/product-options";
import { readProduct } from "../../../../../lib/server/products";
import { app } from "../../../../../lib/server/request";
import { listTerms, type Term } from "../../../../../lib/server/taxonomy";
import { shopVisitor } from "../../../../../lib/visitor";

export const dynamic = "force-dynamic";

const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;
const titles = { new: { ar: "إضافة منتج جديد", en: "Add a new product" }, edit: { ar: "تعديل المنتج", en: "Edit product" } };

type Props = { params: Promise<{ product: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [lang, { product }] = [await locale(), await params];
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + titles[product === "new" ? "new" : "edit"][lang] };
}

/** Every term of one kind. The server gives at most 200 at a time. Null: they could not be read. */
async function termsOf(actor: Actor, kind: "category" | "brand" | "attribute"): Promise<Term[] | null> {
  const found: Term[] = [];
  for (let page = 1; ; page++) {
    const answer = await listTerms(actor, { kind, page: String(page), size: "200" });
    if (!answer.ok) return null;
    found.push(...answer.value.items);
    if (!answer.value.items.length || found.length >= answer.value.total) return found;
  }
}

/** V057 to V062, for a product that is there and, with the address "new", for one that is not. */
export default async function ProductPage({ params, searchParams }: Props) {
  const [{ product }, { store: given }] = await Promise.all([params, searchParams]);
  const asked = typeof given === "string" ? given : "", isNew = product === "new";
  const address = (store: string) => `/vendor/products/${encodeURIComponent(product)}` + (store && "?" + new URLSearchParams({ store }));
  const here = address(asked), title = titles[isNew ? "new" : "edit"];
  const [lang, sent] = [await locale(), await headers()];

  // The search box and the basket in the header need the shop's public list. Without it the page still works.
  const shop = publicSnapshot(sent).then(snapshot => snapshot.query(new URLSearchParams()).items).catch(() => null);
  const frame = async (visitor: HeaderData["visitor"], content: React.ReactNode) => {
    const [products, { person, basket }] = await Promise.all([shop, visitor === "in" ? shopVisitor(sent) : { person: null, basket: null }]);
    return (
      <Dashboard lang={lang} current="products"
        header={{ products, categories: visibleLabels(products ?? []).categories, visitor, owner: person?.accountId ?? null, first: basket, here }}>{content}</Dashboard>
    );
  };

  let running, businesses;
  try {
    running = await app();
    businesses = await running?.who.businesses(sent);
  } catch {
    return frame("out", <Notice lang={lang} kind="failed" title={title} />);
  }
  if (!running) return frame("closed", <Notice lang={lang} kind="closed" title={title} />);
  if (!businesses) {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }

  const mine = businesses.filter(({ permissions }) => permissions.includes("vendor.catalog.read"));
  // The list asks a person with several stores which one is meant.
  if (!asked && mine.length) redirect(mine.length === 1 ? address(mine[0]!.id) : "/vendor/products");
  const business = mine.find(({ id }) => id === asked);
  if (!business) return frame("in", <Notice lang={lang} kind="denied" title={title} />);
  const has = (permission: string) => business.permissions.includes(permission);
  if (!has("vendor.catalog.write")) return frame("in", <ProductGone lang={lang} store={business.id} why="denied" />);

  const failed = () => frame("in", <Notice lang={lang} kind="failed" title={title} />);
  const actor = await running.who.member(sent, business.id).catch(() => null);
  if (!actor) return failed();
  const [found, more, categories, brands, attributes] = await Promise.all([
    isNew ? null : readProduct(actor, product), isNew ? null : readOptions(actor, product),
    ...(["category", "brand", "attribute"] as const).map(kind => has("vendor.taxonomy.read") ? termsOf(actor, kind) : [])]);

  let stored: Stored | null = null;
  if (!isNew) {
    if (!found?.ok) return found?.code === "missing" ? frame("in", <ProductGone lang={lang} store={business.id} why="missing" />) : failed();
    if (!found.value.product) return frame("in", <ProductGone lang={lang} store={business.id} why="missing" />);
    if (found.value.product.status === "archived") return frame("in", <ProductGone lang={lang} store={business.id} why="archived" />);
    if (!more?.ok) return failed();
    // The form reads the pictures itself, because it can ask for them again.
    stored = { product: found.value.product, details: more.value.product as Details, pictures: null };
  }
  if (!categories || !brands || !attributes) return failed();
  const sorted = (terms: Term[], name: (term: Term) => string) => terms.map(term => [name(term), term] as const).sort(([one], [two]) => one.localeCompare(two, lang)).map(([, term]) => term);
  const terms: Terms | null = has("vendor.taxonomy.read")
    ? { categories: sorted(categories, term => pathName(term, lang)), brands: sorted(brands, term => termName(term, lang)), attributes: sorted(attributes, term => termName(term, lang)) } : null;

  return frame("in", <ProductForm key={product} lang={lang} owner={actor.accountId} store={business.id} stored={stored} terms={terms}
    rights={{ publish: has("vendor.catalog.publish"), stock: has("vendor.stock.write"), terms: has("vendor.taxonomy.write") }} />);
}
