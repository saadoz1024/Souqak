// What the pages of the chats (V036, S008, I006) read before they are drawn. Server only.
import type { ChatAddress } from "../messages.ts";
import { listConversations, lookUp, messagesOpen, readConversation, type Actor, type List, type Opening, type Page } from "./messages.ts";
import { app } from "./request.ts";
import type { SupplierDoor } from "./supplier-page.ts";

/** Who is here, and for which business of this side they write. Like openSupplier, which knows only one right. */
export async function openChats(headers: Headers, asked: string, side: "supplier" | "investor", open = app): Promise<SupplierDoor> {
  try {
    const running = await open();
    if (!running) return { kind: "closed" };
    const businesses = await running.who.businesses(headers);
    if (!businesses) return { kind: "signed_out" };
    // The right to read messages is the same for every kind of business. A person may have a shop and an investor's account.
    const mine = businesses.filter(({ permissions }) => permissions.includes("business.message.read") && permissions.some(name => name.startsWith(side + ".")));
    if (!asked && mine.length > 1) return { kind: "choose", stores: mine.map(({ id, name }) => ({ id, name })) };
    const business = asked ? mine.find(({ id }) => id === asked) : mine[0];
    if (!business) return { kind: "denied" };
    const member = await running.who.member(headers, business.id);
    return member ? { kind: "open", member, business } : { kind: "signed_out" };
  } catch (error) {
    console.error("A page of the chats could not be opened:", (error as { code?: unknown } | null)?.code ?? "without a code");
    return { kind: "failed" };
  }
}

export type Chats =
  | { kind: "messages_closed" | "denied" | "failed" }
  /** There is a chat about this subject already. */
  | { kind: "moved"; chat: string }
  | { kind: "open"; list: List; page: Page | null; opening: Opening | null; now: number };

/** The database checks the rights. A chat that cannot be read leaves `page` empty: the page asks again and says why. */
export async function readChats(member: Actor, { show, find, chat, about }: ChatAddress, env: Record<string, string | undefined> = process.env): Promise<Chats> {
  if (!messagesOpen(env)) return { kind: "messages_closed" };
  const list = await listConversations(member, { show, ...(find && { find }) });
  if (!list.ok) return { kind: list.code === "denied" ? "denied" : "failed" };
  const page = chat ? await readConversation(member, chat) : null;
  const opening = !chat && about ? await lookUp(member, about) : null;
  if (opening?.ok && opening.value.conversation) return { kind: "moved", chat: opening.value.conversation };
  return { kind: "open", list: list.value, page: page?.ok ? page.value : null, opening: opening?.ok ? opening.value : null, now: Date.now() };
}
