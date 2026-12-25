// Checking what arrives, and asking the database, for categories, attributes and product options.
// Server only.
import { isCommitUnknown } from "./db.ts";
import type { Member } from "./request.ts";
import type { Result } from "./route.ts";

/** The member from lib/server/request.ts. Never take any of it from the caller's input. */
export type Actor = Pick<Member, "accountId" | "merchantId" | "memberships" | "query">;

export type FieldError = "required" | "invalid" | "too_long" | "too_many" | "below_price" | "not_supported";
export type Errors = Record<string, FieldError>;

export const invalid = (errors: Record<string, string>) => ({ ok: false, code: "invalid", errors }) as const;
export const refuse = (code: string) => ({ ok: false, code }) as const;

const failures: ReadonlySet<string> = new Set(["denied", "missing", "stale", "archived", "used", "in_use",
  "stock_changed"]);

/** Runs one database function that answers `{ outcome, ... }`. */
export async function call<T>(actor: Pick<Actor, "query">, sql: string, params: unknown[],
  pick: (answer: Record<string, unknown>) => T): Promise<Result<T>> {
  try {
    const { rows } = await actor.query(sql, params);
    const answer = rows[0]?.answer as Record<string, unknown> | undefined;
    if (rows.length !== 1 || !answer) return refuse("unavailable");
    const { outcome, revision, id, errors } = answer;
    if (outcome === "ok") return { ok: true, value: pick(answer) };
    if (outcome === "invalid") return invalid(errors as Record<string, string>);
    if (typeof outcome !== "string" || !failures.has(outcome)) return refuse("unavailable");
    // `field` names what is in the way: the value or term in use, or the stock line that changed.
    const field = typeof id === "string" ? id : errors ? Object.keys(errors as object)[0] : undefined;
    return { ok: false, code: outcome, ...(typeof revision === "string" && { revision }), ...(field && { field }) };
  } catch (error) {
    if (isCommitUnknown(error)) return refuse("unconfirmed");
    // The text of a database error can quote what a person typed, so only its code is logged.
    console.error("Catalogue: database error", (error as { code?: unknown } | null)?.code ?? "without a code");
    return refuse("unavailable");
  }
}

const uuid = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
export const keyPattern = new RegExp(`^${uuid}$`);
export const isPrefixed = (value: unknown, prefix: "t" | "a" | "v" | "f"): value is string =>
  typeof value === "string" && new RegExp(`^${prefix}-${uuid}$`).test(value);
export const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
/** A version that the person was looking at. "0": nothing was ever saved. */
export const isRevision = (value: unknown): value is string =>
  typeof value === "string" && /^(0|[1-9][0-9]{0,17})$/.test(value);
export const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

// Control characters, halves of a surrogate pair and the replacement character.
const unprintable = /[\p{Cc}\p{Cs}\uFFFD]/u;

/** Collects what is wrong, field by field. */
export function checker() {
  const errors: Errors = {};
  const note = (field: string, error: FieldError) => { errors[field] ??= error; };

  /** Trimmed text, or null when nothing was written. `lines` allows line breaks. */
  function text(field: string, value: unknown, limit: number, required = false, lines = false): string | null {
    const trimmed = typeof value === "string" ? value.trim() : value;
    if (trimmed === undefined || trimmed === null || trimmed === "") {
      if (required) note(field, "required");
      return null;
    }
    if (typeof trimmed !== "string" || unprintable.test(lines ? trimmed.replace(/[\r\n]/g, "") : trimmed)) {
      note(field, "invalid");
    } else if (trimmed.length > limit) note(field, "too_long");
    else return trimmed;
    return null;
  }
  /** A name in Arabic, in English or in both, as nameAr and nameEn. The missing one stays empty: nobody copies the
   * other one into it. */
  function pair(at: string, line: Record<string, unknown>, name: string, limit: number, lines = false): Record<string, string> {
    const keys = [`${name}Ar`, `${name}En`];
    const found = keys.map(key => [key, text(at + key, line[key], limit, false, lines) ?? ""] as const);
    if (keys.every(key => String(line[key] ?? "").trim() === "")) note(`${at}${name}Ar`, "required");
    return Object.fromEntries(found);
  }
  /** A whole number in the range, or null when none was given. */
  function whole(field: string, value: unknown, least: number, most: number, required = false): number | null {
    if (value === undefined || value === null) {
      if (required) note(field, "required");
    } else if (typeof value !== "number" || !Number.isSafeInteger(value) || value < least || value > most) {
      note(field, "invalid");
    } else return value;
    return null;
  }
  function id(field: string, value: unknown, prefix: "t" | "a" | "v" | "f", required = false): string | null {
    if (value === undefined || value === null || value === "") {
      if (required) note(field, "required");
    } else if (!isPrefixed(value, prefix)) note(field, "invalid");
    else return value;
    return null;
  }
  /** The lines of a list, each an object with only the known names. */
  function list(field: string, value: unknown, most: number, names: readonly string[]): Record<string, unknown>[] {
    if (!Array.isArray(value)) note(field, value === undefined ? "required" : "invalid");
    else if (value.length > most) note(field, "too_many");
    else {
      return value.map((line, n) => {
        if (!isObject(line)) { note(`${field}.${n}`, "invalid"); return {}; }
        only(`${field}.${n}.`, line, names);
        return line;
      });
    }
    return [];
  }
  function only(start: string, input: Record<string, unknown>, names: readonly string[]) {
    for (const key of Object.keys(input)) if (!names.includes(key)) note(start + key, "not_supported");
  }
  return { errors, note, text, pair, whole, id, list, only, failed: () => Object.keys(errors).length > 0 };
}
