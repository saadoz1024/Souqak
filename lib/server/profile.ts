// A person's own profile: read it, edit it, and confirm a new phone number with a code. Server only.
import { createHash, randomInt } from "node:crypto";
import { shopperPermits } from "../membership.ts";
import {
  call, createRoute, exactDigits, invalid, isKey, isRevision, record, refuse, saudiMobile, text, unexpected, wrong,
  type Errors, type FieldError, type Resolve, type Result, type Shopper,
} from "./own-records.ts";

const permission = "shopper.profile.own";

/** ISO 3166-1. The names in Arabic and English come from Intl.DisplayNames, which also knows codes that are
 * no country, such as ZZ. */
export const countries: readonly string[] = (
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ "
  + "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO "
  + "FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE "
  + "JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO "
  + "MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW "
  + "PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM "
  + "TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW").split(" ");
export const languages = ["ar", "en"] as const;
/** The fixed list of the registration page. */
export const interests = ["electronics", "fashion", "home", "sports", "beauty", "grocery", "toys"] as const;

/** What the person has not filled in is null. */
export type Profile = {
  revision: string;
  fullName: string | null;
  /** One of `countries`. */
  country: string | null;
  language: typeof languages[number] | null;
  /** Such as 2000-12-31. */
  birthDate: string | null;
  /** A number that was confirmed with a code, as +9665########. */
  phone: string | null;
  /** The address the person signs in with. The account changes it, not this form. */
  email: string | null;
  /** Three of `interests`, or null. */
  interests: typeof interests[number][] | null;
  /** When the account was confirmed, in UTC. Null for an account that is older than the profiles. */
  since: string | null;
};
type Saved = { profile: Profile };
const saved = (answer: Record<string, unknown>) => ({ profile: answer.profile as Profile });

/** A day that exists, from 1900 until today in Riyadh, which is three hours ahead of UTC all year. */
function birthDay(value: unknown): string | null {
  const day = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value) : null;
  // 30 February becomes a day in March, so the text must come back unchanged.
  if (!day || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== value) return null;
  const today = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
  return value >= "1900-01-01" && value <= today ? value : null;
}

const oneOf = (list: readonly string[]) => (value: unknown) =>
  typeof value === "string" && list.includes(value) ? value : null;
const readers: Record<string, (value: unknown) => string | null> = {
  country: oneOf(countries), language: oneOf(languages), birthDate: birthDay, phone: saudiMobile,
};
const removable: ReadonlySet<string> = new Set(["birthDate", "phone"]);

/** Checks only the fields that are given. An empty birth date or phone number removes it. */
export function validateProfile(input: unknown): { fields: Record<string, string | string[] | null> } | { errors: Errors } {
  const given = record(input);
  if (!given) return { errors: { profile: "invalid" } };
  const errors: [string, FieldError][] = unexpected(given, ["fullName", "interests", ...Object.keys(readers)]);
  const fields: Record<string, string | string[] | null> = {};
  if (Object.hasOwn(given, "interests")) {
    // Exactly three, or an empty list to remove them. Skipping the question sends nothing.
    const chosen = given.interests;
    if (chosen === null || (Array.isArray(chosen) && !chosen.length)) fields.interests = null;
    else if (Array.isArray(chosen) && chosen.length === 3 && new Set(chosen).size === 3
      && chosen.every(one => (interests as readonly unknown[]).includes(one))) fields.interests = chosen as string[];
    else errors.push(["interests", "invalid"]);
  }
  if (Object.hasOwn(given, "fullName")) {
    const name = text(given.fullName, 200);
    if ("value" in name) fields.fullName = name.value;
    else errors.push(["fullName", name.error]);
  }
  for (const [key, read] of Object.entries(readers)) {
    if (!Object.hasOwn(given, key)) continue;
    const value = read(given[key]);
    const error = wrong(given[key]);
    if (value !== null || (error === "required" && removable.has(key))) fields[key] = value;
    else errors.push([key, error]);
  }
  return errors.length ? { errors: Object.fromEntries(errors) } : { fields };
}

export async function readProfile({ accountId, query }: Shopper): Promise<Result<Saved>> {
  if (!shopperPermits(accountId, permission)) return refuse("denied");
  return call(query, "SELECT souqak.read_profile() AS answer", [], saved);
}

/** Changes only the given fields. `revision` is the version the person was looking at. A new phone number answers
 * `confirm_first` and nothing is saved: it needs a code, see requestPhoneCode. */
export async function editProfile({ accountId, query }: Shopper, revision: unknown, input: unknown):
  Promise<Result<Saved>> {
  if (!isRevision(revision)) return invalid({ revision: wrong(revision) });
  const checked = validateProfile(input);
  if ("errors" in checked) return invalid(checked.errors);
  if (!shopperPermits(accountId, permission)) return refuse("denied");
  return call(query, "SELECT souqak.change_profile($1::bigint,$2::jsonb) AS answer",
    [revision, JSON.stringify(checked.fields)], saved);
}

