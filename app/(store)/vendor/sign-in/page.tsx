import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SignIn } from "../../../../components/store/sign-in";
import { nextPage } from "../../../../lib/sign-in";
import { visitor } from "../../../../lib/visitor";

export const dynamic = "force-dynamic";
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Business sign-in" : "سوقك | دخول الأنشطة التجارية" };
}

/** V001. The same sign-in as W011, on the way to the business instead of the shop. */
export default async function BusinessSignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { next: asked, ended } = await searchParams;
  const wanted = nextPage(asked), next = wanted === "/" ? "/vendor/start" : wanted;
  const who = await visitor(await headers());
  if (who === "in") redirect(next);
  return <SignIn lang={await locale()} next={next} open={who === "out"} ended={ended === "1"} />;
}
