import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { nextPage } from "../../../lib/sign-in";
import { visitor } from "../../../lib/visitor";
import { SignIn } from "../../../components/store/sign-in";

export const dynamic = "force-dynamic";

const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Sign in" : "سوقك | تسجيل الدخول" };
}

export default async function SignInPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { next: asked, ended, answer } = await searchParams;
  const next = nextPage(asked);
  const who = await visitor(await headers());
  if (who === "in") redirect(next);
  // A company's own sign-in page did the first step, and the account also wants its code.
  // The pages for a new account and a forgotten password are not in this app yet. Remove both nulls when they arrive.
  return <SignIn lang={await locale()} next={next} open={who === "out"} ended={ended === "1"} step={answer === "code" ? "code" : "password"}
    register={null} recovery={null} />;
}
