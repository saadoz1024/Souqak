import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { OpenEditor } from "../../../../../components/site-editor/open";
import { siteScreen } from "../../../../../lib/server/site-screen";

export const dynamic = "force-dynamic";
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Edit my website" : "سوقك | تعديل موقعي" };
}

/** The editor takes the whole window. Everything that is not an open website is told on the page before it. */
export default async function EditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { store } = await searchParams, asked = typeof store === "string" ? "?store=" + encodeURIComponent(store) : "";
  const screen = await siteScreen(await headers(), typeof store === "string" ? store : "");
  if (screen.kind === "signed_out") redirect("/sign-in?next=" + encodeURIComponent("/vendor/site/edit" + asked));
  if (screen.kind !== "open") redirect("/vendor/site" + asked);
  const { owner, store: id, name, draft, mayEdit, mayPublish, products } = screen;
  return <OpenEditor lang={await locale()} owner={owner} store={id} name={name} draft={draft} mayEdit={mayEdit} mayPublish={mayPublish} products={products} />;
}
