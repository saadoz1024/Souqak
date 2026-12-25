// The settings of a store and of the person who works in it: what the pages read and send. No words of a screen here.
import type { Locale } from "./catalog.ts";
import { call, type Answer, type Send } from "./vendor-documents.ts";

export type Both = { ar?: string; en?: string };
/** `null` as a revision: nothing is stored yet. The server calls that "0". */
type Row = { revision: string };

// ---------------------------------------------------------------- A change is sent once and never guessed

/** After a lost answer nobody knows whether the change was saved. So it is read again:
 * it is done only when what is stored is what was wanted. `unsaved`: it did not arrive, the same button sends it again. */
export async function settle<T extends Row | null>(sent: Answer<T>, read: () => Promise<Answer<T>>, before: string, wanted: (now: T) => boolean): Promise<Answer<T>> {
  if (sent.ok || sent.code !== "unconfirmed") return sent;
  const now = await read();
  if (!now.ok) return sent;
  if (wanted(now.value)) return now;
  return { ok: false, code: (now.value?.revision ?? "0") === before ? "unsaved" : "stale", fields: {} };
}

const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);

// ---------------------------------------------------------------- How one person sees the dashboard

export const fonts = ["alexandria", "readex-pro", "inter", "inter-tight"] as const;
export const sizes = ["small", "medium", "large"] as const;
export type Look = { colour: string; font: typeof fonts[number]; size: typeof sizes[number] };
/** The look the dashboard has while nobody chose one. */
export const firstLook: Look = { colour: "#046389", font: "alexandria", size: "medium" };

const place = (store: string, area = "") => "/api/vendor/store/" + encodeURIComponent(store) + (area && "/" + area);
export const sameLook = (a: Look | null, b: Look) => !!a && a.colour.toLowerCase() === b.colour.toLowerCase() && a.font === b.font && a.size === b.size;

/** The look has no revision: the last choice counts, and it is only this person's own. */
export async function saveLook(account: string, store: string, look: Look, send: Send = fetch): Promise<Answer<Look | null>> {
  const sent = await call<Look | null>(send, account, place(store, "look"), "POST", { look });
  if (sent.ok || sent.code !== "unconfirmed") return sent;
  const now = await call<Look | null>(send, account, place(store, "look"), "GET");
  if (!now.ok) return sent;
  return sameLook(now.value, look) ? now : { ok: false, code: "unsaved", fields: {} };
}

// ---------------------------------------------------------------- What the store offers investors

export type Investment = { revision: string; sharePercent: number; goal: string; targetMinor: number | null; takesOffers: boolean };
/** What stands in the boxes: always text, so that a half-written number stays as it was typed. */
export type InvestmentForm = { share: string; goal: string; target: string; takesOffers: boolean };
export type Codes<Form> = Partial<Record<keyof Form, string>>;

export const investmentFormOf = (stored: Investment | null): InvestmentForm => ({
  share: stored ? String(stored.sharePercent) : "",
  goal: stored?.goal ?? "",
  target: stored?.targetMinor == null ? "" : riyals(stored.targetMinor),
  takesOffers: stored?.takesOffers ?? false,
});

/** 123450 halalas are "1234.50", and "1234" when there are no halalas. */
export const riyals = (minor: number) => {
  const [whole, rest] = [Math.trunc(minor / 100), minor % 100];
  return rest ? whole + "." + String(rest).padStart(2, "0") : String(whole);
};

/** Arabic digits and separators count too. Null: this is not an amount. */
export function minorOf(text: string): number | null {
  const plain = digits(text).replace(/[\s,\u066C]/g, "").replace(/\u066B/g, ".");
  if (!/^\d{1,11}(\.\d{1,2})?$/.test(plain)) return null;
  const [whole = "", rest = ""] = plain.split(".");
  return Number(whole) * 100 + Number(rest.padEnd(2, "0"));
}
export const digits = (text: string) => text.replace(/[\u0660-\u0669]/g, one => String(one.charCodeAt(0) - 0x0660)).replace(/[\u06F0-\u06F9]/g, one => String(one.charCodeAt(0) - 0x06F0));

type InvestmentBody = { sharePercent: number; goal: string; targetMinor: number | null; takesOffers: boolean };
/** The rules of the server, said before anything is sent. */
export function readInvestment(form: InvestmentForm): { errors: Codes<InvestmentForm>; body?: undefined } | { errors?: undefined; body: InvestmentBody } {
  const share = digits(form.share).trim().replace(/%$|\u066A$/, "").trim(), target = form.target.trim() ? minorOf(form.target) : undefined;
  const errors: Codes<InvestmentForm> = {
    ...(!share ? { share: "required" } : (!/^\d{1,2}$/.test(share) || Number(share) < 1 || Number(share) > 49) && { share: "invalid" }),
    ...(!form.goal.trim() ? { goal: "required" } : form.goal.trim().length > 500 && { goal: "long" }),
    ...((target === null || target === 0) && { target: "invalid" }),
  };
  if (Object.keys(errors).length) return { errors };
  return { body: { sharePercent: Number(share), goal: form.goal.trim(), targetMinor: target ?? null, takesOffers: form.takesOffers } };
}

type InvestmentAnswer = { investment: Investment | null };
export async function saveInvestment(account: string, store: string, before: Investment | null, body: InvestmentBody, send: Send = fetch): Promise<Answer<Investment | null>> {
  const revision = before?.revision ?? "0";
  const read = async (): Promise<Answer<Investment | null>> => {
    const now = await call<InvestmentAnswer>(send, account, place(store, "investment"), "GET");
    return now.ok ? { ok: true, value: now.value.investment } : now;
  };
  return settle(await call<Investment | null>(send, account, place(store, "investment"), "POST", { revision, investment: body }), read, revision,
    now => !!now && now.revision !== revision && now.sharePercent === body.sharePercent && now.goal === body.goal && same(now.targetMinor, body.targetMinor) && now.takesOffers === body.takesOffers);
}

/** The words of a text in two languages for this page: its own language, otherwise the other one. */
export const shownIn = (text: Both | null | undefined, page: Locale) => (page === "ar" ? text?.ar || text?.en : text?.en || text?.ar) || "";

// ---------------------------------------------------------------- What investors may see

export const groups = ["sales", "growth", "orders", "products"] as const;
export type Shown = Record<typeof groups[number], boolean>;
export type Consent = Shown & { revision: string; agreedAt: string | null };
/** The server shows an open store to investors as soon as it agreed to one of the four. */
export const listed = (shown: Shown) => groups.some(name => shown[name]);

export async function saveConsent(account: string, store: string, before: Consent, wanted: Shown, send: Send = fetch): Promise<Answer<Consent>> {
  const address = "/api/vendor/investment/" + encodeURIComponent(store) + "/consent";
  const { sales, growth, orders, products } = wanted;
  return settle(await call<Consent>(send, account, address, "POST", { sales, growth, orders, products, revision: before.revision }),
    () => call<Consent>(send, account, address, "GET"), before.revision, now => groups.every(name => now[name] === wanted[name]));
}
