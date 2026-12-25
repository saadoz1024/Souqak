import type { Metadata } from "next";
import { LookSettings } from "../../../../../components/store/settings-look";
import { StaffNotice } from "../../../../../components/store/staff";
import { workspaceLook } from "../../../../../lib/server/store-settings";
import type { Look } from "../../../../../lib/settings";
import { locale, openVendorPage } from "../../open-page";

export const dynamic = "force-dynamic";
const title = { ar: "المظهر", en: "Appearance" }, path = "/vendor/settings/appearance";

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Appearance" : "سوقك | المظهر" };
}

/** The dashboard as one person likes to see it. */
export default async function AppearancePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { store } = await searchParams, asked = typeof store === "string" ? store : "";
  const opened = await openVendorPage({ current: "settings/appearance", title, path, here: path + (asked ? "?store=" + encodeURIComponent(asked) : ""), asked });
  if (!("frame" in opened)) return opened.page;
  const { lang, member, business, frame } = opened, look = await workspaceLook(member);
  if (!look.ok) return frame(<StaffNotice lang={lang} kind={look.code === "denied" ? "denied" : "failed"} title={title} />);
  return frame(<LookSettings key={business.id} lang={lang} account={member.accountId} store={business.id} first={look.value as Look | null} />);
}
