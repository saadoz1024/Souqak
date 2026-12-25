// What the three pages of the chats (V036, S008, I006) draw inside their own frame.
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Messages, MessagesNotice } from "../../components/store/messages";
import type { Locale } from "../../lib/catalog";
import { chatAddress, problemWords, readAddress, type ChatAddress } from "../../lib/messages";
import { readChats } from "../../lib/server/messages-page";
import type { Business, Member } from "../../lib/server/request";

export const title = { ar: "الدردشات", en: "Chats" };
export const locale = async (): Promise<Locale> => (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";

export async function chatsMetadata(): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + title[lang] };
}

export type Query = Promise<Record<string, string | string[] | undefined>>;
/** `here`: this page with everything chosen, for the way back from the sign-in page. */
export async function readQuery(searchParams: Query, path: string): Promise<{ asked: string; address: ChatAddress; here: string }> {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(name, value);
  const asked = params.get("store") ?? "", address = readAddress(params);
  return { asked, address, here: asked ? chatAddress(path, asked, address) : path };
}

/** `quote`: where "Create a quote" leads (S008). */
export async function Chats({ lang, member, business, path, address, quote }: { lang: Locale; member: Member; business: Business; path: string; address: ChatAddress; quote?: string }) {
  const found = await readChats(member, address);
  if (found.kind === "moved") redirect(chatAddress(path, business.id, { ...address, about: null, chat: found.chat }));
  if (found.kind !== "open") return <MessagesNotice lang={lang} words={problemWords(found.kind, lang)} again={found.kind === "failed"} />;
  return <Messages lang={lang} desk={{ account: member.accountId, business: business.id }} path={path} own={business.name} address={address}
    list={found.list} page={found.page} opening={found.opening} now={found.now} quote={quote} />;
}
