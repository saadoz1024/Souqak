// The settings of a supplier and a factory below their own frame: the public profile, and the security of the person's account as a tab.
import { headers } from "next/headers";
import { BusinessSettings, SettingsTabs, type SettingsTab } from "../../components/store/business-settings";
import { SecuritySettings } from "../../components/store/settings-security";
import type { Side } from "../../lib/business-settings";
import type { Locale } from "../../lib/catalog";
import { leastPassword } from "../../lib/server/auth";
import { readProfile } from "../../lib/server/business-profile";
import { accounts, type Business, type Member } from "../../lib/server/request";

/** The tab in the address. Anything unknown is the first one. */
export const settingsTab = (asked: string | null): SettingsTab => asked === "security" ? asked : "";
export const settingsAddress = (side: Side, tab: SettingsTab) => (store: string) => {
  const query = new URLSearchParams({ ...(store && { store }), ...(tab && { tab }) }).toString();
  return `/${side}/settings` + (query && "?" + query);
};

/** What stands in the frame, or why nothing can. */
export async function businessSettings({ side, tab, lang, member, business }: {
  side: Side; tab: SettingsTab; lang: Locale; member: Member; business: Business;
}): Promise<{ content: React.ReactNode; refused?: undefined } | { content?: undefined; refused: "denied" | "failed" }> {
  const tabs = <SettingsTabs lang={lang} side={side} store={business.id} current={tab} />, account = member.accountId;
  if (tab === "security") {
    const parts = await accounts().catch(() => null), session = parts?.cookie.read(await headers());
    const security = parts && session ? await parts.security.page(member, session).catch(() => null) : null;
    if (!security?.ok) return { refused: security?.code === "denied" ? "denied" : "failed" };
    return { content: <>{tabs}<SecuritySettings key={account} lang={lang} account={account} store={business.id} least={leastPassword()} first={security.value} /></> };
  }
  const profile = await readProfile(member, side), may = (step: string) => business.permissions.includes(`${side}.profile.${step}`);
  if (!profile.ok) return { refused: profile.code === "denied" ? "denied" : "failed" };
  return { content: <>{tabs}<BusinessSettings key={account + business.id} lang={lang} account={account} store={business.id} storeName={business.name} side={side} profile={profile.value} rights={{ write: may("write"), list: may("list") }} /></> };
}
