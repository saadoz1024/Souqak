import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ApplicationReview } from "../../../../../components/store/staff-application";
import { ApplicationLoading, ListFrame, StaffNotice } from "../../../../../components/store/staff-applications";
import { StaffFrame } from "../../../../../components/store/staff-frame";
import type { Locale } from "../../../../../lib/catalog";
import { mayDecide, mayRead, readOne } from "../../../../../lib/server/staff-page";
import type { Staff } from "../../../../../lib/server/request";
import { pageVisitor } from "../visitor";

export const dynamic = "force-dynamic";
const locale = async (): Promise<Locale> => (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";

export async function generateMetadata(): Promise<Metadata> {
  // The name of the store is not in the title: reading it leaves a line in the history, and the page does that once.
  if (!await pageVisitor()) return {};
  return { title: await locale() === "en" ? "Souqak | Store application" : "سوقك | طلب متجر" };
}

export default async function ApplicationPage({ params }: { params: Promise<{ application: string }> }) {
  const staff = await pageVisitor();
  if (!staff) notFound();
  const lang = await locale(), { application } = await params;
  return (
    <StaffFrame lang={lang} here={"/staff/applications/" + encodeURIComponent(application)} granted={staff.granted}>
      {!mayRead(staff) ? <ListFrame lang={lang}><StaffNotice lang={lang} kind="denied" /></ListFrame>
        : <Suspense fallback={<ApplicationLoading lang={lang} />}><One lang={lang} staff={staff} id={application} /></Suspense>}
    </StaffFrame>
  );
}

async function One({ lang, staff, id }: { lang: Locale; staff: Staff; id: string }) {
  const found = await readOne(staff, id);
  if (found.kind !== "open") return <ListFrame lang={lang}><StaffNotice lang={lang} kind={found.kind === "failed" ? "one-failed" : found.kind} /></ListFrame>;
  return <ApplicationReview lang={lang} application={found.application} history={found.history} account={staff.accountId} mayDecide={mayDecide(staff)} />;
}
