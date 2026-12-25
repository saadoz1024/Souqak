import type { Metadata } from "next";
import { StoreSettings } from "../../../../../components/store/settings-store";
import { StaffNotice } from "../../../../../components/store/staff";
import { readPage, readSettings } from "../../../../../lib/server/store-settings";
import { mainPlace, type Location, type StorePage } from "../../../../../lib/settings";
import { locale, openVendorPage } from "../../open-page";

export const dynamic = "force-dynamic";
const title = { ar: "إعدادات المتجر", en: "Store settings" }, path = "/vendor/settings/store";

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Store details" : "سوقك | بيانات المتجر" };
}

/** The store's name, link, description and address. Whoever may not read the branches gets the page without the address. */
export default async function StoreSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { store } = await searchParams, asked = typeof store === "string" ? store : "";
  const opened = await openVendorPage({ current: "settings/store", title, path, here: path + (asked ? "?store=" + encodeURIComponent(asked) : ""), asked });
  if (!("frame" in opened)) return opened.page;
  const { lang, member, business, frame } = opened, can = (right: string) => business.permissions.includes(right);
  const [page, places] = await Promise.all([readPage(member), readSettings(member, "location")]);
  if (!page.ok || !places.ok && places.code !== "denied") return frame(<StaffNotice lang={lang} kind={[page, places].some(part => !part.ok && part.code !== "denied") ? "failed" : "denied"} title={title} />);
  const { revision, page: draft, live } = page.value as unknown as StorePage;
  return frame(<StoreSettings key={business.id} lang={lang} account={member.accountId} store={business.id}
    first={{ page: { revision, page: draft, live }, place: places.ok ? mainPlace(places.value.rows as unknown as Location[]) : null }}
    may={{ page: can("vendor.store.write"), seePlace: places.ok, place: places.ok && can("vendor.locations.write"), publish: can("vendor.store.publish") }} />);
}
