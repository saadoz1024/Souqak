import { Notifications } from "./notifications";

export default async function Page({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  return <Notifications lang={lang === "en" ? "en" : "ar"} />;
}
