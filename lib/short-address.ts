// The short address of the Saudi National Address: four letters and four digits, such as ABCD1234. It goes on the parcel.
import type { Locale } from "./catalog.ts";

/** Whether an address can be saved without one. The server decides, see shortAddressRequired in lib/server/addresses.ts. */
export type ShortRule = "optional" | "required";

/** What was typed, written as the server keeps it: "abcd 1234" is ABCD1234. Null: it is not a short address. */
export function readShortAddress(typed: string): string | null {
  // Cleaned as the server does (saudiShortAddress in lib/server/own-records.ts): copied text can carry marks that nobody sees.
  // The last four bits of an Arabic digit are its value.
  const plain = typed.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, digit => String(digit.charCodeAt(0) & 15)).replace(/[\p{Cf}\s()-]/gu, "");
  // Looked at before it is written in capitals: other alphabets have letters that turn into these.
  return /^[A-Za-z]{4}[0-9]{4}$/.test(plain) ? plain.toUpperCase() : null;
}
/** Why it cannot be saved like this. Null: it can. */
export const whyNotShort = (typed: string, rule: ShortRule): "required" | "invalid" | null =>
  !typed.trim() ? rule === "required" ? "required" : null : readShortAddress(typed) ? null : "invalid";

export const shortAddressWords = (error: string, lang: Locale): string => error === "required"
  ? lang === "ar" ? "اكتب العنوان الوطني المختصر، فشركة التوصيل تحتاج إليه." : "Enter the short National Address. The delivery company needs it."
  : lang === "ar" ? "العنوان المختصر أربعة أحرف إنجليزية ثم أربعة أرقام، مثل ABCD1234." : "A short address has four letters, then four digits, such as ABCD1234.";
