import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Dashboard, type HeaderData } from "../../../../components/store/dashboard";
import { Notice } from "../../../../components/store/products";
import { SupplierStores, title, VendorSuppliers } from "../../../../components/store/vendor-suppliers";
import { publicSnapshot } from "../../../../lib/dashboard-server";
import { visibleLabels } from "../../../../lib/labels";
import { listPartners } from "../../../../lib/server/business-profile";
import { listFavoriteSuppliers } from "../../../../lib/server/lists";
import { app, type Member } from "../../../../lib/server/request";
import { listAddress, readAddress } from "../../../../lib/vendor-suppliers";
import { shopVisitor } from "../../../../lib/visitor";

export const dynamic = "force-dynamic";

const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + title[lang] };
}

/** Every supplier this person keeps. Null when that could not be read: then no heart is shown, instead of an empty one. */
async function kept(member: Member): Promise<string[] | null> {
  const ids: string[] = [];
  // 20 is the largest page this list gives.
  for (let page = 1; page <= 25; page++) {
    const part = await listFavoriteSuppliers(member, new URLSearchParams({ page: String(page), size: "20" }));
    if (!part.ok) return null;
    ids.push(...part.value.items.map(({ supplier }) => String(supplier.id)));
    if (page * 20 >= part.value.total) return ids;
  }
  return null;
}

/** V030. The store stands in the address, so that a person with two stores can keep both open. */
export default async function SuppliersPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(name, value);
  const asked = params.get("store") ?? "", address = readAddress(params);
  const here = asked ? listAddress(asked, address, { page: address.page }) : "/vendor/suppliers";
  const [lang, sent] = [await locale(), await headers()];

  // The search box and the basket in the header need the shop's public list. Without it the page still works.
  const shop = publicSnapshot(sent).then(snapshot => snapshot.query(new URLSearchParams()).items).catch(() => null);
  const frame = async (visitor: HeaderData["visitor"], content: React.ReactNode) => {
    const [products, { person, basket }] = await Promise.all([shop, visitor === "in" ? shopVisitor(sent) : { person: null, basket: null }]);
    return (
      <Dashboard lang={lang} current="suppliers"
        header={{ products, categories: visibleLabels(products ?? []).categories, visitor, owner: person?.accountId ?? null, first: basket, here }}>{content}</Dashboard>
    );
  };
  const notice = (visitor: HeaderData["visitor"], kind: "closed" | "denied" | "failed") =>
    frame(visitor, <Notice lang={lang} kind={kind} title={title} />);

  let running, businesses;
  try {
    running = await app();
    businesses = await running?.who.businesses(sent);
  } catch {
    return notice("out", "failed");
  }
  if (!running) return notice("closed", "closed");
  if (!businesses) {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }

  const mine = businesses.filter(({ permissions }) => permissions.includes("vendor.supplier.read"));
  if (!asked && mine.length === 1) redirect(listAddress(mine[0]!.id, address, { page: address.page }));
  if (!asked && mine.length) return frame("in", <SupplierStores lang={lang} stores={mine.map(({ id, name }) => ({ id, name }))} />);
  const business = mine.find(({ id }) => id === asked);
  if (!business) return notice("in", "denied");

  const member = await running.who.member(sent, business.id).catch(() => null);
  if (!member) return notice("in", "failed");
  const [listed, hearts] = await Promise.all([
    listPartners(member, "supplier", address),
    business.permissions.includes("vendor.favorite.own") ? kept(member) : null,
  ]);
  if (!listed.ok) return notice("in", listed.code === "denied" ? "denied" : "failed");
  // Nothing is left of the last page, for example after a supplier has left the list: show the one before.
  const pages = Math.max(1, Math.ceil(listed.value.total / listed.value.size));
  if (listed.value.page > pages) redirect(listAddress(business.id, address, { page: String(pages) }));

  return frame("in", <VendorSuppliers lang={lang} owner={member.accountId} store={business.id} address={address} list={listed.value}
    hearts={hearts} mayAsk={business.permissions.includes("vendor.quote.request")} />);
}
