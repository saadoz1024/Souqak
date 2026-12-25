// What the three pages "your application" do: /supplier/start, /factory/start and /investor/start differ only in their kind.
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { BusinessApplication, BusinessLoading, BusinessNotice } from "../../components/store/business-start";
import { StoreHeader } from "../../components/store/header";
import { startPage, startTitle, type BusinessKind } from "../../lib/business-start";
import type { Locale } from "../../lib/catalog";
import { businessStart } from "../../lib/server/business-start";
import { supplierHeader } from "../../lib/server/supplier-page";
import { pieces, storedLines } from "../../lib/shop-basket";

const locale = async (): Promise<Locale> => (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";
export type Search = Promise<Record<string, string | string[] | undefined>>;

export async function startMetadata(kind: BusinessKind): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + startTitle[kind][lang] };
}

/** The shop's header stands above it, not the dashboard's menu: before the approval no place in that menu opens. */
export async function BusinessStartPage({ kind, searchParams }: { kind: BusinessKind; searchParams: Search }) {
  const { store } = await searchParams, asked = typeof store === "string" ? store : "", lang = await locale();
  const here = startPage(kind) + (asked ? "?store=" + encodeURIComponent(asked) : "");
  return (
    <Suspense fallback={<><StoreHeader lang={lang} categories={[]} basket={null} visitor="closed" here={here} /><main><BusinessLoading lang={lang} kind={kind} /></main></>}>
      <Content lang={lang} kind={kind} asked={asked} here={here} />
    </Suspense>
  );
}

async function Content({ lang, kind, asked, here }: { lang: Locale; kind: BusinessKind; asked: string; here: string }) {
  const sent = await headers(), screen = await businessStart(sent, kind, asked);
  if (screen.kind === "signed_out") {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }
  const header = await supplierHeader(sent, screen.kind === "closed" || screen.kind === "failed" ? screen.kind : "open", here);
  return (
    <>
      <StoreHeader lang={lang} categories={header.categories} basket={header.first && pieces(storedLines(header.first, lang))} visitor={header.visitor} here={here} />
      <main>{screen.kind === "open" ? <BusinessApplication lang={lang} own={screen.start} /> : <BusinessNotice lang={lang} kind={kind} screen={screen} />}</main>
    </>
  );
}
