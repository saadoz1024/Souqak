import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Dashboard, type HeaderData } from "../../../../components/store/dashboard";
import { StartLoading, StartNotice, VendorStart } from "../../../../components/store/vendor-start";
import type { Locale } from "../../../../lib/catalog";
import { publicSnapshot } from "../../../../lib/dashboard-server";
import { visibleLabels } from "../../../../lib/labels";
import { shownPicture } from "../../../../lib/product-picture";
import { startScreen } from "../../../../lib/server/vendor-start";
import { isApproved } from "../../../../lib/vendor-start";
import { shopVisitor } from "../../../../lib/visitor";
import { readOnboardingArtwork } from "../../../(dash)/vendor/onboarding/preview";

export const dynamic = "force-dynamic";
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Home" : "سوقك | الرئيسية" };
}

type Search = Promise<Record<string, string | string[] | undefined>>;

/** The vendor's first page: the application, then the steps before the store opens. */
export default async function StartPage({ searchParams }: { searchParams: Search }) {
  const { store } = await searchParams, asked = typeof store === "string" ? store : "";
  const lang = await locale();
  const here = "/vendor/start" + (asked ? "?store=" + encodeURIComponent(asked) : "");
  const waiting: HeaderData = { products: null, categories: [], visitor: "closed", owner: null, first: null, here };
  return (
    <Suspense fallback={<Dashboard lang={lang} current="home" header={waiting} phoneMenu><StartLoading lang={lang} /></Dashboard>}>
      <Content lang={lang} asked={asked} here={here} />
    </Suspense>
  );
}

async function Content({ lang, asked, here }: { lang: Locale; asked: string; here: string }) {
  const sent = await headers();
  const screen = await startScreen(sent, asked);
  if (screen.kind === "signed_out") redirect("/sign-in?next=" + encodeURIComponent(here));

  const visitor: HeaderData["visitor"] = screen.kind === "closed" ? "closed" : screen.kind === "failed" ? "out" : "in";
  // The search box and the basket in the header need the shop's public list. Without it the page still works.
  const [products, { person, basket }, demo] = await Promise.all([
    publicSnapshot(sent).then(snapshot => snapshot.query(new URLSearchParams()).items).catch(() => null),
    visitor === "in" ? shopVisitor(sent) : { person: null, basket: null },
    readOnboardingArtwork(sent),
  ]);
  // The registering pages exist only as a demo that saves nothing. The real app does not open them, so no button leads there.
  const documents = demo ? "/vendor/onboarding?lang=" + lang : null;
  // The drawings are private, and the repository is public: a server may have them in this folder, and Git never does.
  const art = { setup: shownPicture("/design/vendor-start/setup.webp"), store: shownPicture("/design/vendor-start/store.webp") };
  return (
    <Dashboard lang={lang} current="home" phoneMenu locked={screen.kind === "open" && !isApproved(screen.start) || screen.kind === "none"}
      header={{ products, categories: visibleLabels(products ?? []).categories, visitor, owner: person?.accountId ?? null, first: basket, here }}>
      {screen.kind === "open" ? <VendorStart lang={lang} start={screen.start} documents={documents} art={art} />
        : <StartNotice lang={lang} kind={screen.kind} stores={screen.kind === "choose" ? screen.stores : []} register={documents} />}
    </Dashboard>
  );
}
