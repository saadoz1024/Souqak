// What the website editor asks of the server, and how it keeps two versions apart. No server parts in here.
import type { Locale, Text } from "./catalog.ts";
import type { Errors } from "./field-rules.ts";
import { forAccount } from "./for-account.ts";
import type { SiteProduct } from "./server/site-screen.ts";
import type { Block, SitePage } from "./site-blocks.ts";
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

/** Saves the whole page. `revision` is the draft that this person started from. `unclear` are the pages this person sent
 * without a clear answer; keep one list for as long as the page is open. One of them may arrive late, and it is nobody else's. */
export async function saveDraft(account: string, store: string, revision: string, page: SitePage, send: Send = fetch, unclear: SitePage[] = []): Promise<Saved> {
  const checked = checkSitePage(page);
  if ("errors" in checked) return { kind: "invalid", errors: checked.errors };
  const answer = await ask(account, place(store), { action: "save", revision, data: checked.value }, send);
  if ("result" in answer) {
    const saved = (answer.result as { revision?: unknown }).revision;
    if (typeof saved === "string") {
      unclear.length = 0;
      return { kind: "saved", revision: saved };
    }
  } else if (answer.error === "invalid" && answer.fields) return { kind: "invalid", errors: answer.fields };
  else if (answer.error !== "stale" && answer.why !== "unsure") return { kind: "refused", why: answer.why };
  // Stale, or no clear answer. The newest draft tells: an answer that was lost on its way has saved this very page.
  const newest = await readDraft(account, store, send);
  if (typeof newest === "string" || newest.revision === revision && !samePage(newest.data, checked.value)) {
    if (!("error" in answer) || answer.error !== "stale") unclear.push(checked.value);
    return { kind: "refused", why: typeof newest === "string" ? newest : "unsure" };
  }
  const mine = unclear.some(one => samePage(newest.data, one));
  // The draft has moved on, so nothing else that was sent before can still arrive. The one that did arrive stays known:
  // if the save below gets lost, the next one meets it again.
  unclear.splice(0, unclear.length, ...(mine ? [newest.data!] : []));
  if (samePage(newest.data, checked.value)) return { kind: "saved", revision: newest.revision };
  return mine ? saveDraft(account, store, newest.revision, page, send, unclear) : { kind: "stale", theirs: newest };
}

/** Published products whose name has `search` in it, or the products with these ids whatever their state. */
export async function findProducts(account: string, store: string, by: { search: string } | { ids: string[] }, send: Send = fetch):
  Promise<{ total: number; list: SiteProduct[] } | Refusal> {
  const asked = new URLSearchParams("ids" in by ? by.ids.map(id => ["id", id]) : [["search", by.search]]);
  const answer = await ask(account, `/api/vendor/site-products/${encodeURIComponent(store)}?${asked}`, null, send);
  return "why" in answer ? answer.why : answer.result as { total: number; list: SiteProduct[] };
}

/** Every product that a page names, in lists and in links. */
export function productsOn(content: Block[]): string[] {
  const found = new Set<string>(), walk = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    for (const [name, one] of Object.entries(value)) if (name === "product" && typeof one === "string") found.add(one); else walk(one);
  };
  walk(content);
  return [...found];
}

/** Puts a ready page into a store that has none. */
export async function startFrom(account: string, store: string, revision: string, template: string, send: Send = fetch):
  Promise<Draft | "stale" | Refusal> {
  const answer = await ask(account, place(store), { action: "template", revision, template }, send);
  if ("why" in answer) return answer.error === "stale" ? "stale" : answer.why;
  return isDraft(answer.result) ? answer.result : "unsure";
}

/** When something was saved, in Riyadh. The day is left out only for today. */
export function savedWords(at: string | null, lang: Locale, now = new Date()): string {
  if (!at) return "";
  const zone = { timeZone: "Asia/Riyadh" } as const, words = lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", day = (one: Date) => one.toLocaleDateString("en-CA", zone);
  const time = new Date(at).toLocaleTimeString(words, { hour: "2-digit", minute: "2-digit", ...zone });
  if (day(new Date(at)) === day(now)) return time;
  return new Date(at).toLocaleDateString(words, { day: "numeric", month: "long", year: "numeric", ...zone }) + (lang === "ar" ? "، " : ", ") + time;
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
