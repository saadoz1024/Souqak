"use client";
import { createContext, useCallback, useContext } from "react";
import type { Locale } from "../../lib/catalog";

/** The language of the editor's own words. The language of the store being written is `view` in ShopContext. */
export const EditorLang = createContext<Locale>("ar");
export const useWords = () => {
  const lang = useContext(EditorLang);
  return { lang, t: useCallback((ar: string, en: string) => lang === "ar" ? ar : en, [lang]) };
};
