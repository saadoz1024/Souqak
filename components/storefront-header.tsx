import type { ReactNode } from "react";
import type { Locale } from "../lib/catalog";

export function StorefrontLogo({ lang }: { lang: Locale }) {
  return (
    <a href="/" className="logo">
      <img alt={lang === "ar" ? "سوقك" : "Souqak"} src="/design/logo.svg" />
    </a>
  );
}

export function StorefrontHeader({ className, links, language, logo, search, actions }: {
  className?: string;
  links: ReactNode;
  language: ReactNode;
  logo: ReactNode;
  search: ReactNode;
  actions: ReactNode;
}) {
  return (
    <header className={className}>
      <div className="stripe">
        <div className="wrap between">
          {links}
          {language}
        </div>
      </div>
      <div className="wrap header">
        {logo}
        {search}
        <div className="actions">{actions}</div>
      </div>
    </header>
  );
}
