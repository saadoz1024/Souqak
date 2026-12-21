import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/alexandria";

export const metadata: Metadata = {
  title: "V026 | إنشاء فئة جديدة | Souqak fixture",
  robots: { index: false, follow: false },
  icons: { icon: "data:," },

};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
