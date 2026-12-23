import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Dashboard } from "../../../../components/store/dashboard";
import { ApplyAgain, VendorDocuments } from "../../../../components/store/vendor-documents";
import { DocumentsNotice } from "../../../../components/store/vendor-start";
import { publicSnapshot } from "../../../../lib/dashboard-server";
import { visibleLabels } from "../../../../lib/labels";
import { documentsScreen } from "../../../../lib/server/vendor-documents";
import { shopVisitor } from "../../../../lib/visitor";

export const dynamic = "force-dynamic";
const here = "/vendor/documents";
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Documents" : "سوقك | المستندات" };
}

/** Where a vendor sends the documents. Souqak has not approved the vendor yet, so the menu is locked. */
export default async function DocumentsPage() {
  const lang = await locale(), sent = await headers();
  const screen = await documentsScreen(sent);
  if (screen.kind === "signed_out") redirect("/sign-in?next=" + encodeURIComponent(here));
  if (screen.kind === "home") redirect("/vendor/start");
  const visitor = screen.kind === "closed" ? "closed" : screen.kind === "failed" ? "out" : "in";
  const [products, { person, basket }] = await Promise.all([
    publicSnapshot(sent).then(snapshot => snapshot.query(new URLSearchParams()).items).catch(() => null),
    visitor === "in" ? shopVisitor(sent) : { person: null, basket: null },
  ]);
  return (
    <Dashboard lang={lang} current="home" phoneMenu locked
      header={{ products, categories: visibleLabels(products ?? []).categories, visitor, owner: person?.accountId ?? null, first: basket, here }}>
      {screen.kind === "open" ? <VendorDocuments lang={lang} account={screen.account} application={screen.application} />
        : screen.kind === "refused" ? <ApplyAgain lang={lang} account={screen.account} reason={screen.reason} />
          : <DocumentsNotice lang={lang} kind={screen.kind} />}
    </Dashboard>
  );
}
