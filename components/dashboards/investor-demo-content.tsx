"use client";

import { useLayoutEffect } from "react";
import { InvestorDemoAnalytics, InvestorDemoComparison } from "./investor-demo-analysis";
import { InvestorDemoChat } from "./investor-demo-chat";
import { InvestorDemoDirectory, InvestorDemoPortfolio } from "./investor-demo-portfolio";
import { investorDemoHref, type InvestorDemoLanguage, type InvestorDemoView } from "./investor-demo-shell";

export function InvestorDemoContent({ lang, view, chatBrand }: {
  lang: InvestorDemoLanguage;
  view: InvestorDemoView;
  chatBrand?: string;
}) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const previous = { lang: root.lang, dir: root.dir };
    root.lang = lang;
    root.dir = lang === "ar" ? "rtl" : "ltr";
    return () => { root.lang = previous.lang; root.dir = previous.dir; };
  }, [lang]);

  const hrefFor = (destination: InvestorDemoView) => investorDemoHref(destination, lang);
  switch (view) {
    case "portfolio": return <InvestorDemoPortfolio lang={lang} hrefFor={hrefFor} />;
    case "directory": return <InvestorDemoDirectory lang={lang} hrefFor={hrefFor} />;
    case "chat": return <InvestorDemoChat lang={lang} brandArtwork={chatBrand} />;
    case "comparison": return <InvestorDemoComparison lang={lang} hrefFor={hrefFor} />;
    case "analytics": return <InvestorDemoAnalytics lang={lang} hrefFor={hrefFor} />;
  }
}
