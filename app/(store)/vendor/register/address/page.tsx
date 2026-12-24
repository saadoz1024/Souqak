import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { AddressStep, RegisterNotice } from "../../../../../components/store/vendor-register";
import { registerScreen } from "../../../../../lib/server/vendor-register";
import { stepPage } from "../../../../../lib/vendor-register";

export const dynamic = "force-dynamic";
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Your address" : "سوقك | وجهة التسليم" };
}

/** V007. */
export default async function AddressPage() {
  const lang = await locale(), sent = await headers(), screen = await registerScreen(sent, "address");
  switch (screen.kind) {
    case "signed_out": redirect("/sign-in?next=" + encodeURIComponent(stepPage("address")));
    case "none": redirect("/vendor/register");
    case "home": redirect("/vendor/start");
    case "earlier": redirect(screen.page);
    case "open": return <AddressStep lang={lang} account={screen.account} application={screen.application} />;
    default: return <RegisterNotice lang={lang} kind={screen.kind} />;
  }
}
