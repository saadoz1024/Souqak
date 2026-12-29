import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SupplierAlerts } from "../../../../components/store/supplier-alerts";
import { SupplierChoice, SupplierFrame, SupplierNotice } from "../../../../components/store/supplier-frame";
import type { Locale } from "../../../../lib/catalog";
import { listNotices } from "../../../../lib/server/notifications";
import { findAlert, openAlerts, subjectOf } from "../../../../lib/server/supplier-alerts";
import { alertsAddress, periodStart, readAlerts, type AlertAddress } from "../../../../lib/supplier-alerts";

export const dynamic = "force-dynamic";
const title = { ar: "التنبيهات", en: "Alerts" };
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + title[lang] };
}

/** The stored alerts of one supplier store. The store, the filters and the open alert stand in the address. Reading only:
 * neither the list nor an open alert changes what is read. */
export default async function AlertsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(name, value);
  const asked = params.get("store") ?? "", address = readAlerts(params), lang = await locale();
  return (
    <Suspense fallback={<SupplierFrame lang={lang} current="notifications" signedIn={false}><SupplierNotice lang={lang} kind="loading" title={title} /></SupplierFrame>}>
      <Content lang={lang} asked={asked} address={address} />
    </Suspense>
  );
}

async function Content({ lang, asked, address }: { lang: Locale; asked: string; address: AlertAddress }) {
  const door = await openAlerts(await headers(), asked);
  if (door.kind === "signed_out") {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(asked ? alertsAddress(asked, address, {}) : "/supplier/notifications") + (ended ? "&ended=1" : ""));
  }
  if (door.kind === "open" && !asked) redirect(alertsAddress(door.business.id, address, {}));
  const frame = (content: React.ReactNode) => <SupplierFrame lang={lang} current="notifications" signedIn={door.kind !== "closed" && door.kind !== "failed"} store={asked}>{content}</SupplierFrame>;
  const notice = (kind: "closed" | "denied" | "failed") => frame(<SupplierNotice lang={lang} kind={kind} title={title} />);
  if (door.kind === "choose") return frame(<SupplierChoice lang={lang} title={title} href="/supplier/notifications" stores={door.stores} />);
  if (door.kind !== "open") return notice(door.kind);

  const { member, business } = door, { status, period, before, alert } = address;
  const since = periodStart(period, Date.now());
  const found = await listNotices(member, { ...(status && { state: status }), ...(since && { since }), ...(before && { before }) });
  // The alert that this page starts after is not in this bell any more: back to the newest.
  if (!found.ok && found.code === "missing") redirect(alertsAddress(business.id, address, { before: "" }));
  if (!found.ok) return notice(found.code === "denied" ? "denied" : "failed");
  const open = alert ? found.value.items.find(({ id }) => id === alert) ?? await findAlert(member, alert) : null;
  if (open === "failed") return notice("failed");
  return frame(<SupplierAlerts lang={lang} store={business.id} storeName={business.name} address={address} list={found.value}
    alert={open} subject={open && await subjectOf(member, open.id)} />);
}
