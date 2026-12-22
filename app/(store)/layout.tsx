import type { Metadata } from "next";
import { cookies } from "next/headers";
import "./base.css";

export const metadata: Metadata = {
  title: "سوقك | Souqak",
  icons: { icon: "/design/logo.svg" },
  robots: { index: false, follow: false },
};

/** The approved shop pages. Pages move here from app/(shop) one by one. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  const en = (await cookies()).get("souqak-lang")?.value === "en";
  return (
    <html lang={en ? "en" : "ar"} dir={en ? "ltr" : "rtl"}>
      <body><div className="frame">{children}</div></body>
    </html>
  );
}
