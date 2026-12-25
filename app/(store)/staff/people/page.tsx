import list from "../../../../components/store/staff-applications.module.css";
import { Failed } from "../../../../components/store/staff-parts";
import { People } from "../../../../components/store/staff-people";
import { listStaff } from "../../../../lib/server/staff";
import { staffPlaces } from "../../../../lib/staff-pages";
import { openStaffPage, staffTitle } from "../open-page";

export const dynamic = "force-dynamic";
const { name, href } = staffPlaces.people;
export const generateMetadata = () => staffTitle(name);

/** Who works for Souqak, what each of them may do, and who changed it. */
export default function PeoplePage() {
  return openStaffPage("people", href, async (staff, lang) => {
    const found = await listStaff(staff);
    return found.ok ? <People lang={lang} people={found.value} account={staff.accountId} granted={staff.granted} />
      : <section className={list.list}><Failed lang={lang} /></section>;
  });
}
