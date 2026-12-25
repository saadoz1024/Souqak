import type { Metadata } from "next";
import { Suspense } from "react";
import type { HeaderData } from "../../../../components/store/dashboard";
import { FactoryFrame, FactoryNotice } from "../../../../components/store/factory-frame";
import { businessSettings, settingsAddress, settingsTab } from "../../open-business-settings";
import { factoryMetadata, locale, openFactoryPage, readQuery, type Query } from "../open-page";

export const dynamic = "force-dynamic";
const title = { ar: "إعدادات المصنع", en: "Factory settings" }, path = "/factory/settings";
export const generateMetadata = (): Promise<Metadata> => factoryMetadata(title);

/** Factory settings (picture factory-4): what suppliers find, the owner's yes to be found, and the security of the person's account. */
export default async function FactorySettingsPage({ searchParams }: { searchParams: Query }) {
  const params = await readQuery(searchParams), lang = await locale(), tab = settingsTab(params.get("tab")), asked = params.get("store") ?? "", to = settingsAddress("factory", tab);
  const waiting: HeaderData = { products: null, categories: [], visitor: "closed", owner: null, first: null, here: to(asked) };
  async function Content() {
    const door = await openFactoryPage({ current: "settings", title, path, to, asked, right: "factory.profile.read" });
    if (!("lang" in door)) return door.page;
    const { member, business, frame, notice } = door, settings = await businessSettings({ side: "factory", tab, lang, member, business });
    return settings.refused ? notice(settings.refused) : frame(settings.content);
  }
  return (
    <Suspense fallback={<FactoryFrame lang={lang} current="settings" header={waiting}><FactoryNotice lang={lang} kind="loading" title={title} /></FactoryFrame>}>
      <Content />
    </Suspense>
  );
}
