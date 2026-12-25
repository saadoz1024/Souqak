import { Failed } from "../../../../components/store/staff-parts";
import { Listings, ListingsUnseen } from "../../../../components/store/staff-listings";
import list from "../../../../components/store/staff-applications.module.css";
import { staffPermits } from "../../../../lib/membership";
import * as listings from "../../../../lib/server/listings";
import type { Staff } from "../../../../lib/server/request";
import type { Result } from "../../../../lib/server/service";
import { listingsAtOnce, staffPlaces, type ListingPage } from "../../../../lib/staff-pages";
import { openStaffPage, staffTitle } from "../open-page";

export const dynamic = "force-dynamic";
const { name, href } = staffPlaces.listings;
export const generateMetadata = () => staffTitle(name);
/** `readListingReview` comes with the reads for the team (T2.8). Until then nobody tells how the switch stands to who may only turn it. */
const server: Pick<typeof listings, "listWaiting"> & { readListingReview?: (staff: Staff) => Promise<Result<{ isOn: boolean }>> } = listings;

/** The products that wait for approval, the longest waiting first, and the switch that makes products wait. */
export default function ListingsPage() {
  return openStaffPage("listings", href, async (staff, lang) => {
    const failed = <section className={list.list}><Failed lang={lang} /></section>;
    if (!staffPermits(staff.granted, "staff.listing.review")) {
      const review = await server.readListingReview?.(staff);
      return review?.ok === false ? failed : <ListingsUnseen lang={lang} account={staff.accountId} isOn={review?.value.isOn} />;
    }
    const found = await server.listWaiting(staff);
    if (!found.ok) return failed;
    const first = found.value as unknown as ListingPage, last = first.products.at(-1);
    const beyond = first.products.length === listingsAtOnce ? await server.listWaiting(staff, last!.id) : null;
    return <Listings lang={lang} first={first} more={!!beyond?.ok && beyond.value.products.length > 0} account={staff.accountId}
      maySwitch={staffPermits(staff.granted, "staff.listing.manage")} now={new Date().toISOString()} />;
  });
}
