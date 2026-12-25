import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { AccountReady } from "../../../../components/store/register";
import { visitor } from "../../../../lib/visitor";

export const dynamic = "force-dynamic";
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Account ready" : "سوقك | حسابك جاهز" };
}

/** W021. */
export default async function DonePage() {
  if (await visitor(await headers()) !== "in") redirect("/sign-in?next=/register/done");
  return <AccountReady lang={await locale()} />;
}
