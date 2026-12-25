import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { RegisterNotice, RegisterSent } from "../../../../../components/store/vendor-register";
import { ownApplication } from "../../../../../lib/server/vendor-register";
import { statusPage } from "../../../../../lib/vendor-register";

export const dynamic = "force-dynamic";
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Request sent" : "سوقك | تم إرسال طلبك" };
}

/** V009. It says "sent" only while the application really is with the staff. The other three kinds read that on their own page. */
export default async function SentPage() {
  const lang = await locale(), read = await ownApplication(await headers());
  if (read.kind === "signed_out") redirect("/sign-in?next=" + encodeURIComponent("/vendor/register/sent"));
  if (read.kind !== "read") return <RegisterNotice lang={lang} kind={read.kind} />;
  const own = read.application, kind = own?.kind ?? "vendor";
  if (own?.status !== "submitted" || kind !== "vendor") redirect(statusPage(kind));
  return <RegisterSent lang={lang} />;
}
