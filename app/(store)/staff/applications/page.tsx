import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ApplicationRows, ListFrame, ListLoading, StaffNotice } from "../../../../components/store/staff-applications";
import { StaffFrame } from "../../../../components/store/staff-frame";
import type { Locale } from "../../../../lib/catalog";
import { mayRead, readList } from "../../../../lib/server/staff-page";
import type { Staff } from "../../../../lib/server/request";
import { listAddress, readStatus, type Status } from "../../../../lib/staff-applications";
import { pageVisitor } from "./visitor";

export const dynamic = "force-dynamic";
const locale = async (): Promise<Locale> => (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";

export async function generateMetadata(): Promise<Metadata> {
  // The title would tell a stranger what this address is.
  if (!await pageVisitor()) return {};
  return { title: await locale() === "en" ? "Souqak | Store applications" : "سوقك | طلبات المتاجر" };
}

/** Every application that was sent, the oldest first. For Souqak's team only. */
export default async function ApplicationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Before anything is sent: once a part of the page has left, the answer can no longer be "not found".
  const staff = await pageVisitor();
  if (!staff) notFound();
  const lang = await locale(), status = readStatus((await searchParams).status);
  return (
    <StaffFrame lang={lang} here={listAddress(status)} granted={staff.granted}>
      {!mayRead(staff) ? <ListFrame lang={lang}><StaffNotice lang={lang} kind="denied" /></ListFrame> : (
        <ListFrame lang={lang} status={status}>
          <Suspense key={status} fallback={<ListLoading lang={lang} />}><Rows lang={lang} staff={staff} status={status} /></Suspense>
        </ListFrame>
      )}
    </StaffFrame>
  );
}

async function Rows({ lang, staff, status }: { lang: Locale; staff: Staff; status: Status }) {
  const list = await readList(staff, status);
  return list ? <ApplicationRows lang={lang} status={status} first={list} account={staff.accountId} now={new Date().toISOString()} />
    : <StaffNotice lang={lang} kind="failed" />;
}
