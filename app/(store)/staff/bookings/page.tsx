import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { StaffBookings, StaffBookingsNotice, staffBookingsTitle } from "../../../../components/store/staff-bookings";
import { StaffFrame } from "../../../../components/store/staff-frame";
import { readState, staffBookingsPage } from "../../../../lib/bookings";
import type { Locale } from "../../../../lib/catalog";
import { staffBookings } from "../../../../lib/server/bookings";
import { pageVisitor } from "../applications/visitor";

export const dynamic = "force-dynamic";
const locale = async (): Promise<Locale> => (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";

export async function generateMetadata(): Promise<Metadata> {
  // The title would tell a stranger what this address is.
  if (!await pageVisitor()) return {};
  const lang = await locale();
  return { title: (lang === "ar" ? "سوقك | " : "Souqak | ") + staffBookingsTitle[lang] };
}

/** What stores ask the models for, the longest waiting first. For Souqak's team only. */
export default async function StaffBookingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await pageVisitor();
  if (!staff) notFound();
  const lang = await locale(), asked = await searchParams, state = readState(asked.state);
  const page = typeof asked.page === "string" && /^[1-9]\d{0,5}$/.test(asked.page) ? asked.page : "1";
  // The database may be away: then nothing is shown, and the page says so.
  const found = await staffBookings(staff, { state, page }).catch(() => null);
  return (
    <StaffFrame lang={lang} granted={staff.granted} here={staffBookingsPage(state, Number(page))}>
      {found?.ok ? <StaffBookings key={state + page} lang={lang} state={state} found={found.value} account={staff.accountId} />
        : <StaffBookingsNotice lang={lang} kind={found?.code === "denied" ? "denied" : "failed"} />}
    </StaffFrame>
  );
}