/** Keeps the readable address for the profile. For piece 2, after every sign-in and after a confirmed change of
 * address: the address as the account hashes it, trimmed and in lower case. The database keeps it only when its hash
 * is the one of this person's account. Any other text changes nothing. */
export async function rememberEmail({ accountId, query }: Shopper, email: string): Promise<void> {
  if (shopperPermits(accountId, permission)) await query("SELECT souqak.remember_email($1)", [email]);
}

/** Takes one code to a phone, and rejects when the message did not leave. */
export type SendSms = (phone: string, code: string) => Promise<unknown>;

// Only the person who asked, with the key of that request, can use the code.
const digest = (accountId: string, key: string, code: string) =>
  createHash("sha256").update([accountId, key, code].join(":")).digest("hex");

/** Sends a code to a number that is not in the profile yet. `key` is a new random UUID for every message the person
 * asks for, so a double click sends one. The newest code replaces the one before. Without `sendSms` nothing is sent. */
export async function requestPhoneCode({ accountId, query }: Shopper, sendSms: SendSms | null, key: unknown,
  phone: unknown): Promise<Result<{ phone: string }>> {
  if (!isKey(key)) return invalid({ key: wrong(key) });
  const number = saudiMobile(phone);
  if (!number) return invalid({ phone: wrong(phone) });
  if (!shopperPermits(accountId, permission)) return refuse("denied");
  if (!sendSms) return refuse("unavailable");
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const asked = await call(query, "SELECT souqak.request_phone_code($1::uuid,$2,$3) AS answer",
    [key, number, digest(accountId, key, code)], answer => answer.send === true);
  if (!asked.ok && asked.code !== "unconfirmed") return asked;
  if (asked.ok) {
    if (!asked.value) return { ok: true, value: { phone: number } };
    try {
      await sendSms(number, code);
      // Without the mark the same key would send once more, which the limits count.
      await query("SELECT souqak.mark_phone_code_sent($1::uuid)", [key]).catch(() => {});
      return { ok: true, value: { phone: number } };
    } catch (error) {
      // Only the code or name of the error: its text can quote the number.
      const { code: reason, name } = (error ?? {}) as { code?: unknown; name?: unknown };
      console.error("Profile: a code message was not sent", reason ?? name);
    }
  }
  // No message left, so the same key may ask again.
  await query("SELECT souqak.forget_phone_code($1::uuid)", [key]).catch(() => {});
  return refuse("unavailable");
}

/** The code from the message. Puts the number in the profile, once. */
export async function confirmPhone({ accountId, query }: Shopper, key: unknown, code: unknown): Promise<Result<Saved>> {
  if (!isKey(key)) return invalid({ key: wrong(key) });
  const typed = exactDigits(code, 6);
  if (!typed) return invalid({ code: wrong(code) });
  if (!shopperPermits(accountId, permission)) return refuse("denied");
  return call(query, "SELECT souqak.confirm_phone($1::uuid,$2) AS answer", [key, digest(accountId, key, typed)], saved);
}

/** What the profile shows of a person's orders. Money is in halalas. */
export type Purchases = { orders: number; products: number; paidMinor: number; currency: "SAR" };
/** Pieces 5 and 17 bring this function. Null means that nobody can say, never zero. */
export type CountPurchases = (shopper: Shopper) => Promise<Purchases | null>;

/** GET, and POST { revision, profile } with the changed fields. */
export function createProfile(resolve: Resolve, origin: string, countPurchases?: CountPurchases) {
  return createRoute(resolve, origin, {
    read: async (shopper, search) => {
      if (search.size) return invalid({ search: "not_supported" });
      const answer = await readProfile(shopper);
      if (!answer.ok) return answer;
      return { ok: true, value: { ...answer.value, purchases: await countPurchases?.(shopper) ?? null } };
    },
    write: async (shopper, input) => {
      const extra = unexpected(input, ["revision", "profile"]);
      return extra.length ? invalid(Object.fromEntries(extra)) : editProfile(shopper, input.revision, input.profile);
    },
  });
}

/** POST { key, phone } asks for a code. POST { key, code } gives it back and answers with the profile. */
export function createPhoneCodes(resolve: Resolve, origin: string, sendSms: SendSms | null) {
  return createRoute(resolve, origin, {
    write: async (shopper, input) => {
      const confirming = Object.hasOwn(input, "code");
      const extra = unexpected(input, ["key", confirming ? "code" : "phone"]);
      if (extra.length) return invalid(Object.fromEntries(extra));
      return confirming ? confirmPhone(shopper, input.key, input.code)
        : requestPhoneCode(shopper, sendSms, input.key, input.phone);
    },
  });
}
