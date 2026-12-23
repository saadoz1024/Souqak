import { Completion } from "./completion";

export default async function Page({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  return <Completion lang={lang === "en" ? "en" : "ar"} />;
}
