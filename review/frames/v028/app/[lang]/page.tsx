import { BrandCreation } from "./brand-creation";

export default async function Page({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  return <BrandCreation lang={lang === "en" ? "en" : "ar"} />;
}
