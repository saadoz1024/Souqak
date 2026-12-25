// The product panel (V054): what it reads, and the parcels whose waybill can be printed.
import { forAccount } from "./for-account.ts";
import type { WaitingParcel } from "./server/orders.ts";

export type WaitingParcels = { parcels: WaitingParcel[]; total: number; page: number; size: number };

/** The parcels with this product that are packed and wait for the shipping company, oldest first, as many as one answer holds. */
export const waitingAddress = (store: string, product: string, page: number) =>
  `/api/vendor/parcels/${store}?` + new URLSearchParams({ product, size: "50", page: String(page) });

/** What one of our own GET routes answers, or why there is nothing. */
export type Read<T> = { value: T } | { refusal: "denied" | "signed_out" | "other_account" | "missing" | "failed" };

export async function readOwn<T>(account: string, address: string, stop: AbortSignal, send: typeof fetch = fetch): Promise<Read<T>> {
  try {
    const response = await send(address, { credentials: "same-origin", headers: forAccount(account), signal: AbortSignal.any([stop, AbortSignal.timeout(20_000)]) });
    const body = await response.json() as { result?: T; error?: string };
    if (response.ok && body.result) return { value: body.result };
    return { refusal: (["denied", "signed_out", "other_account", "missing"] as const).find(one => one === body.error) ?? "failed" };
  } catch {
    return { refusal: "failed" };
  }
}
