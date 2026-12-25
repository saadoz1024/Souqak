import type { Metadata } from "next";
import "@fontsource-variable/alexandria";
import "@fontsource-variable/inter";
import "./style.css";

export const metadata: Metadata = {
  title: "سوقك | Souqak",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      {/* Not in `metadata`: Next takes those lines away for a moment while a page is read again, and the browser then asks for a /favicon.ico that is not there. */}
      <head><link rel="icon" href="/design/logo.svg" /></head>
      <body>{children}</body>
    </html>
  );
}
