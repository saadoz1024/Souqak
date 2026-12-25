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
  const number = written.replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))).replace(/[\s()‎‏-]/g, "");
  return /^\+?\d{3,15}$/.test(number) ? `tel:${number}` : null;
}
