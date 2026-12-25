// What the help pages and the footer show: topics, answers and ways to reach us, as lib/server/content.ts gives them.
import type { Locale } from "./catalog.ts";

export type Words = Readonly<Record<Locale, string>>;
export type HelpTopic = Readonly<{ id: string; icon: string; title: Words; text: Words | null }>;
export type HelpArticle = Readonly<{ id: string; topicId: string; title: Words; body: Words }>;
export type HelpContact = Readonly<{
  slot: "help-email" | "help-phone"; contact: string; title: Words; hours: Words | null;
}>;

/** The most letters the server searches for. */
export const longestSearch = 100;

/** What opens the mail or the phone, or null when staff wrote something that is neither. */
export function contactLink({ slot, contact }: HelpContact): string | null {
  const written = contact.trim();
  if (slot === "help-email") return /^[^\s@?&]+@[^\s@?&]+\.[^\s@?&]+$/.test(written) ? `mailto:${written}` : null;
  const number = written.replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))).replace(/[\s()\u200e\u200f-]/g, "");
  return /^\+?\d{3,15}$/.test(number) ? `tel:${number}` : null;
}

/** The most answers the server gives at once. */
export const mostAnswers = 50;

/** What somebody searches for, from the address. Empty means that they search for nothing. */
export const helpWords = (asked: string | string[] | undefined): string =>
  ([asked].flat()[0] ?? "").replace(/\s+/g, " ").trim().slice(0, longestSearch).trim();

export type HelpIcon = "truck" | "box" | "person" | "tools" | "return" | "card" | "question";
const icons: [HelpIcon, RegExp][] = [
  ["return", /\b(returns?|refunds?|undo)\b/],
  ["truck", /\b(shipping|shipments?|delivery|deliveries|trucks?)\b/],
  ["card", /\b(payments?|pay|billing|bills?|invoices?|cards?|wallet)\b/],
  ["box", /\b(orders?|box|boxes|packages?|parcels?)\b/],
  ["person", /\b(accounts?|person|users?|profile)\b/],
  ["tools", /\b(technical|tech|tools?|wrench|settings|support)\b/],
];
/** Staff write the name of an icon freely. One that nobody drew becomes a question mark. */
export const helpIcon = (name: string): HelpIcon => icons.find(([, known]) => known.test(name))?.[0] ?? "question";
