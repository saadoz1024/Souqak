import type { Metadata } from "next";
import { InvestmentProfile } from "../../../../../components/store/settings";
import { StaffNotice } from "../../../../../components/store/staff";
import { readConsent } from "../../../../../lib/server/investor";
import { readSettings } from "../../../../../lib/server/store-settings";
import type { Investment } from "../../../../../lib/settings";
import { locale, openVendorPage } from "../../open-page";

export const dynamic = "force-dynamic";
const title = { ar: "الملف الاستثماري", en: "Investment profile" }, path = "/vendor/settings/investment";

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Investment profile" : "سوقك | الملف الاستثماري" };
}

/** What the store offers investors, and which of its figures they may see. Two rights, so either part may be missing. */
export default async function InvestmentProfilePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { store } = await searchParams, asked = typeof store === "string" ? store : "";
  const opened = await openVendorPage({ current: "settings/investment", title, path, here: path + (asked ? "?store=" + encodeURIComponent(asked) : ""), asked });
  if (!("frame" in opened)) return opened.page;
  const { lang, member, business, frame } = opened;
  const [offer, consent] = await Promise.all([readSettings(member, "investment"), readConsent(member)]);
  const none = (part: { ok: boolean; code?: string }) => !part.ok && part.code === "denied";
  if (none(offer) && none(consent)) return frame(<StaffNotice lang={lang} kind="denied" title={title} />);
  if ((!offer.ok && !none(offer)) || (!consent.ok && !none(consent))) return frame(<StaffNotice lang={lang} kind="failed" title={title} />);
  return frame(<InvestmentProfile key={business.id} lang={lang} account={member.accountId} store={business.id}
    offer={offer.ok ? { stored: (offer.value.rows[0] ?? null) as Investment | null } : null}
    consent={consent.ok ? consent.value : null} mayConsent={business.permissions.includes("vendor.investment.consent")} />);
}
