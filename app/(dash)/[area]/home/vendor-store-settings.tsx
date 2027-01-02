import { record } from "../../../../lib/server/own-records";
import { readPage } from "../../../../lib/server/store-settings";
import { maySaveVendorThreshold, readVendorThreshold } from "../../../../lib/server/vendor-stock";
import { VendorLowStock } from "./vendor-low-stock";
import { VendorOtherSettings } from "./vendor-other-settings";
import { VendorStoreDetails } from "./vendor-store-details";
import { openVendorPage, vendorLang, type VendorQuery } from "./vendor-page";
import { noStockRight } from "./vendor-stock";
import connected from "./factory-connected.module.css";
import css from "./vendor-store-details.module.css";

/** The settings of one store: from how many pieces down a product is low, and the way to the other settings. */
export async function VendorStoreSettings({ query }: { query: VendorQuery }) {
  const lang = await vendorLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const details = query.view === "details";
  const opened = await openVendorPage({
    query, lang, tab: "settings", stock: true,
    title: details ? t("بيانات المتجر", "Store details") : t("إعدادات المتجر", "Store settings"),
    extraRights: details ? ["vendor.store.read"] : [],
    contentClassName: details ? `${connected.connected} ${css.content}` : undefined,
    here: store => `/vendor/home?tab=settings${store && "&store=" + store}${details ? "&view=details" : ""}`,
    failure: details ? t("تعذّر تحميل بيانات المتجر.", "Couldn’t load store details.") : t("تعذّر تحميل الإعدادات.", "Couldn’t load the settings."),
  });
  if (!opened.open) return opened.view;
  const { store, business, member, showForm, failed, denied } = opened;
  const found = await readVendorThreshold(member);
  if (!found.ok) return found.code === "denied" ? denied(noStockRight(lang)) : failed();
  if (details) {
    const profile = await readPage(member);
    if (!profile.ok) return profile.code === "denied" ? denied() : failed();
    return showForm(<VendorStoreDetails lang={lang} store={store} name={business.name[lang]}
      draft={profile.value.page} published={record(profile.value.live)?.page} />);
  }
  // The key: another person or store never gets what was typed for this one.
  return showForm(<>
    <VendorLowStock key={member.accountId + " " + store} lang={lang} account={member.accountId} store={store} storeName={business.name[lang]}
      threshold={found.value} mayEdit={maySaveVendorThreshold(member)} />
    <VendorOtherSettings lang={lang} store={store} mayReadDetails={business.permissions.includes("vendor.store.read")} />
  </>);
}
