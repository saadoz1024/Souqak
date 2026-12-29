"use client";
import { createContext, useContext, type ReactNode } from "react";
import type { DashboardHomeProps } from "./home-contract";

const Connected = createContext(false);

/** Around the supplier's dashboard where the accounts are connected. Without them the stored quotes have no page to open. */
export function SupplierConnected({ children }: { children: ReactNode }) {
  return <Connected.Provider value={true}>{children}</Connected.Provider>;
}

/** The way from the sample dashboard to the quotes of the person's own store. The sample has a tab "Quotes", so the words differ. */
export function SupplierQuotesLink({ lang }: { lang: DashboardHomeProps["lang"] }) {
  if (!useContext(Connected)) return null;
  return <a className="dash-home-link" href="/supplier/quotes">{lang === "ar" ? "عروض أسعار متجرك" : "Your store's quotes"}</a>;
}
