import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SupplierFactories } from "../../../../components/store/supplier-factories";
import { SupplierChoice, SupplierFrame, SupplierNotice } from "../../../../components/store/supplier-frame";
import { openSupplierFactories } from "../../../../lib/server/directories";
import { mayDraft } from "../../../../lib/server/manufacturing-draft-page";
import { openedFactory } from "../../../../lib/supplier-factories";
import { factoriesAddress } from "../../../../lib/supplier-manufacturing-draft";

export const dynamic = "force-dynamic";
const path = "/supplier/factories";
const title = { ar: "المصانع", en: "Factories" };
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + title[lang] };
}

export default async function FactoriesPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { store, factory } = await searchParams;
  const lang = await locale();
  const asked = typeof store === "string" ? store : "";
  const door = Array.isArray(store) ? { kind: "denied" } as const : await openSupplierFactories(await headers(), asked);
  if (door.kind === "signed_out") {
    const here = asked ? factoriesAddress(asked, typeof factory === "string" ? factory : "") : path;
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }
  if (door.kind === "open" && !asked) redirect(path + "?store=" + encodeURIComponent(door.store.id));

  return (
    <SupplierFrame lang={lang} current="factories" signedIn={door.kind !== "closed" && door.kind !== "failed"} store={door.kind === "open" ? door.store.id : undefined} catalogHeader={door.kind === "open"}>
      {door.kind === "choose" ? <SupplierChoice lang={lang} title={title} href={path} stores={door.stores} />
        : door.kind === "open" ? <SupplierFactories key={door.store.id} lang={lang} title={title[lang]} store={door.store.id} factories={door.items}
          open={openedFactory(door.items, factory)} mayDraft={mayDraft(door.store)} />
          : <SupplierNotice lang={lang} title={title} kind={door.kind} />}
    </SupplierFrame>
  );
}
