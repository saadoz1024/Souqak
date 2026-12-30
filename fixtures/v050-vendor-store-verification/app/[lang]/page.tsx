import { StoreStep } from "./store-step";

export default async function Page({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  return <StoreStep lang={lang === "en" ? "en" : "ar"} />;
}
