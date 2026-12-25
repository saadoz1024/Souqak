// The settings of a supplier, a factory and an investor below their own frame. The first tab is the public profile, or for an investor
// their own details. The notices and the security belong to the person's account.
import { headers } from "next/headers";
import { BusinessNotices } from "../../components/store/business-notices";
import { BusinessSettings, SettingsTabs, type SettingsTab } from "../../components/store/business-settings";
import { InvestorSettings } from "../../components/store/investor-settings";
import { SecuritySettings } from "../../components/store/settings-security";
import type { Party } from "../../lib/business-settings";
import type { Locale } from "../../lib/catalog";
import { leastPassword } from "../../lib/server/auth";
import { readProfile } from "../../lib/server/business-profile";
import { readSettings } from "../../lib/server/notifications";
import { countries, readProfile as readPerson } from "../../lib/server/profile";
import { accounts, app, type Business, type Member } from "../../lib/server/request";

/** The tab in the address. Anything unknown is the first one. */
export const settingsTab = (asked: string | null): SettingsTab => asked === "security" || asked === "notifications" ? asked : "";
export const settingsAddress = (side: Party, tab: SettingsTab) => (store: string) => {
  const query = new URLSearchParams({ ...(store && { store }), ...(tab && { tab }) }).toString();
  return `/${side}/settings` + (query && "?" + query);
};

/** What stands in the frame, or why nothing can. */
export async function businessSettings({ side, tab, lang, member, business }: {
  side: Party; tab: SettingsTab; lang: Locale; member: Member; business: Business;
}): Promise<{ content: React.ReactNode; refused?: undefined } | { content?: undefined; refused: "denied" | "failed" }> {
  const tabs = <SettingsTabs lang={lang} side={side} store={business.id} current={tab} />, account = member.accountId;
  if (tab === "security") {
    const parts = await accounts().catch(() => null), session = parts?.cookie.read(await headers());
    const security = parts && session ? await parts.security.page(member, session).catch(() => null) : null;
    if (!security?.ok) return { refused: security?.code === "denied" ? "denied" : "failed" };
    return { content: <>{tabs}<SecuritySettings key={account} lang={lang} account={account} notices={settingsAddress(side, "notifications")(business.id)} least={leastPassword()} first={security.value} /></> };
  }
  if (tab === "notifications") {
    const notices = await readSettings(member);
    if (!notices.ok) return { refused: notices.code === "denied" ? "denied" : "failed" };
    return { content: <>{tabs}<BusinessNotices key={account} lang={lang} side={side} account={account} first={notices.value} /></> };
  }
  if (side === "investor") {
    const sent = await headers(), person = await app().then(running => running?.who.person(sent)).catch(() => null);
    const read = person ? await readPerson(person).catch(() => null) : null;
    if (!read?.ok) return { refused: read?.code === "denied" ? "denied" : "failed" };
    const names = new Intl.DisplayNames([lang], { type: "region" });
    const places = countries.map(code => ({ code, name: names.of(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name, lang));
    return { content: <>{tabs}<InvestorSettings key={account} lang={lang} account={account} profile={read.value.profile} places={places} /></> };
  }
  const profile = await readProfile(member, side), may = (step: string) => business.permissions.includes(`${side}.profile.${step}`);
  if (!profile.ok) return { refused: profile.code === "denied" ? "denied" : "failed" };
  return { content: <>{tabs}<BusinessSettings key={account + business.id} lang={lang} account={account} store={business.id} storeName={business.name} side={side} profile={profile.value} rights={{ write: may("write"), list: may("list") }} /></> };
}
