import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { MessagesNotice } from "../../../../components/store/messages";
import { SupplierChoice, SupplierFrame, SupplierNotice } from "../../../../components/store/supplier-frame";
import { SupplierMessages } from "../../../../components/store/supplier-messages";
import type { Locale } from "../../../../lib/catalog";
import { chatAddress, problemWords, readAddress, type ChatAddress } from "../../../../lib/messages";
import { openSupplierChats, readChats } from "../../../../lib/server/messages-page";

export const dynamic = "force-dynamic";
const path = "/supplier/messages", title = { ar: "الدردشات", en: "Chats" };
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + title[lang] };
}

/** S008: the stored chats of one supplier store, to read. Who takes part in a chat is decided by the database. */
export default async function SupplierMessagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(name, value);
  const { show, find, chat } = readAddress(params), lang = await locale(), asked = params.get("store") ?? "";
  const address: ChatAddress = { show, find, chat, about: null };
  // This page starts no chat. A subject also leaves the address, or Back in the browser would bring it in again.
  if (["about", "kind", "id"].some(name => params.has(name))) redirect(asked ? chatAddress(path, asked, address) : path);
  return (
    <Suspense fallback={<SupplierFrame lang={lang} current="messages" signedIn={false}><SupplierNotice lang={lang} kind="loading" title={title} /></SupplierFrame>}>
      <Content lang={lang} asked={asked} address={address} />
    </Suspense>
  );
}

async function Content({ lang, asked, address }: { lang: Locale; asked: string; address: ChatAddress }) {
  const door = await openSupplierChats(await headers(), asked);
  if (door.kind === "signed_out") {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(asked ? chatAddress(path, asked, address) : path) + (ended ? "&ended=1" : ""));
  }
  if (door.kind === "open" && !asked) redirect(chatAddress(path, door.business.id, address));
  const frame = (content: React.ReactNode) => <SupplierFrame lang={lang} current="messages" signedIn={door.kind !== "closed" && door.kind !== "failed"} store={asked}>{content}</SupplierFrame>;
  if (door.kind === "choose") return frame(<SupplierChoice lang={lang} title={title} href={path} stores={door.stores} />);
  if (door.kind !== "open") return frame(<SupplierNotice lang={lang} kind={door.kind} title={title} />);

  const { member, business } = door, found = await readChats(member, address);
  if (found.kind === "messages_closed") return frame(<MessagesNotice lang={lang} words={problemWords("messages_closed", lang)} />);
  if (found.kind !== "open") return frame(<SupplierNotice lang={lang} kind={found.kind === "denied" ? "denied" : "failed"} title={title} />);
  return frame(<SupplierMessages key={business.id} lang={lang} desk={{ account: member.accountId, business: business.id }} path={path} own={business.name} address={address}
    list={found.list} page={found.page} opening={null} now={found.now} />);
}
