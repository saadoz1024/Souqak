// The investment requests that a store received: what the pages ask for and send. No words of a screen here.
import { call, type Answer, type Send } from "./vendor-documents.ts";

export const states = ["new", "read", "answered", "declined", "withdrawn"] as const;
export const interests = ["partnership", "growth", "operating", "other"] as const;
export type State = typeof states[number];
export type Interest = typeof interests[number];

export type Enquiry = {
  id: string; interest: string; /** The investor's own words. Souqak reads no number out of them. */ amount: string; goal: string; message: string;
  state: string; revision: string; createdAt: string; /** The one conversation of this investor and this store. */ chat: string;
  investor?: { id: string; name: { ar: string; en: string } };
};
export type Filter = { state: State | ""; interest: Interest | ""; page: number };

/** The filter in an address. What the page does not offer counts as not chosen. */
export function readFilter(query: Record<string, string | string[] | undefined>): Filter {
  const one = (name: string) => typeof query[name] === "string" ? query[name].trim() : "", page = one("page");
  return { state: states.find(name => name === one("state")) ?? "", interest: interests.find(name => name === one("interest")) ?? "", page: /^[1-9]\d{0,5}$/.test(page) ? Number(page) : 1 };
}

/** The list, or one request of it. A request keeps the filter, so that the way back leads to the same place. */
export function address(store: string, { state, interest, page = 1 }: Partial<Filter>, enquiry = ""): string {
  const chosen = Object.entries({ store, state, interest, page: page > 1 ? String(page) : "" }).flatMap(([name, value]) => value ? [[name, value]] : []);
  return "/vendor/investment" + (enquiry && "/" + encodeURIComponent(enquiry)) + (chosen.length ? "?" + new URLSearchParams(chosen) : "");
}

/** Where the store writes to the investor. The page of the messages finds the conversation, or starts it with the first message. */
export const chatWith = (store: string, { chat }: Enquiry) => "/vendor/conversations?" + new URLSearchParams({ store, about: "investment", id: chat });

/** A declined or withdrawn request is over. */
export const canDecline = ({ state }: Enquiry) => state === "new" || state === "read" || state === "answered";

/** `open` marks a new request as read. The server answers the same step in the same way, so a lost answer is simply asked for again. */
export async function stepEnquiry(account: string, store: string, { id, revision }: Enquiry, action: "open" | "decline", send: Send = fetch): Promise<Answer<Enquiry>> {
  const ask = () => call<Enquiry>(send, account, `/api/vendor/investment/${encodeURIComponent(store)}/enquiries/${encodeURIComponent(id)}`, "POST", { action, ...(action === "decline" && { revision }) });
  const sent = await ask();
  return !sent.ok && sent.code === "unconfirmed" ? ask() : sent;
}
