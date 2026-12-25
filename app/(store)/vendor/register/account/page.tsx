import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { BusinessAccount } from "../../../../../components/store/register";
import { closedRules, type Applicant, type Rules } from "../../../../../lib/register";
import { kinds, readApplication } from "../../../../../lib/server/applications";
import { readProfile } from "../../../../../lib/server/profile";
import { registrationRules } from "../../../../../lib/server/registration";
import { accounts } from "../../../../../lib/server/request";

export const dynamic = "force-dynamic";
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Business account" : "سوقك | حساب النشاط التجاري" };
}

/** V003 and V004. The page before it says in the address what the person registers as. */
export default async function BusinessAccountPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { kind: asked } = await searchParams, kind = kinds.find(one => one === asked) ?? "vendor";
  const lang = await locale(), sent = await headers();
  const parts = await accounts().catch(() => null);
  const rules: Rules = parts ? (await (await registrationRules(parts)).json()).result : closedRules;
  const person = await parts?.who.person(sent).catch(() => null) ?? null;
  if (!person) return <BusinessAccount lang={lang} rules={rules} kind={kind} />;

  // What is already known is only a help for the person, so the page also opens without it.
  const [application, profile] = await Promise.all([readApplication(person).catch(() => null), readProfile(person).catch(() => null)]);
  const started = application?.ok ? application.value : null, about = profile?.ok ? profile.value.profile : null;
  // The staff have it. A second one cannot be started before they have decided.
  if (started?.status === "submitted") redirect("/vendor/start");
  const open = started?.status === "draft" || started?.status === "more" ? started.steps.person as Applicant | undefined : undefined;
  const known = open ?? (about ? { fullName: about.fullName ?? "", phone: about.phone ?? "", ...(about.language && { language: about.language }) } : {});
  return <BusinessAccount lang={lang} rules={rules} kind={kind} owner={person.accountId} known={known} />;
}
