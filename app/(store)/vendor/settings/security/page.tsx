import type { Metadata } from "next";
import { headers } from "next/headers";
import { SecuritySettings } from "../../../../../components/store/settings-security";
import { StaffNotice } from "../../../../../components/store/staff";
import { leastPassword } from "../../../../../lib/server/auth";
import { accounts } from "../../../../../lib/server/request";
import { locale, openVendorPage } from "../../open-page";

export const dynamic = "force-dynamic";
const title = { ar: "الأمان", en: "Security" }, path = "/vendor/settings/security";

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Security" : "سوقك | الأمان" };
}

/** The security of the person's own account. */
export default async function SecurityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { store } = await searchParams, asked = typeof store === "string" ? store : "";
  const opened = await openVendorPage({ current: "settings/security", title, path, here: path + (asked ? "?store=" + encodeURIComponent(asked) : ""), asked });
  if (!("frame" in opened)) return opened.page;
  const { lang, member, business, frame } = opened, parts = await accounts().catch(() => null), session = parts?.cookie.read(await headers());
  const security = parts && session ? await parts.security.page(member, session).catch(() => null) : null;
  if (!security?.ok) return frame(<StaffNotice lang={lang} kind={security?.code === "denied" ? "denied" : "failed"} title={title} />);
  return frame(<SecuritySettings key={member.accountId} lang={lang} account={member.accountId} least={leastPassword()} first={security.value}
    notices={"/vendor/settings/notifications?store=" + encodeURIComponent(business.id)} />);
}
