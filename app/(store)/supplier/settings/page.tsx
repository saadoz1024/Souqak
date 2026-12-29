import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SupplierChoice, SupplierFrame, SupplierNotice } from "../../../../components/store/supplier-frame";
import { SupplierSettings } from "../../../../components/store/supplier-settings";
import type { Locale } from "../../../../lib/catalog";
import { openSupplier } from "../../../../lib/server/supplier-page";
import { maySaveThreshold, readThreshold } from "../../../../lib/server/supplier-stock";
import { settingsAddress } from "../../../../lib/supplier-inventory";

export const dynamic = "force-dynamic";
const title = { ar: "إعدادات المتجر", en: "Store settings" };
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + title[lang] };
}

/** The supplier's settings. Today one of them: from how many pieces down a product is low (owner, 29 December 2026). */
export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { store } = await searchParams, asked = typeof store === "string" ? store : "", lang = await locale();
  return (
    <Suspense fallback={<SupplierFrame lang={lang} current="settings" signedIn={false}><SupplierNotice lang={lang} kind="loading" title={title} /></SupplierFrame>}>
      <Content lang={lang} asked={asked} />
    </Suspense>
  );
}

async function Content({ lang, asked }: { lang: Locale; asked: string }) {
  // The threshold is read with the rights of the list that it is for.
  const door = await openSupplier(await headers(), asked, "supplier.catalog.read");
  if (door.kind === "signed_out") {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(asked ? "/supplier/settings?" + new URLSearchParams({ store: asked }) : "/supplier/settings") + (ended ? "&ended=1" : ""));
  }
  if (door.kind === "open" && !asked) redirect(settingsAddress(door.business.id));
  const frame = (content: React.ReactNode) => <SupplierFrame lang={lang} current="settings" signedIn={door.kind !== "closed" && door.kind !== "failed"} store={asked}>{content}</SupplierFrame>;
  if (door.kind === "choose") return frame(<SupplierChoice lang={lang} title={title} href="/supplier/settings" stores={door.stores} />);
  if (door.kind !== "open") return frame(<SupplierNotice lang={lang} kind={door.kind} title={title} />);

  const { member, business } = door, found = await readThreshold(member);
  if (!found.ok) return frame(<SupplierNotice lang={lang} kind={found.code === "denied" ? "denied" : "failed"} title={title} />);
  // The language switch reads the page again and keeps its state. What one person typed must not be saved by the next.
  return frame(<SupplierSettings key={member.accountId + " " + business.id} lang={lang} account={member.accountId} store={business.id} storeName={business.name} threshold={found.value} mayEdit={maySaveThreshold(member)} />);
}
