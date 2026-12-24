import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { StoreStep, RegisterNotice } from "../../../../../components/store/vendor-register";
import { registerScreen } from "../../../../../lib/server/vendor-register";
import { stepPage } from "../../../../../lib/vendor-register";

export const dynamic = "force-dynamic";
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Your store" : "سوقك | إعداد المتجر" };
}

/** V006. The link of the store is shown with the address this page has. */
export default async function StorePage() {
  const lang = await locale(), sent = await headers(), screen = await registerScreen(sent, "store");
  switch (screen.kind) {
    case "signed_out": redirect("/sign-in?next=" + encodeURIComponent(stepPage("store")));
    case "none": redirect("/vendor/register");
    case "home": redirect("/vendor/start");
    case "earlier": redirect(screen.page);
    case "open": return <StoreStep lang={lang} account={screen.account} application={screen.application} site={sent.get("host") ?? ""} />;
    default: return <RegisterNotice lang={lang} kind={screen.kind} />;
  }
}
