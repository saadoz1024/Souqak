import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { InvitationPage } from "../../../components/store/invitation";
import { invitationAddress } from "../../../lib/invitation";
import { readProfile } from "../../../lib/server/profile";
import { app } from "../../../lib/server/request";
import { listInvitations } from "../../../lib/server/vendor-team";

export const dynamic = "force-dynamic";
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Invitation" : "سوقك | دعوة" };
}

/** An invitation to work in a store. The store sends the link itself. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const lang = await locale(), { id } = await searchParams, asked = typeof id === "string" ? id : "";
  let person;
  try {
    const running = await app();
    if (!running) return <InvitationPage lang={lang} asked={asked} kind="closed" />;
    person = await running.who.person(await headers());
  } catch {
    return <InvitationPage lang={lang} asked={asked} kind="failed" />;
  }
  if (!person) redirect("/sign-in?next=" + encodeURIComponent(invitationAddress(asked)));
  const [listed, profile] = await Promise.all([listInvitations(person).catch(() => null), readProfile(person).catch(() => null)]);
  const who = { account: person.accountId, email: profile?.ok ? profile.value.profile.email : null };
  // What the person answered here stays when the page is read again. Another account starts afresh.
  const same = person.accountId + " " + asked;
  if (!listed?.ok) return <InvitationPage key={same} lang={lang} asked={asked} kind="failed" who={who} />;
  const { invitations } = listed.value, found = asked ? invitations.filter(one => one.id === asked) : invitations;
  return <InvitationPage key={same} lang={lang} asked={asked} kind={found.length ? "open" : "none"} who={who} invitations={found} />;
}
