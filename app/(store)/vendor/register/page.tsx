import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { KindChoice, RegisterNotice } from "../../../../components/store/vendor-register";
import { choiceScreen } from "../../../../lib/server/vendor-register";
import { openKinds } from "../../../../lib/vendor-register";

export const dynamic = "force-dynamic";
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Register" : "سوقك | التسجيل" };
}

/** V002. With ?again=1 somebody who chose the wrong kind chooses once more. */
export default async function RegisterPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { again } = await searchParams, lang = await locale(), screen = await choiceScreen(await headers(), again !== undefined);
  switch (screen.kind) {
    case "go": redirect(screen.page);
    case "choice": return <KindChoice lang={lang} kinds={openKinds} own={screen.own} />;
    default: return <RegisterNotice lang={lang} kind={screen.kind} />;
  }
}
