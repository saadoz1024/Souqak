import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SupplierChoice, SupplierFrame, SupplierNotice } from "../../../../components/store/supplier-frame";
import { SupplierHome } from "../../../../components/store/supplier-home";
import type { Locale } from "../../../../lib/catalog";
import { homeRights, readSupplierHome } from "../../../../lib/server/supplier-home";
import { openSupplier } from "../../../../lib/server/supplier-page";

export const dynamic = "force-dynamic";
const title = { ar: "الرئيسية", en: "Home" };
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;
const address = (store: string) => "/supplier/overview" + (store && "?" + new URLSearchParams({ store }));

export async function generateMetadata(): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + title[lang] };
}

/** S001, the supplier's home with the stored work of one store. /supplier/home leads here where the accounts are connected. */
export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { store } = await searchParams, lang = await locale();
  // A repeated store names none of them.
  if (Array.isArray(store)) return <SupplierFrame lang={lang} current="home" signedIn><SupplierNotice lang={lang} kind="denied" title={title} /></SupplierFrame>;
  const asked = store ?? "";
  return (
    <Suspense fallback={<SupplierFrame lang={lang} current="home" signedIn={false}><SupplierNotice lang={lang} kind="loading" title={title} /></SupplierFrame>}>
      <Content lang={lang} asked={asked} />
    </Suspense>
  );
}

async function Content({ lang, asked }: { lang: Locale; asked: string }) {
  const door = await openSupplier(await headers(), asked, ...homeRights);
  if (door.kind === "signed_out") {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(address(asked)) + (ended ? "&ended=1" : ""));
  }
  if (door.kind === "open" && !asked) redirect(address(door.business.id));
  const frame = (content: React.ReactNode) => <SupplierFrame lang={lang} current="home" signedIn={door.kind !== "closed" && door.kind !== "failed"} store={asked}>{content}</SupplierFrame>;
  if (door.kind === "choose") return frame(<SupplierChoice lang={lang} title={title} href="/supplier/overview" stores={door.stores} />);
  if (door.kind !== "open") return frame(<SupplierNotice lang={lang} kind={door.kind} title={title} />);

  const work = await readSupplierHome(door.member);
  if (typeof work === "string") return frame(<SupplierNotice lang={lang} kind={work} title={title} />);
  return frame(<SupplierHome lang={lang} store={door.business.id} storeName={door.business.name} work={work} />);
}
