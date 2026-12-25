// The product panel (V054): what it reads, and the parcels whose waybill can be printed.
import { forAccount } from "./for-account.ts";

export type ReadyParcel = {
  /** The order's number as people read it. */
  order: string;
  placedAt: string;
  /** The number of the parcel at the shipping company. */
  number: string;
  /** No real shipping company has made it. */
  simulated: boolean;
  lines: { productId: string; nameAr: string; nameEn: string; optionAr: string | null; optionEn: string | null; quantity: number }[];
  /** Without a phone number: a store never gets one. */
  to: { name: string; address: string; district: string; city: string; postalCode: string; country: string };
};
/** `more`: the store has more accepted orders than were looked at. */
export type ReadyParcels = { parcels: ReadyParcel[]; more: boolean };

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
