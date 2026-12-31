import { Appearance } from "./appearance";

export default async function Page({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  return <Appearance lang={lang === "en" ? "en" : "ar"} />;
}
