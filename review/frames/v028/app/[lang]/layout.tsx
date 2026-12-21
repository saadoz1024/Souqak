import type { Metadata } from "next";
import { notFound } from "next/navigation";
import "@fontsource-variable/alexandria";
import "./style.css";

export const metadata: Metadata = {
  title: "V028 synthetic review | Souqak",
  robots: { index: false, follow: false },
  icons: { icon: "data:," },
};

export default async function Layout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (lang !== "ar" && lang !== "en") notFound();
  return (
    <html lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <body>{children}</body>
    </html>
  );
}
