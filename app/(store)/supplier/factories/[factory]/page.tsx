import type { Metadata } from "next";
import { FactoryMissing, FactoryPage } from "../../../../../components/store/factory-page";
import { factoryAddress, factoryTitle as title } from "../../../../../lib/factories";
import { readPartner } from "../../../../../lib/server/business-profile";
import { listFavoriteFactories } from "../../../../../lib/server/lists";
import type { Member } from "../../../../../lib/server/request";
import { openSupplierPage, readQuery, supplierMetadata, type Query } from "../../open-page";

export const dynamic = "force-dynamic";
export const generateMetadata = (): Promise<Metadata> => supplierMetadata(title);

/** Whether this person keeps the factory. Null when that could not be read: then no heart is shown. */
async function kept(member: Member, id: string): Promise<boolean | null> {
  for (let page = 1; page <= 25; page++) {
    const part = await listFavoriteFactories(member, new URLSearchParams({ page: String(page), size: "20" }));
    if (!part.ok) return null;
    if (part.value.items.some(({ factory }) => factory.id === id)) return true;
    if (page * 20 >= part.value.total) return false;
  }
  return null;
}

/** S015. */
export default async function OneFactoryPage({ params, searchParams }: { params: Promise<{ factory: string }>; searchParams: Query }) {
  const { factory } = await params, asked = (await readQuery(searchParams)).get("store") ?? "";
  const to = (store: string) => store ? factoryAddress(store, factory) : `/supplier/factories/${encodeURIComponent(factory)}`;
  const door = await openSupplierPage({ current: "factories", title, path: to(""), to, asked, right: "supplier.factory.read" });
  if (!("lang" in door)) return door.page;
  const { lang, member, business, frame, notice } = door, may = (right: string) => business.permissions.includes(right);
  const [found, heart] = await Promise.all([readPartner(member, "factory", factory), may("supplier.favorite.own") ? kept(member, factory) : null]);
  // Not listed any more, or never there: the server does not say which.
  if (!found.ok && found.code === "missing") return frame(<FactoryMissing lang={lang} store={business.id} />);
  if (!found.ok) return notice(found.code === "denied" ? "denied" : "failed");
  return frame(<FactoryPage lang={lang} owner={member.accountId} store={business.id} factory={found.value} kept={heart} mayAsk={may("supplier.manufacturing.write")} />);
}
