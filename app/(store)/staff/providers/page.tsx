import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { StaffFrame } from "../../../../components/store/staff-frame";
import { StaffProvider, StaffProviders, StaffProvidersNotice, staffProvidersTitle } from "../../../../components/store/staff-providers";
import { readMonth } from "../../../../lib/bookings";
import type { Locale } from "../../../../lib/catalog";
import { staffPermits } from "../../../../lib/membership";
import { listProviders, readProvider, staffTimes } from "../../../../lib/server/providers";
import { readProvidersAsked, staffProviderPage, staffProvidersPage } from "../../../../lib/services";
import { pageVisitor } from "../applications/visitor";

export const dynamic = "force-dynamic";
const locale = async (): Promise<Locale> => (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";

export async function generateMetadata(): Promise<Metadata> {
  // The title would tell a stranger what this address is.
  if (!await pageVisitor()) return {};
  const lang = await locale();
  return { title: (lang === "ar" ? "سوقك | " : "Souqak | ") + staffProvidersTitle[lang] };
}

type Asked = Record<string, string | string[] | undefined>;
type Visitor = NonNullable<Awaited<ReturnType<typeof pageVisitor>>>;

/** The database may be away: then nothing is shown, and the page says so. */
async function body(staff: Visitor, lang: Locale, input: Asked) {
  const write = staffPermits(staff.granted, "staff.provider.write"), check = staffPermits(staff.granted, "staff.provider.check");
  const notice = (kind: "denied" | "failed" | "missing") => <StaffProvidersNotice lang={lang} kind={kind} />;
  if (!write && !check) return notice("denied");
  if (input.one === undefined) {
    const { state, kind, search, page } = readProvidersAsked(input);
    const found = await listProviders(staff, { state, ...(kind && { kind }), ...(search && { search }), page: String(page) }).catch(() => null);
    return found?.ok ? <StaffProviders lang={lang} asked={{ state, kind, search, page }} found={found.value} write={write} /> : notice(found?.code === "denied" ? "denied" : "failed");
  }
  const shared = { lang, account: staff.accountId, write, check };
  if (input.one === "new") return write ? <StaffProvider {...shared} given={null} times={null} /> : notice("denied");
  const found = await readProvider(staff, input.one).catch(() => null);
  if (!found?.ok) return notice(found?.code === "denied" || found?.code === "missing" ? found.code : "failed");
  const month = readMonth(input.month), times = found.value.kind === "model" ? await staffTimes(staff, found.value.id, month).catch(() => null) : null, now = Date.now();
  return <StaffProvider {...shared} given={found.value}
    times={found.value.kind === "model" ? { month, list: times?.ok ? times.value.times.filter(({ startsAt }) => Date.parse(startsAt) > now) : null } : null} />;
}

/** The marketing companies, models and influencers that the stores may find. For Souqak's team only. */
export default async function StaffProvidersPage({ searchParams }: { searchParams: Promise<Asked> }) {
  const staff = await pageVisitor();
  if (!staff) notFound();
  const lang = await locale(), asked = await searchParams;
  return (
    <StaffFrame lang={lang} granted={staff.granted} here={typeof asked.one === "string" ? staffProviderPage(asked.one, typeof asked.month === "string" ? asked.month : "") : staffProvidersPage(readProvidersAsked(asked))}>
      {await body(staff, lang, asked)}
    </StaffFrame>
  );
}
