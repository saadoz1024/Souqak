import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Dashboard, type HeaderData } from "../../../../components/store/dashboard";
import { MyWebsite, SiteNotice } from "../../../../components/store/my-website";
import { publicSnapshot } from "../../../../lib/dashboard-server";
import { visibleLabels } from "../../../../lib/labels";
import { siteScreen } from "../../../../lib/server/site-screen";
import { shopVisitor } from "../../../../lib/visitor";

export const dynamic = "force-dynamic";
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | My website" : "سوقك | موقعي" };
}

/** The vendor's own website: how it stands, and the way into the editor. */
export default async function WebsitePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { store } = await searchParams, asked = typeof store === "string" ? store : "";
  const [lang, sent] = [await locale(), await headers()];
  const here = "/vendor/site" + (asked ? "?store=" + encodeURIComponent(asked) : "");
  const screen = await siteScreen(sent, asked);
  if (screen.kind === "signed_out") redirect("/sign-in?next=" + encodeURIComponent(here));

  const visitor: HeaderData["visitor"] = screen.kind === "closed" ? "closed" : screen.kind === "failed" ? "out" : "in";
  // The search box and the basket in the header need the shop's public list. Without it the page still works.
  const [products, { person, basket }] = await Promise.all([
    publicSnapshot(sent).then(snapshot => snapshot.query(new URLSearchParams()).items).catch(() => null),
    visitor === "in" ? shopVisitor(sent) : { person: null, basket: null },
  ]);
  return (
    <Dashboard lang={lang} current="site" header={{ products, categories: visibleLabels(products ?? []).categories, visitor, owner: person?.accountId ?? null, first: basket, here }}>
      {screen.kind === "open" ? <MyWebsite lang={lang} store={screen.store} name={screen.name} draft={screen.draft} open={screen.open} mayEdit={screen.mayEdit} />
        : <SiteNotice lang={lang} kind={screen.kind} stores={screen.kind === "choose" ? screen.stores : []} />}
    </Dashboard>
  );
}
