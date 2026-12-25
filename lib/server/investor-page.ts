// What the investor's pages need before they can be drawn: who is asking, for which business, and the header. Server only.
import type { Text } from "../catalog.ts";
import { app, type Business, type Member } from "./request.ts";

export { supplierHeader as investorHeader } from "./supplier-page.ts";

export type InvestorDoor =
  | { kind: "closed" | "failed" | "signed_out" | "denied" }
  | { kind: "choose"; stores: { id: string; name: Text }[] }
  | { kind: "open"; member: Member; business: Business };

/** `asked` is the investor's own business in the address, `right` what the page needs. The database checks the right once more. */
export async function openInvestor(headers: Headers, asked: string, right: string): Promise<InvestorDoor> {
  try {
    const running = await app();
    if (!running) return { kind: "closed" };
    const businesses = await running.who.businesses(headers);
    if (!businesses) return { kind: "signed_out" };
    const mine = businesses.filter(({ permissions }) => permissions.includes(right));
    if (!asked && mine.length > 1) return { kind: "choose", stores: mine.map(({ id, name }) => ({ id, name })) };
    const business = asked ? mine.find(({ id }) => id === asked) : mine[0];
    if (!business) return { kind: "denied" };
    const member = await running.who.member(headers, business.id);
    return member ? { kind: "open", member, business } : { kind: "signed_out" };
  } catch (error) {
    console.error("An investor's page could not be opened:", (error as { code?: unknown } | null)?.code ?? "without a code");
    return { kind: "failed" };
  }
}
