import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Register } from "../../../components/store/register";
import { closedRules, type Rules } from "../../../lib/register";
import { countries } from "../../../lib/server/profile";
import { registrationRules } from "../../../lib/server/registration";
import { accounts } from "../../../lib/server/request";
import { visitor } from "../../../lib/visitor";

export const dynamic = "force-dynamic";
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Create an account" : "سوقك | إنشاء حساب" };
}

/** W016 to W018 and the code of the mail. */
export default async function RegisterPage() {
  if (await visitor(await headers()) === "in") redirect("/");
  const parts = await accounts().catch(() => null);
  const rules: Rules = parts ? (await (await registrationRules(parts)).json()).result : closedRules;
  return <Register lang={await locale()} rules={rules} countries={countries} />;
}
