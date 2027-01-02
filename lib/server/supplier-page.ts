// What every page of the supplier asks first: who is here, and for which of their stores. Server only.
import type { Text } from "../catalog.ts";
import { app, type Business, type Member } from "./request.ts";

export type SupplierDoor =
  | { kind: "closed" | "failed" | "signed_out" | "denied" }
  | { kind: "choose"; stores: { id: string; name: Text }[] }
  | { kind: "open"; member: Member; business: Business };

/** `asked` is the store in the address, `rights` what the page needs, all of them. The database checks each once more. */
export async function openStore(headers: Headers, asked: string, ...rights: string[]): Promise<SupplierDoor> {
  try {
    const running = await app();
    if (!running) return { kind: "closed" };
    const businesses = await running.who.businesses(headers);
    if (!businesses) return { kind: "signed_out" };
    const mine = businesses.filter(({ permissions }) => rights.every(right => permissions.includes(right)));
    if (!asked && mine.length > 1) return { kind: "choose", stores: mine.map(({ id, name }) => ({ id, name })) };
    const business = asked ? mine.find(({ id }) => id === asked) : mine[0];
    if (!business) return { kind: "denied" };
    const member = await running.who.member(headers, business.id);
    return member ? { kind: "open", member, business } : { kind: "signed_out" };
  } catch (error) {
    console.error("A supplier's page could not be opened:", (error as { code?: unknown } | null)?.code ?? "without a code");
    return { kind: "failed" };
  }
}

export const openSupplier = openStore;
