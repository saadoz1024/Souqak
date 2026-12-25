import { Services } from "../../../../components/store/services";
import { isOpen } from "../../../../lib/server/access-switches";
import { servicesOverview } from "../../../../lib/server/services";
import { servicesPage, servicesTitle } from "../../../../lib/services";
import { reason, servicesFrame, servicesMetadata, type Search } from "./frame";

export const dynamic = "force-dynamic";
export const generateMetadata = () => servicesMetadata(servicesTitle);

/** The four services. Commission and the lists open and close on their own, so one can be there without the other. */
export default function ServicesPage({ searchParams }: { searchParams: Search }) {
  return servicesFrame({ title: servicesTitle, here: servicesPage }, searchParams, async ({ lang, store, member, can }) => {
    const found = await servicesOverview(member);
    const no = found.ok ? null : reason(found.code);
    if (no && no !== "off" && no !== "denied") return "failed";
    const affiliate = !can("vendor.affiliate.read") ? "denied" : isOpen("affiliates") ? "open" : "off";
    if (no === "denied" && affiliate === "denied") return "denied";
    return <Services lang={lang} store={store} lists={found.ok ? found.value : no as "off" | "denied"} affiliate={affiliate}
      booking={isOpen("booking") && can("vendor.booking.read")} />;
  });
}
