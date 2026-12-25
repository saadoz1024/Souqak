import type { Metadata } from "next";
import { NoticeSettings } from "../../../../../components/store/settings-notices";
import { StaffNotice } from "../../../../../components/store/staff";
import { readSettings } from "../../../../../lib/server/notifications";
import { locale, openVendorPage } from "../../open-page";

export const dynamic = "force-dynamic";
const title = { ar: "الإشعارات", en: "Notifications" }, path = "/vendor/settings/notifications";

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Notifications" : "سوقك | الإشعارات" };
}

/** Which notices reach this person, and how. */
export default async function NotificationSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { store } = await searchParams, asked = typeof store === "string" ? store : "";
  const opened = await openVendorPage({ current: "settings/notifications", title, path, here: path + (asked ? "?store=" + encodeURIComponent(asked) : ""), asked });
  if (!("frame" in opened)) return opened.page;
  const { lang, member, frame } = opened, settings = await readSettings(member);
  if (!settings.ok) return frame(<StaffNotice lang={lang} kind={settings.code === "denied" ? "denied" : "failed"} title={title} />);
  return frame(<NoticeSettings key={member.accountId} lang={lang} account={member.accountId} first={settings.value} />);
}
