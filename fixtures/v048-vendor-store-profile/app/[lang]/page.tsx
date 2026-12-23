import { StoreProfile } from "./profile";

export default async function Page({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  return <StoreProfile lang={lang === "en" ? "en" : "ar"} />;
}
