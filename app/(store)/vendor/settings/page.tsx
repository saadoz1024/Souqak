import type { Metadata } from "next";
import { SettingsHome } from "../../../../components/store/settings";
import { locale, openVendorPage } from "../open-page";

export const dynamic = "force-dynamic";
const title = { ar: "إعدادات المتجر", en: "Store settings" }, path = "/vendor/settings";

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Store settings" : "سوقك | إعدادات المتجر" };
}

/** Where every setting of a store begins. */
export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { store } = await searchParams, asked = typeof store === "string" ? store : "";
  const opened = await openVendorPage({ current: "settings", title, path, here: path + (asked ? "?store=" + encodeURIComponent(asked) : ""), asked });
  if (!("frame" in opened)) return opened.page;
  const { lang, business, frame } = opened;
  return frame(<SettingsHome lang={lang} store={business.id} rights={business.permissions} />);
}
