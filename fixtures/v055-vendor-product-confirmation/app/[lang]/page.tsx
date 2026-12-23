import { Screen } from "./screen";

export default async function Page({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  return <Screen lang={lang === "en" ? "en" : "ar"} />;
}
