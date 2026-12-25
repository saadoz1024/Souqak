import type { Metadata } from "next";
import { ProfilePage } from "../../../components/store/profile-page";
import { openAccount, pageLanguage } from "../../../lib/account-page";
import { countries, readProfile } from "../../../lib/server/profile";
import { shopperTotals } from "../../../lib/server/reports";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: await pageLanguage() === "en" ? "Souqak | My account" : "سوقك | حسابي" };
}

/** W045. */
export default async function MyAccountPage() {
  const { page, person } = await openAccount("/account");
  const [profile, totals] = person
    ? await Promise.all([readProfile(person).catch(() => null), shopperTotals(person).catch(() => null)]) : [null, null];
  const names = new Intl.DisplayNames([page.lang], { type: "region" });
  const places = countries.map(code => ({ code, name: names.of(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name, page.lang));
  // `sms` becomes true with the company that sends messages (T1.3). Until then no number can be confirmed, and the page says so.
  return <ProfilePage {...page} profile={profile?.ok ? profile.value.profile : null} totals={totals?.ok ? totals.value : null} places={places} sms={false} />;
}
