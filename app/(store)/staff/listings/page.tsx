import { Failed } from "../../../../components/store/staff-parts";
import { Listings, ListingsUnseen } from "../../../../components/store/staff-listings";
import list from "../../../../components/store/staff-applications.module.css";
import { staffPermits } from "../../../../lib/membership";
import { listWaiting } from "../../../../lib/server/listings";
import { listingsAtOnce, staffPlaces, type ListingPage } from "../../../../lib/staff-pages";
import { openStaffPage, staffTitle } from "../open-page";

export const dynamic = "force-dynamic";
const { name, href } = staffPlaces.listings;
export const generateMetadata = () => staffTitle(name);

/** The products that wait for approval, the longest waiting first, and the switch that makes products wait. */
export default function ListingsPage() {
  return openStaffPage("listings", href, async (staff, lang) => {
    // The server tells neither the list nor the state of the switch to somebody who may only turn it.
    if (!staffPermits(staff.granted, "staff.listing.review")) return <ListingsUnseen lang={lang} />;
    const found = await listWaiting(staff);
    if (!found.ok) return <section className={list.list}><Failed lang={lang} /></section>;
    const first = found.value as unknown as ListingPage, last = first.products.at(-1);
    const beyond = first.products.length === listingsAtOnce ? await listWaiting(staff, last!.id) : null;
    return <Listings lang={lang} first={first} more={!!beyond?.ok && beyond.value.products.length > 0} account={staff.accountId}
      maySwitch={staffPermits(staff.granted, "staff.listing.manage")} now={new Date().toISOString()} />;
  });
}
