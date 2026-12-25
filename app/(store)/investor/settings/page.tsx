import type { Metadata } from "next";
import { Suspense } from "react";
import type { HeaderData } from "../../../../components/store/dashboard";
import { InvestorFrame, InvestorNotice } from "../../../../components/store/investor-frame";
import { businessSettings, settingsAddress, settingsTab } from "../../open-business-settings";
import { investorMetadata, locale, openInvestorPage, readQuery, type Query } from "../open-page";

export const dynamic = "force-dynamic";
const title = { ar: "الإعدادات", en: "Settings" }, path = "/investor/settings";
export const generateMetadata = (): Promise<Metadata> => investorMetadata(title);

/** The settings of an investor (picture investor-1): the person's own details, their notices and the security of their account. */
export default async function InvestorSettingsPage({ searchParams }: { searchParams: Query }) {
  const params = await readQuery(searchParams), lang = await locale(), tab = settingsTab(params.get("tab")), asked = params.get("store") ?? "", to = settingsAddress("investor", tab);
  const waiting: HeaderData = { products: null, categories: [], visitor: "closed", owner: null, first: null, here: to(asked) };
  async function Content() {
    const door = await openInvestorPage({ current: "settings", title, path, to, asked, right: "investor.store.read" });
    if (!("lang" in door)) return door.page;
    const { member, business, frame, notice } = door, settings = await businessSettings({ side: "investor", tab, lang, member, business });
    return settings.refused ? notice(settings.refused) : frame(settings.content);
  }
  return (
    <Suspense fallback={<InvestorFrame lang={lang} current="settings" header={waiting}><InvestorNotice lang={lang} kind="loading" title={title} /></InvestorFrame>}>
      <Content />
    </Suspense>
  );
}
