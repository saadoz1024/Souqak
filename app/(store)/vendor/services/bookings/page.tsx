import { Bookings, bookingsTitle } from "../../../../../components/store/bookings";
import { listBookings } from "../../../../../lib/server/bookings";
import { bookingsPage, readAsked } from "../../../../../lib/services";
import { reason, servicesFrame, servicesMetadata, type Search } from "../frame";

export const dynamic = "force-dynamic";
export const generateMetadata = () => servicesMetadata(bookingsTitle);

/** What a store asked for. While booking is closed the server gives nothing, and the page says that it is not open. */
export default async function BookingsPage({ searchParams }: { searchParams: Search }) {
  const { page } = readAsked(await searchParams);
  return servicesFrame({ title: bookingsTitle, here: store => bookingsPage(store, page) }, searchParams, async ({ lang, store, member }) => {
    const found = await listBookings(member, { page: String(page) });
    return found.ok ? <Bookings lang={lang} store={store} found={found.value} /> : reason(found.code);
  });
}
