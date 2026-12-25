import { Provider, type Booking } from "../../../../../../components/store/provider";
import { freeDays, readMonth } from "../../../../../../lib/bookings";
import { modelTimes } from "../../../../../../lib/server/bookings";
import { readService } from "../../../../../../lib/server/services";
import { isKind, kindWords, providerPage, servicesPage, servicesTitle } from "../../../../../../lib/services";
import { reason, servicesFrame, servicesMetadata, type Search } from "../../frame";

export const dynamic = "force-dynamic";
type Asked = { params: Promise<{ kind: string; provider: string }>; searchParams: Search };

/** The name stays out of the title: who is listed is only for those who may see it. */
export async function generateMetadata({ params }: Asked) {
  const { kind } = await params;
  return servicesMetadata(isKind(kind) ? kindWords[kind].one : servicesTitle);
}

/** One of them. The people are asked for first: without the services there are no times either. */
export default async function ProviderPage({ params, searchParams }: Asked) {
  const { kind, provider: id } = await params, { month: wished } = await searchParams;
  if (!isKind(kind)) return servicesFrame({ title: servicesTitle, here: servicesPage }, searchParams, async () => "missing");
  const month = readMonth(wished);
  return servicesFrame({ title: kindWords[kind].one, here: store => providerPage(store, kind, id, wished === month ? month : "") }, searchParams, async ({ lang, account, store, member, can }) => {
    const found = await readService(member, kind, id);
    if (!found.ok) return reason(found.code);
    let booking: Booking | null = null;
    if (kind === "model") {
      const times = await modelTimes(member, id, month);
      booking = times.ok ? { month, days: freeDays(times.value.days) } : reason(times.code) === "off" ? "off" : "failed";
    }
    return <Provider lang={lang} account={account} store={store} provider={found.value} booking={booking}
      canAsk={can("vendor.booking.request")} canRead={can("vendor.booking.read")} />;
  });
}
