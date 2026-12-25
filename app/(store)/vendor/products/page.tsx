import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Dashboard, type HeaderData } from "../../../../components/store/dashboard";
import { Notice, Products, StoreChoice } from "../../../../components/store/products";
import { publicSnapshot } from "../../../../lib/dashboard-server";
import { visibleLabels } from "../../../../lib/labels";
import { listProducts } from "../../../../lib/server/products";
import { app } from "../../../../lib/server/request";
import { shopVisitor } from "../../../../lib/visitor";
import { listAddress, readAddress } from "../../../../lib/vendor-products";

export const dynamic = "force-dynamic";

const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Products" : "سوقك | المنتجات" };
}

/** V056. The store stands in the address, so that a person with two stores can keep both open. */
export default async function ProductsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(name, value);
  const asked = params.get("store") ?? "";
  const address = readAddress(params);
  const here = asked ? listAddress(asked, address, { page: address.page }) : "/vendor/products";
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
    return frame("out", <Notice lang={lang} kind="failed" />);
  }
  if (!running) return frame("closed", <Notice lang={lang} kind="closed" />);
  if (!businesses) {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }

  const mine = businesses.filter(({ permissions }) => permissions.includes("vendor.catalog.read"));
  if (!asked && mine.length === 1) redirect(listAddress(mine[0]!.id, address, { page: address.page }));
  if (!asked && mine.length) return frame("in", <StoreChoice lang={lang} stores={mine.map(({ id, name }) => ({ id, name }))} />);
  const business = mine.find(({ id }) => id === asked);
  if (!business) return frame("in", <Notice lang={lang} kind="denied" />);

  const actor = await running.who.member(sent, business.id).catch(() => null);
  const listed = actor && await listProducts(actor, address);
  if (!listed?.ok) {
    // The stock filter needs a right of its own. Without it the list opens unfiltered.
    if (listed?.code === "denied" && address.stock) redirect(listAddress(business.id, address, { stock: "" }));
    return frame("in", <Notice lang={lang} kind={listed?.code === "denied" ? "denied" : "failed"} />);
  }
  let list = listed.value;
  // Nothing is left of the last page: show the one before. A redirect would lose the message about what was just saved.
  for (let pages; list.page > (pages = Math.max(1, Math.ceil(list.total / list.size)));) {
    address.page = String(pages);
    const before = await listProducts(actor!, address);
    if (!before.ok) return frame("in", <Notice lang={lang} kind={before.code === "denied" ? "denied" : "failed"} />);
    list = before.value;
  }

  // `pictureId` is the first picture that the virus scan let through. The store's own people open it with ?as=, a draft's too.
  return frame("in", <Products lang={lang} owner={actor!.accountId} store={business.id} storeName={business.name} open={business.active} address={address} list={list}
    pictures={Object.fromEntries(list.items.map(({ id, pictureId }) => [id, pictureId && `/api/files/${pictureId}?as=${business.id}`]))}
    rights={{ write: business.permissions.includes("vendor.catalog.write"), publish: business.permissions.includes("vendor.catalog.publish"), delete: business.permissions.includes("vendor.catalog.archive"),
      orders: business.permissions.includes("vendor.order.read"), figures: business.permissions.includes("vendor.report.read") }} />);
}
