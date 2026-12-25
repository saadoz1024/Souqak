// The invitation to work in a store: what the server says about it, and the answer of the invited person.
import type { Locale } from "./catalog.ts";
import { forAccount } from "./for-account.ts";
import type { Role } from "./vendor-team.ts";

/** Only those for the address that the signed-in account has confirmed. The ended ones come last. */
export type Invitation = { id: string; store: { id: string; name: string }; role: Role; permissions: string[]; expiresAt: string; /** Ended by time. The store can renew it. */ expired: boolean };

export type InvitationRefusal = "missing" | "expired" | "taken" | "denied" | "signed_out" | "other_account" | "unconfirmed" | "failed";
export type Accepted = { store: string; status: "active" | "inactive"; refusal?: undefined } | { refusal: InvitationRefusal };
const refusals: ReadonlySet<string> = new Set(["missing", "expired", "taken", "denied", "signed_out", "other_account", "unconfirmed"]);
/** After these the invitation cannot be accepted here any more. Every other refusal keeps it on the screen. */
export const over: ReadonlySet<string> = new Set(["missing", "expired", "taken"]);

export const invitationAddress = (id: string) => "/invitation" + (id ? "?id=" + encodeURIComponent(id) : "");

/** Accepting twice is safe: the second time finds the same person in the place. */
export async function acceptInvitation(account: string, id: string, send: (address: string, init: RequestInit) => Promise<Response> = fetch): Promise<Accepted> {
  try {
    const response = await send("/api/account/invitations", {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", ...forAccount(account) },
      body: JSON.stringify({ action: "accept", id }), signal: AbortSignal.timeout(20_000),
    });
    const body = await response.json().catch(() => null) as { result?: { store?: unknown; status?: unknown }; error?: string } | null;
    const { store, status } = body?.result ?? {};
    if (response.ok) return typeof store === "string" && (status === "active" || status === "inactive") ? { store, status } : { refusal: "unconfirmed" };
    if (body?.error && refusals.has(body.error)) return { refusal: body.error as InvitationRefusal };
    return { refusal: response.status >= 500 && !body?.error ? "unconfirmed" : "failed" };
  } catch {
    return { refusal: "unconfirmed" };
  }
}

/** The first page of the store that these rights open, or null while there is none yet. */
export function firstPage(store: string, permissions: readonly string[]): string | null {
  const page = permissions.includes("vendor.catalog.read") ? "products" : permissions.includes("vendor.team.read") ? "staff" : "";
  return page && `/vendor/${page}?store=${encodeURIComponent(store)}` || null;
}

export function invitationWords(refusal: InvitationRefusal, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (refusal) {
    case "missing": return t("أُلغيت هذه الدعوة، أو أنها ليست لهذا الحساب.", "This invitation was cancelled, or it is not for this account.");
    case "expired": return t("انتهت هذه الدعوة. اطلب من المتجر تجديدها.", "This invitation has ended. Ask the store to renew it.");
    case "taken": return t("أنت تعمل في هذا المتجر من قبل بهذا الحساب.", "You already work in this store with this account.");
    case "denied": return t("لا يمكن لهذا الحساب قبول الدعوات.", "This account cannot accept invitations.");
    case "signed_out": return t("انتهت جلستك. سجّل الدخول ثم حاول مرة أخرى.", "Your session has ended. Sign in, then try again.");
    case "other_account": return t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح. حمّل الصفحة من جديد.", "Another account is signed in on this browser now. Load the page again.");
    case "unconfirmed": return t("انقطع الاتصال، وقد تكون الدعوة قُبلت. اضغط مرة أخرى، فلن تُقبل مرتين.", "The connection broke, so it may have been accepted. Press again: it is never accepted twice.");
    case "failed": return t("تعذّر قبول الدعوة الآن، ولم يتغير شيء. حاول مرة أخرى.", "The invitation could not be accepted just now. Nothing changed. Try again.");
  }
}
