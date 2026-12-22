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
  icons: { icon: "/design/logo.svg" },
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
      <body>{children}</body>
    </html>
  );
}
