import { StaffStart, type OpenPlace, type OpenWork } from "../../../components/store/staff-start";
import { staffPermits } from "../../../lib/membership";
import { checkLedger, listLatePayments, listRequests } from "../../../lib/server/ledger";
import { listWaiting } from "../../../lib/server/listings";
import type { Staff } from "../../../lib/server/request";
import { readList } from "../../../lib/server/staff-page";
import { listingsAtOnce, mayOpen, moneyAddress, placeKeys, staffPlaces, staffStart, type PlaceKey } from "../../../lib/staff-pages";
import { openStaffPage, staffTitle } from "./open-page";

export const dynamic = "force-dynamic";
export const generateMetadata = () => staffTitle(staffStart.name);

// The server counts the money lists. Of the others it gives one page, so a full page with more behind it is "50+".
const tell = (count: number, more = false) => count + (more ? "+" : "");
async function applications(staff: Staff) {
  const found = await readList(staff, "submitted");
  return found && tell(found.rows.length, found.more);
}
async function listings(staff: Staff) {
  const found = await listWaiting(staff);
  if (!found.ok) return null;
  const { products } = found.value, last = products.at(-1);
  if (products.length < listingsAtOnce || !last) return tell(products.length);
  const beyond = await listWaiting(staff, last.id);
  return beyond.ok ? tell(products.length, beyond.value.products.length > 0) : null;
}
async function total(answer: Promise<{ ok: boolean; value?: unknown }>) {
  const found = await answer, count = found.ok ? (found.value as { total?: unknown }).total : null;
  return typeof count === "number" ? tell(count) : null;
}

/** Reviews, content and people have nothing that waits, so they have no number. */
function openWork(staff: Staff, key: PlaceKey): OpenWork[] {
  const one = { page: "1", size: "1" };
  /** One number that fails leaves the others on the page. */
  const work = (href: string, words: OpenWork["words"], count: Promise<string | null>): OpenWork => ({ href, words, count: count.catch((error: unknown) => {
    console.error("Staff start page: a number did not come", (error as { code?: unknown } | null)?.code ?? "without a code");
    return null;
  }) });
  if (key === "applications") return [work(staffPlaces.applications.href, ["طلبات تنتظر القرار", "Applications to decide"], applications(staff))];
  if (key === "listings" && staffPermits(staff.granted, "staff.listing.review")) return [work(staffPlaces.listings.href, ["منتجات تنتظر الموافقة", "Products to approve"], listings(staff))];
  if (key === "money") return [
    work(moneyAddress("requests"), ["طلبات سحب مفتوحة", "Open withdrawal requests"], total(listRequests(staff, { ...one, state: "in_transfer" }))),
    work(moneyAddress("late"), ["دفعات يجب إعادتها", "Payments to give back"], total(listLatePayments(staff, { ...one, state: "to_return" }))),
    work(moneyAddress("check"), ["فروق في الدفتر", "Differences in the ledger"], total(checkLedger(staff))),
  ];
  return [];
}

/** The places this person may open, and what waits in each of them. */
export default function StartPage() {
  return openStaffPage("start", staffStart.href, async (staff, lang) => {
    const places: OpenPlace[] = placeKeys.filter(key => mayOpen(staff.granted, key)).map(key => ({ key, work: openWork(staff, key) }));
    return <StaffStart lang={lang} places={places} later={staff.granted.some(right => /^staff\.(support|dispute)\./.test(right))} />;
  });
}
