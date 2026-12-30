import { Verification } from "./verification";

export default async function Page({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  return <Verification lang={lang === "en" ? "en" : "ar"} />;
}
