// Shared by the store settings and the stored content: field rules, the call to the database and the
// checks every request passes. Server only.
import type { Text } from "../catalog.ts";
import { isEmpty, wrong, type Errors, type FieldError, type Fields, type Rule } from "../field-rules.ts";
import type { Closed } from "./access-switches.ts";
import { publicProducts } from "./catalog-search.ts";
import { isCommitUnknown, type Query } from "./db.ts";
import { failed, readJson, refuse as refuseRequest, stop } from "./route.ts";

export * from "../field-rules.ts";

/** `unconfirmed`: saved or not, nobody knows. The person looks before trying again. */
export type Failure =
  | "denied" | "missing" | "stale" | "published" | "in_use" | "store_unseen" | "unconfirmed" | "unavailable" | Closed;
export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; code: "invalid"; errors: Errors }
  | { ok: false; code: Failure; revision?: string };

export const invalid = (errors: Errors) => ({ ok: false, code: "invalid", errors }) as const;
export const refuse = (code: Failure) => ({ ok: false, code }) as const;

/** The version a person was looking at. 0 stands for "nothing saved yet". */
export const isRevision = (value: unknown): value is string =>
  typeof value === "string" && /^(?:0|[1-9][0-9]{0,15})$/.test(value);
export const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
/** Made by the browser once per form, so that a double click makes one row. */
export const isKey = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);

/** What a visitor reads: the other language where one is empty. */
export function shown(value: unknown): Text | null {
  const { ar, en } = (value ?? {}) as Partial<Text>;
  return ar || en ? { ar: ar || en!, en: en || ar! } : null;
}

// ---------------------------------------------------------------- Database

export const toColumns = (fields: Fields): Fields => Object.fromEntries(Object.entries(fields)
  .map(([key, value]) => [key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`), value]));

/** Names as in the rest of the API, versions as text, times in UTC. The store is known to the caller. */
export const fromColumns = (row: Fields): Fields => Object.fromEntries(Object.entries(row)
  .filter(([key]) => key !== "merchant_id")
  .map(([key, value]) => [key.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase()),
    key === "revision" ? String(value) : key.endsWith("_at") ? utc(value) : value]));

export const utc = (value: unknown) => typeof value === "string" ? new Date(value).toISOString() : null;

export const lines = (value: unknown) =>
  (value as Fields[]).map(line => ({ ...line, at: utc(line.at) }));

const failures: ReadonlySet<unknown> = new Set(["denied", "missing", "stale", "published", "in_use", "store_unseen"]);
const fieldOutcomes: ReadonlySet<unknown> = new Set(["taken", "too_many", "duplicate"]);

/** Runs one statement that answers `{ outcome, ... }`. `field` is where a refused value is shown. */
export async function call<T>(query: Query, sql: string, values: unknown[], pick: (answer: Fields) => T,
  field = ""): Promise<Result<T>> {
  try {
    const { rows } = await query(sql, values);
    const answer = rows[0]?.answer as Fields | undefined;
    if (rows.length !== 1 || !answer) return refuse("unavailable");
    const { outcome, revision } = answer;
    if (outcome === "ok") return { ok: true, value: pick(answer) };
    if (outcome === "incomplete")
      return invalid(Object.fromEntries((answer.fields as string[]).map(name => [name, "required" as const])));
    if (fieldOutcomes.has(outcome)) return invalid({ [field]: outcome as FieldError });
    // A file or record that is not there or not theirs: the answer names the box it was given in.
    if (outcome === "wrong") return invalid({ [answer.field as string]: "invalid" });
    if (!failures.has(outcome)) return refuse("unavailable");
    return { ok: false, code: outcome as Failure, ...(typeof revision === "string" && { revision }) };
  } catch (error) {
    // Database detail stays out of the answer.
    return refuse(isCommitUnknown(error) ? "unconfirmed" : "unavailable");
  }
}

/** Cards of products that are public at this moment, in the order given. */
export async function productCards(guest: Query, slugs: readonly string[]) {
  if (!slugs.length) return [];
  const place = new Map(slugs.map((slug, index) => [slug, index]));
  return (await publicProducts(guest, slugs)).sort((a, b) => place.get(a.slug)! - place.get(b.slug)!);
}

// ---------------------------------------------------------------- Requests

const usualLimit = 131_072;

/** The order of docs/CODE-STYLE.md: method, own site, signed in, readable input, then the work.
 * `origin` is configured. Never derive it from a request header. */
export async function receive<Asker>(request: Request, origin: string, methods: readonly string[],
  resolve: () => Promise<Asker | null>, work: (asker: Asker, input: Fields | null) => Promise<Response>,
  bodyLimit = usualLimit,
): Promise<Response> {
  const stopped = stop(request, origin, methods);
  if (stopped) return stopped;
  try {
    const asker = await resolve();
    if (!asker) return refuseRequest(401, "signed_out");
    if (request.method !== "POST") return await work(asker, null);
    if (new URL(request.url).search) return refuseRequest(400, "invalid");
    const input = await readJson(request, bodyLimit);
    return input instanceof Response ? input : await work(asker, input);
  } catch (error) {
    return failed(error);
  }
}

/** Reports keys the action does not know, so that a typing mistake in a screen is never ignored. */
export function unexpected(input: Fields, ...known: readonly string[]): Errors | null {
  const extra = Object.keys(input).filter(key => !known.includes(key));
  return extra.length ? Object.fromEntries(extra.map(key => [key, "not_supported" as const])) : null;
}

/** The search part of a public address, or null when it holds something unknown or twice. */
export function searchOf(request: Request, ...known: readonly string[]): Record<string, string> | null {
  const search = new URL(request.url).searchParams;
  const found = [...search.entries()];
  return found.every(([key]) => known.includes(key)) && new Set(search.keys()).size === found.length
    ? Object.fromEntries(found) : null;
}
