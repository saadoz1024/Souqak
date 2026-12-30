import { TagCreation } from "./tag-creation";

export default async function Page({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  return <TagCreation lang={lang === "en" ? "en" : "ar"} />;
}
