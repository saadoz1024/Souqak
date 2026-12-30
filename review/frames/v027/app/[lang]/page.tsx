import { AttributeCreation } from "./attribute-creation";

export default async function Page({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  return <AttributeCreation lang={lang === "en" ? "en" : "ar"} />;
}
