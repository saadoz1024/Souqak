import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Dashboard } from "../../../../components/store/dashboard";
import { VendorPlan } from "../../../../components/store/vendor-plan";
import { StartNotice } from "../../../../components/store/vendor-start";
import { publicSnapshot } from "../../../../lib/dashboard-server";
import { visibleLabels } from "../../../../lib/labels";
import { planScreen } from "../../../../lib/server/vendor-plan";
import { shopVisitor } from "../../../../lib/visitor";

export const dynamic = "force-dynamic";
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Your plan" : "سوقك | باقتك" };
}

/** Where a vendor chooses a plan: for the application before Souqak approved it, and for the store afterwards. */
export default async function PlanPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { store } = await searchParams, asked = typeof store === "string" ? store : "";
  const lang = await locale(), sent = await headers(), query = asked ? "?store=" + encodeURIComponent(asked) : "", here = "/vendor/plan" + query;
  const screen = await planScreen(sent, asked);
  if (screen.kind === "signed_out") redirect("/sign-in?next=" + encodeURIComponent(here));
  if (screen.kind === "home") redirect("/vendor/start" + query);
  const visitor = screen.kind === "closed" ? "closed" : screen.kind === "failed" ? "out" : "in";
  const [products, { person, basket }] = await Promise.all([
    publicSnapshot(sent).then(snapshot => snapshot.query(new URLSearchParams()).items).catch(() => null),
    visitor === "in" ? shopVisitor(sent) : { person: null, basket: null },
  ]);
  return (
    <Dashboard lang={lang} current="home" phoneMenu locked={screen.kind === "open" && "application" in screen.of}
      header={{ products, categories: visibleLabels(products ?? []).categories, visitor, owner: person?.accountId ?? null, first: basket, here }}>
      {screen.kind === "open" ? <VendorPlan lang={lang} account={screen.account} of={screen.of} revision={screen.revision} plans={screen.plans} chosen={screen.chosen} />
        : <StartNotice lang={lang} kind={screen.kind} register={null} />}
    </Dashboard>
  );
}
