import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Interests } from "../../../../components/store/register";
import { readProfile } from "../../../../lib/server/profile";
import { app } from "../../../../lib/server/request";

export const dynamic = "force-dynamic";
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Interests" : "سوقك | الاهتمامات" };
}

/** W020. */
export default async function InterestsPage() {
  const running = await app().catch(() => null);
  const person = await running?.who.person(await headers()).catch(() => null);
  if (!person) redirect("/sign-in?next=/register/interests");
  const profile = await readProfile(person).catch(() => null);
  return <Interests lang={await locale()} owner={person.accountId} before={profile?.ok ? profile.value.profile.interests ?? [] : []} />;
}
