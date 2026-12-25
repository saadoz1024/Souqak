import { Affiliate } from "../../../../../components/store/affiliate";
import { readAffiliates } from "../../../../../lib/server/affiliates";
import { affiliatePage } from "../../../../../lib/services";
import { reason, servicesFrame, servicesMetadata, type Search } from "../frame";

export const dynamic = "force-dynamic";
const title = { ar: "التسويق بالعمولة", en: "Affiliate marketing" };
export const generateMetadata = () => servicesMetadata(title);

/** The commission a store offers, and a discount code. */
export default function AffiliatePage({ searchParams }: { searchParams: Search }) {
  return servicesFrame({ title, here: affiliatePage }, searchParams, async ({ lang, account, store, member, can }) => {
    const found = await readAffiliates(member);
    if (!found.ok) return reason(found.code);
    const { rate, revision, least, most } = found.value;
    return <Affiliate lang={lang} account={account} store={store} program={{ rate, revision, least, most }}
      canSave={can("vendor.affiliate.write")} canCode={can("vendor.coupon.write")} canStart={can("vendor.coupon.publish")} />;
  });
}
