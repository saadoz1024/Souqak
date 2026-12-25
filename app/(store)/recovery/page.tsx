import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Recovery } from "../../../components/store/recovery";
import { closedRules, type Rules } from "../../../lib/register";
import { registrationRules } from "../../../lib/server/registration";
import { accounts } from "../../../lib/server/request";
import { visitor } from "../../../lib/visitor";

export const dynamic = "force-dynamic";
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | New password" : "سوقك | كلمة مرور جديدة" };
}

/** W013 to W015. */
export default async function RecoveryPage() {
  if (await visitor(await headers()) === "in") redirect("/");
  const parts = await accounts().catch(() => null);
  const rules: Rules = parts ? (await (await registrationRules(parts)).json()).result : closedRules;
  return <Recovery lang={await locale()} rules={rules} />;
}
