import type { DraftDay, DraftErrors, DraftForm } from "./supplier-manufacturing-draft.ts";
import { lengthOf } from "./manufacturing-text.ts";

export const deliveryDayLimit = "2199-12-31";
export const deliveryNoteLimit = 2000;

/** A day that the calendar has, as the server takes it: YYYY-MM-DD from 2000 to 2199. */
function isDay(day: string): boolean {
  if (!/^2[01]\d\d-\d\d-\d\d$/.test(day)) return false;
  const date = new Date(day + "T00:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day);
}

/** What somebody typed as a day, in 0-9, Arabic or Persian digits: day, month and year, or the year first. "" when nothing is typed.
 * The year needs four digits: "1/3/27" could be meant in three ways. */
export function readDay(typed: string): string {
  // Copied text from the right brings marks that nobody sees.
  const plain = typed.replace(/[\u200E\u200F\u061C]/g, "").trim().replace(/[\u0660-\u0669\u06F0-\u06F9]/g, digit => String(digit.charCodeAt(0) & 15));
  if (!plain) return "";
  const parts = /^(\d{1,4})\s*([-/.])\s*(\d{1,2})\s*\2\s*(\d{1,4})$/.exec(plain);
  if (!parts) return "invalid";
  const [first, month, last] = [parts[1]!, parts[3]!, parts[4]!];
  const [year, date] = first.length === 4 ? [first, last] : [last, first];
  if (date.length > 2) return "invalid";
  const day = `${year}-${month.padStart(2, "0")}-${date.padStart(2, "0")}`;
  return isDay(day) ? day : "invalid";
}

/** SUP-019 owns this file: the checks of wishedOn, speed, packaging and requirements. checkDraft() calls it, whether or not the step is
 * open yet, so whatever a saved draft already holds must pass. The keys are the names of the fields.
 * Only this page refuses a day that is over. The server does so when a request is sent, and this page never sends one. */
export function checkDelivery(form: DraftForm, day: DraftDay): DraftErrors {
  const errors: DraftErrors = {}, { wishedOn } = form;
  if (wishedOn && !isDay(wishedOn)) errors.wishedOn = "invalid";
  // The saved day may have passed since. It stays, so that the other fields can still be changed.
  else if (wishedOn && wishedOn < day.today && wishedOn !== day.savedWish) errors.wishedOn = "past";
  const requirements = form.requirements.replace(/\r\n?/g, "\n").trim();
  if (/[\p{Cc}\p{Cs}\ufffd]/u.test(requirements.replaceAll("\n", ""))) errors.requirements = "invalid";
  else if (lengthOf(requirements) > deliveryNoteLimit) errors.requirements = "too_long";
  return errors;
}
