// What the website editor asks of the server, and how it keeps two versions apart. No server parts in here.
import type { Locale, Text } from "./catalog.ts";
import type { Errors } from "./field-rules.ts";
import { forAccount } from "./for-account.ts";
import type { SitePage } from "./site-blocks.ts";
import { checkSitePage } from "./site-check.ts";

/** The draft as `GET /api/vendor/site/{store}/home` answers it. Revision "0": there is none yet. */
export type Draft = { revision: string; data: SitePage | null; savedAt: string | null; live: string | null };

/** `unsure`: no answer came, so nobody knows whether it was saved. Saving again finds out and is safe. */
export type Refusal = "denied" | "signed_out" | "other_account" | "unsure" | "failed";
export type Saved =
  | { kind: "saved"; revision: string }
  /** Somebody else saved first. Nothing of this person is stored, and nothing of theirs is lost. */
  | { kind: "stale"; theirs: Draft }
  | { kind: "invalid"; errors: Errors }
  | { kind: "refused"; why: Refusal };
type Send = (address: string, init: RequestInit) => Promise<Response>;

const ordered = (value: unknown): unknown => Array.isArray(value) ? value.map(ordered)
  : value && typeof value === "object" ? Object.fromEntries(Object.entries(value)
    .filter(([, one]) => one !== undefined && one !== null).sort(([a], [b]) => a < b ? -1 : 1).map(([key, one]) => [key, ordered(one)]))
  : value;

/** The database keeps its own order of the names, and a missing field means the same as an empty one (null). */
export const samePage = (a: unknown, b: unknown) => JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));

/** The part of the editor's state that is saved. A copy, so that typing on never changes what was sent. */
export const pageOf = (data: { root?: { props?: unknown }; content?: unknown }): SitePage =>
  JSON.parse(JSON.stringify({ root: { props: data.root?.props ?? {} }, content: data.content ?? [] }));

const place = (store: string) => `/api/vendor/site/${encodeURIComponent(store)}/home`;
const isDraft = (value: unknown): value is Draft => typeof (value as Draft | null)?.revision === "string" && "data" in (value as Draft);

function refusal(status: number, error: unknown): Refusal {
  if (error === "denied" || error === "signed_out" || error === "other_account") return error;
  // An answer without our own code comes from something in between, such as a proxy.
  return error === "unconfirmed" || status >= 500 && !error || status < 400 ? "unsure" : "failed";
}

async function ask(account: string, address: string, body: object | null, send: Send):
  Promise<{ result: unknown } | { why: Refusal; error?: unknown; fields?: Errors }> {
  let response: Response;
  try {
    response = await send(address, {
      method: body ? "POST" : "GET", credentials: "same-origin", cache: "no-store",
      headers: { ...(body && { "Content-Type": "application/json" }), ...forAccount(account) },
      ...(body && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return { why: "unsure" };
  }
  const answer = await response.json().catch(() => null) as { result?: unknown; error?: unknown; fields?: Errors } | null;
  if (response.ok && answer?.result) return { result: answer.result };
  return { why: refusal(response.status, answer?.error), error: answer?.error, fields: answer?.fields };
}

export async function readDraft(account: string, store: string, send: Send = fetch): Promise<Draft | Refusal> {
  const answer = await ask(account, place(store), null, send);
  return "why" in answer ? answer.why : isDraft(answer.result) ? answer.result : "unsure";
}

/** Saves the whole page. `revision` is the draft that this person started from. */
export async function saveDraft(account: string, store: string, revision: string, page: SitePage, send: Send = fetch): Promise<Saved> {
  const checked = checkSitePage(page);
  if ("errors" in checked) return { kind: "invalid", errors: checked.errors };
  const answer = await ask(account, place(store), { action: "save", revision, data: checked.value }, send);
  if ("result" in answer) {
    const saved = (answer.result as { revision?: unknown }).revision;
    if (typeof saved === "string") return { kind: "saved", revision: saved };
  } else if (answer.error === "invalid" && answer.fields) return { kind: "invalid", errors: answer.fields };
  else if (answer.error !== "stale" && answer.why !== "unsure") return { kind: "refused", why: answer.why };
  // Stale, or no clear answer. The newest draft tells: an answer that was lost on its way has saved this very page.
  const newest = await readDraft(account, store, send);
  if (typeof newest === "string") return { kind: "refused", why: newest };
  if (samePage(newest.data, checked.value)) return { kind: "saved", revision: newest.revision };
  return newest.revision === revision ? { kind: "refused", why: "unsure" } : { kind: "stale", theirs: newest };
}

/** Puts a ready page into a store that has none. */
export async function startFrom(account: string, store: string, revision: string, template: string, send: Send = fetch):
  Promise<Draft | "stale" | Refusal> {
  const answer = await ask(account, place(store), { action: "template", revision, template }, send);
  if ("why" in answer) return answer.error === "stale" ? "stale" : answer.why;
  return isDraft(answer.result) ? answer.result : "unsure";
}

// ---------------------------------------------------------------- Two languages in one text

/** What a visitor reads: the other language where one is empty. */
export function say(text: unknown, lang: Locale): string {
  if (typeof text === "string") return text;
  const { ar = "", en = "" } = (text ?? {}) as Partial<Text>;
  return (lang === "ar" ? ar || en : en || ar) ?? "";
}

/** What stands in the box for one language. Never the other language: the person would think it is translated. */
export const written = (text: unknown, lang: Locale): string =>
  typeof text === "string" ? text : (text as Partial<Text> | null)?.[lang] ?? "";

/** The same text with one language changed. Text that served both languages stays for the other one. */
export function write(text: unknown, lang: Locale, value: string): Text {
  const other = lang === "ar" ? "en" : "ar";
  return { [lang]: value, [other]: written(text, other) } as Text;
}
