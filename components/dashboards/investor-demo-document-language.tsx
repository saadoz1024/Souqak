"use client";

import { useLayoutEffect } from "react";
import type { InvestorDemoLanguage } from "./investor-demo-shell";

export function InvestorDemoDocumentLanguage({ lang }: { lang: InvestorDemoLanguage }) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const previous = { lang: root.lang, dir: root.dir };
    root.lang = lang;
    root.dir = lang === "ar" ? "rtl" : "ltr";
    return () => { root.lang = previous.lang; root.dir = previous.dir; };
  }, [lang]);

  return null;
}
