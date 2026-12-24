import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { KindChoice, RegisterNotice } from "../../../../components/store/vendor-register";
import { onward, ownApplication } from "../../../../lib/server/vendor-register";
import { openKinds } from "../../../../lib/vendor-register";

export const dynamic = "force-dynamic";
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Register" : "سوقك | التسجيل" };
}

/** V002. Somebody who began before goes on where they stopped. */
export default async function RegisterPage() {
  const lang = await locale(), read = await ownApplication(await headers());
  if (read.kind === "closed" || read.kind === "denied") return <RegisterNotice lang={lang} kind={read.kind} />;
  const page = read.kind === "read" ? onward(read.application) : null;
  if (page) redirect(page);
  // Without an answer the choice still works. The next page reads again.
  return <KindChoice lang={lang} kinds={openKinds} />;
}
