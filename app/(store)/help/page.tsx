import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { HelpPage } from "../../../components/store/help";
import { helpWords } from "../../../lib/help";
import { helpAnswers, shopPage } from "../../../lib/shop-page";

export const dynamic = "force-dynamic";

const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Help and support" : "سوقك | المساعدة والدعم" };
}

export default async function Help({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const lang = await locale();
  const words = helpWords((await searchParams).q);
  const [{ header, help }, answers] = await Promise.all([
    shopPage(await headers(), words ? `/help?q=${encodeURIComponent(words)}` : "/help"),
    words ? helpAnswers(null, words) : null,
  ]);
  return <HelpPage lang={lang} header={header} help={help}
    searched={words ? { words, answers: answers === "missing" ? null : answers } : null} />;
}
