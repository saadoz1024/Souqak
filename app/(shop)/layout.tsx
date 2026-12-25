import type { Metadata } from "next";
import { cookies } from "next/headers";
import "@fontsource-variable/alexandria";
import "@fontsource-variable/inter";
import "@fontsource-variable/inter-tight";
import "./style.css";
import "./controls.css";
import "./search.css";
export const metadata: Metadata = {
  title: "سوقك | Souqak",
  description: "تصفّح المتاجر والمنتجات في سوقك",
  robots: { index: false, follow: false },
};
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const en = (await cookies()).get("souqak-lang")?.value === "en";
  return (
    <html lang={en ? "en" : "ar"} dir={en ? "ltr" : "rtl"}>
      {/* Not in `metadata`: Next takes those lines away for a moment while a page is read again, and the browser then asks for a /favicon.ico that is not there. */}
      <head><link rel="icon" href="/design/logo.svg" /></head>
      <body>{children}</body>
    </html>
  );
}
