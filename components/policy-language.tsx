"use client";

import type { Locale } from "../lib/catalog";

export function PolicyLanguage({ lang }: { lang: Locale }) {
  const next = lang === "ar" ? "en" : "ar";

  function changeLanguage() {
    document.cookie = `souqak-lang=${next}; Path=/; SameSite=Lax; Max-Age=31536000`;
    window.location.reload();
  }

  return (
    <button type="button" lang={next} onClick={changeLanguage}>
      {next === "en" ? "English" : "العربية"}
    </button>
  );
}
