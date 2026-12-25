import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Factories } from "../../../../components/store/factories";
import { factoriesAddress, factoriesTitle as title, readFactories } from "../../../../lib/factories";
import { listPartners } from "../../../../lib/server/business-profile";
import { listFavoriteFactories } from "../../../../lib/server/lists";
import type { Member } from "../../../../lib/server/request";
import { openSupplierPage, readQuery, supplierMetadata, type Query } from "../open-page";

export const dynamic = "force-dynamic";
export const generateMetadata = (): Promise<Metadata> => supplierMetadata(title);

/** Every factory this person keeps. Null when that could not be read: then no heart is shown, instead of an empty one. */
async function kept(member: Member): Promise<string[] | null> {
  const ids: string[] = [];
  // 20 is the largest page this list gives.
  for (let page = 1; page <= 25; page++) {
    const part = await listFavoriteFactories(member, new URLSearchParams({ page: String(page), size: "20" }));
    if (!part.ok) return null;
    ids.push(...part.value.items.map(({ factory }) => String(factory.id)));
    if (page * 20 >= part.value.total) return ids;
  }
  return null;
}

/** S014. The store stands in the address, so that a person with two stores can keep both open. */
export default async function FactoriesPage({ searchParams }: { searchParams: Query }) {
  const params = await readQuery(searchParams), asked = params.get("store") ?? "", address = readFactories(params);
  const to = (store: string) => store ? factoriesAddress(store, address, { page: address.page }) : "/supplier/factories";
  const door = await openSupplierPage({ current: "factories", title, path: "/supplier/factories", to, asked, right: "supplier.factory.read" });
  if (!("lang" in door)) return door.page;
  const { lang, member, business, frame, notice } = door, may = (right: string) => business.permissions.includes(right);
  const [listed, hearts] = await Promise.all([listPartners(member, "factory", address), may("supplier.favorite.own") ? kept(member) : null]);
  if (!listed.ok) return notice(listed.code === "denied" ? "denied" : "failed");
  // Nothing is left of the last page, for example after a factory has left the list: show the one before.
  const pages = Math.max(1, Math.ceil(listed.value.total / listed.value.size));
  if (listed.value.page > pages) redirect(factoriesAddress(business.id, address, { page: String(pages) }));
  return frame(<Factories lang={lang} owner={member.accountId} store={business.id} address={address} list={listed.value} hearts={hearts}
    mayAsk={may("supplier.manufacturing.write")} mayRead={may("supplier.manufacturing.read")} />);
}
