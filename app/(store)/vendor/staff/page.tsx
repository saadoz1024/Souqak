import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Dashboard } from "../../../../components/store/dashboard";
import { Staff, StaffLoading, StaffNotice } from "../../../../components/store/staff";
import { listTeam } from "../../../../lib/server/vendor-team";
import { readTeamAddress, teamAddress } from "../../../../lib/vendor-team";
import { locale, openVendorPage } from "../open-page";

export const dynamic = "force-dynamic";
const title = { ar: "الموظفين واليوزرات", en: "Staff and users" };

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | " + title.en : "سوقك | " + title.ar };
}

type Search = Promise<Record<string, string | string[] | undefined>>;

/** The people who work in the store, and what each may do. */
export default async function StaffPage({ searchParams }: { searchParams: Search }) {
  const lang = await locale();
  return (
    <Suspense fallback={<Dashboard lang={lang} current="staff" phoneMenu
      header={{ products: null, categories: [], visitor: "closed", owner: null, first: null, here: "/vendor/staff" }}><StaffLoading lang={lang} title={title} /></Dashboard>}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: { searchParams: Search }) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(name, value);
  const asked = params.get("store") ?? "", address = readTeamAddress(params);
  const open = await openVendorPage({ current: "staff", title, path: "/vendor/staff", asked,
    here: asked ? teamAddress(asked, address, { page: address.page }) : "/vendor/staff" });
  if ("page" in open) return open.page;

  const { lang, member, business, frame } = open;
  const { view, search, role, status, page, size } = address;
  const listed = await listTeam(member, { search, role, status, page, size }).catch(() => null);
  if (!listed?.ok) return frame(<StaffNotice lang={lang} title={title} kind={listed?.code === "denied" ? "denied" : "failed"} />);
  // Nothing is left of the last page: show the one before.
  const last = Math.max(1, Math.ceil(listed.value.total / listed.value.size));
  if (listed.value.page > last) redirect(teamAddress(business.id, address, { page: String(last) }));
  // Asked for by itself, because the list above can be searched, filtered or on another page.
  const owners = view ? await listTeam(member, { role: "owner", size: "1" }).catch(() => null) : null;
  return frame(<Staff lang={lang} owner={member.accountId} store={business.id} storeName={business.name} address={address} list={listed.value}
    severalOwners={!!owners?.ok && owners.value.total > 1} now={Date.now()} />);
}
