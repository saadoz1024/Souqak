// How one field is checked. No server parts, so that a page can check with the same rules before it saves.
import type { Text } from "./catalog.ts";

export type FieldError =
  | "required" | "invalid" | "too_long" | "too_many" | "not_supported" | "taken" | "duplicate";
export type Errors = Record<string, FieldError>;
export type Fields = Record<string, unknown>;

/** A rule answers the cleaned value, or errors by path. The empty path is the field itself. */
export type Checked = { value: unknown } | { errors: Errors };
export type Rule = (raw: unknown) => Checked;

export const ok = (value: unknown): Checked => ({ value });
export const wrong = (code: FieldError): Checked => ({ errors: { "": code } });
export const isEmpty = (raw: unknown) =>
  raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "");

export const required = (rule: Rule): Rule => raw => isEmpty(raw) ? wrong("required") : rule(raw);
export const optional = (rule: Rule, fallback: unknown = null): Rule =>
  raw => isEmpty(raw) ? ok(fallback) : rule(raw);
export const matching = (pattern: RegExp): Rule => raw =>
  typeof raw === "string" && pattern.test(raw.trim()) ? ok(raw.trim()) : wrong("invalid");
export const oneOf = (...names: readonly string[]): Rule => raw =>
  typeof raw === "string" && names.includes(raw) ? ok(raw) : wrong("invalid");
export const yesNo: Rule = raw => typeof raw === "boolean" ? ok(raw) : wrong("invalid");
export const whole = (min: number, max: number = Number.MAX_SAFE_INTEGER): Rule => raw =>
  typeof raw === "number" && Number.isSafeInteger(raw) && raw >= min && raw <= max ? ok(raw) : wrong("invalid");
export const between = (min: number, max: number): Rule => raw =>
  typeof raw === "number" && raw >= min && raw <= max ? ok(raw) : wrong("invalid");

/** Text that people write. Invisible direction marks come along when text is pasted, so they go. */
export const text = (limit: number, lines = false): Rule => raw => {
  if (typeof raw !== "string") return wrong("invalid");
  const value = raw.replace(/[\p{Bidi_Control}\uFEFF]/gu, "").replace(/\r\n?/g, "\n").trim();
  if (/[\p{Cs}\uFFFD]/u.test(value) || (lines ? /[^\P{Cc}\n\t]/u : /\p{Cc}/u).test(value)) return wrong("invalid");
  return value.length > limit ? wrong("too_long") : ok(value);
};

export const slug = matching(/^(?=.{1,80}$)[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const country = matching(/^[A-Z]{2}$/);
export const phone: Rule = raw => typeof raw === "string"
  ? matching(/^\+[1-9][0-9]{6,14}$/)(raw.replace(/[\s()-]/g, "")) : wrong("invalid");
export const email = matching(/^(?=.{3,254}$)[^\s@]+@[^\s@]+\.[^\s@]+$/);

/** Checks an object field by field and reports every wrong one. `partial` leaves absent fields out. */
export const shape = (rules: Record<string, Rule>, partial = false): Rule => raw => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return wrong("invalid");
  const given = new Map(Object.entries(raw));
  const errors: [string, FieldError][] = [];
  const values: [string, unknown][] = [];
  for (const key of given.keys()) if (!Object.hasOwn(rules, key)) errors.push([key, "not_supported"]);
  for (const [key, rule] of Object.entries(rules)) {
    if (partial && !given.has(key)) continue;
    const checked = rule(given.get(key));
    if ("value" in checked) values.push([key, checked.value]);
    else for (const [path, code] of Object.entries(checked.errors)) errors.push([path ? `${key}.${path}` : key, code]);
  }
  // fromEntries defines own properties, so a key such as __proto__ is reported like any other.
  return errors.length ? { errors: Object.fromEntries(errors) } : ok(Object.fromEntries(values));
};

/** Two equal items are a mistake in a list of ids, and fine where people write: `twice`. */
export const list = (rule: Rule, limit: number, twice = false): Rule => raw => {
  if (!Array.isArray(raw)) return wrong("invalid");
  if (raw.length > limit) return wrong("too_many");
  const errors: [string, FieldError][] = [];
  const values = raw.map((item, place) => {
    const checked = rule(item);
    if ("value" in checked) return checked.value;
    for (const [path, code] of Object.entries(checked.errors)) errors.push([path ? `${place}.${path}` : `${place}`, code]);
  });
  if (errors.length) return { errors: Object.fromEntries(errors) };
  if (twice) return ok(values);
  const seen = new Set(values.map(value => JSON.stringify(value)));
  return seen.size === values.length ? ok(values) : wrong("duplicate");
};

/** Arabic and English. The vendor's forms show one box, so one language is enough there. */
export const eitherLanguage = (limit: number, lines = false): Rule => raw => {
  const one = optional(text(limit, lines), "");
  const checked = shape({ ar: one, en: one })(raw);
  if ("errors" in checked) return checked;
  const { ar, en } = checked.value as Text;
  return ar || en ? checked : wrong("required");
};
export const bothLanguages = (limit: number, lines = false): Rule =>
  shape({ ar: required(text(limit, lines)), en: required(text(limit, lines)) });

/** A rule for the whole object, asked only once every field is right. */
export const also = (rule: Rule, look: (value: Fields) => Errors): Rule => raw => {
  const checked = rule(raw);
  if ("errors" in checked) return checked;
  const errors = look(checked.value as Fields);
  return Object.keys(errors).length ? { errors } : checked;
};

export function check(rule: Rule, raw: unknown, name: string): { value: Fields } | { errors: Errors } {
  const checked = isEmpty(raw) ? wrong("required") : rule(raw);
  if ("value" in checked) return { value: checked.value as Fields };
  return { errors: Object.fromEntries(Object.entries(checked.errors).map(([path, code]) => [path || name, code])) };
}
