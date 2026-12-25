import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { HelpPage, HelpTopicPage } from "../../../../components/store/help";
import { isId } from "../../../../lib/server/settings-shared";
import { helpAnswers, publishedHelp, shopPage } from "../../../../lib/shop-page";

export const dynamic = "force-dynamic";

const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;
type Address = { params: Promise<{ topic: string }> };

export async function generateMetadata({ params }: Address): Promise<Metadata> {
  const lang = await locale();
  const { topic: id } = await params;
  const topic = (await publishedHelp())?.topics.find(one => one.id === id);
  return { title: `${lang === "en" ? "Souqak" : "سوقك"} | ${topic?.title[lang] ?? (lang === "en" ? "Help and support" : "المساعدة والدعم")}` };
}

export default async function HelpTopic({ params }: Address) {
  const { topic: id } = await params;
  if (!isId(id)) notFound();
  const lang = await locale();
  const [{ header, help }, answers] = await Promise.all([shopPage(await headers(), `/help/${id}`), helpAnswers(id, null)]);
  const topic = help?.topics.find(one => one.id === id);
  if (answers === "missing" || (help && !topic)) notFound();
  // Without the list nobody knows this topic's name. The page then says that it could not be loaded.
  if (!topic) return <HelpPage lang={lang} header={header} help={null} />;
  return <HelpTopicPage lang={lang} header={header} help={help} topic={topic} answers={answers} />;
}
