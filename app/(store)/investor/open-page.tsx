// What the investor's pages do before they show anything: the frame, the session, the right and the choice of the business.
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { InvestorChoice, InvestorFrame, InvestorNotice, type NoticeKind } from "../../../components/store/investor-frame";
import type { Locale } from "../../../lib/catalog";
import { investorHeader, openInvestor } from "../../../lib/server/investor-page";
import type { Business, Member } from "../../../lib/server/request";

export type Words = { ar: string; en: string };
export type Query = Promise<Record<string, string | string[] | undefined>>;
export const locale = async (): Promise<Locale> => (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";

export async function investorMetadata(title: Words): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + title[lang] };
}

export async function readQuery(searchParams: Query): Promise<URLSearchParams> {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(name, value);
  return params;
}

/** `path`: the page without anything chosen. `to`: with everything chosen, for one of the person's businesses. */
export async function openInvestorPage({ current, title, path, to, asked, right }: {
  current: string; title: Words; path: string; to: (store: string) => string; asked: string; right: string;
}): Promise<{ page: React.ReactElement } | { page?: undefined; lang: Locale; member: Member; business: Business;
  frame: (content: React.ReactNode) => React.ReactElement; notice: (kind: NoticeKind) => React.ReactElement }> {
  const [lang, sent] = [await locale(), await headers()], here = to(asked);
  const door = await openInvestor(sent, asked, right);
  if (door.kind === "signed_out") {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }
  if (door.kind === "open" && !asked) redirect(to(door.business.id));
  const header = await investorHeader(sent, door.kind, here);
  const frame = (content: React.ReactNode) => <InvestorFrame lang={lang} current={current} header={header} store={asked}>{content}</InvestorFrame>;
  const notice = (kind: NoticeKind) => frame(<InvestorNotice lang={lang} kind={kind} title={title} />);
  if (door.kind === "choose") return { page: frame(<InvestorChoice lang={lang} title={title} href={path} stores={door.stores} />) };
  if (door.kind !== "open") return { page: notice(door.kind) };
  return { lang, member: door.member, business: door.business, frame, notice };
}
