import { maySaveVendorThreshold, readVendorThreshold } from "../../../../lib/server/vendor-stock";
import { VendorLowStock } from "./vendor-low-stock";
import { VendorOtherSettings } from "./vendor-other-settings";
import { openVendorPage, vendorLang, type VendorQuery } from "./vendor-page";
import { noStockRight } from "./vendor-stock";

/** The settings of one store: from how many pieces down a product is low, and the way to the other settings. */
export async function VendorStoreSettings({ query }: { query: VendorQuery }) {
  const lang = await vendorLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const opened = await openVendorPage({ query, lang, tab: "settings", title: t("إعدادات المتجر", "Store settings"), stock: true,
    here: store => `/vendor/home?tab=settings${store && "&store=" + store}`, failure: t("تعذّر تحميل الإعدادات.", "Couldn’t load the settings.") });
  if (!opened.open) return opened.view;
  const { store, business, member, showForm, failed, denied } = opened;
  const found = await readVendorThreshold(member);
  if (!found.ok) return found.code === "denied" ? denied(noStockRight(lang)) : failed();
  // The key: another person or store never gets what was typed for this one.
  return showForm(<>
    <VendorLowStock key={member.accountId + " " + store} lang={lang} account={member.accountId} store={store} storeName={business.name[lang]}
      threshold={found.value} mayEdit={maySaveVendorThreshold(member)} />
    <VendorOtherSettings lang={lang} store={store} />
  </>);
}
