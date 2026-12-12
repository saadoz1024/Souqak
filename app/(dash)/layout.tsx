import type { Metadata } from "next";
import "@fontsource-variable/alexandria";
import "@fontsource-variable/inter";
import "./style.css";

export const metadata: Metadata = {
  title: "سوقك | Souqak",
  robots: { index: false, follow: false },
  icons: { icon: "/design/logo.svg" },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body>{children}</body>
    </html>
  );
}
