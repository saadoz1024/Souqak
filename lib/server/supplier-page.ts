// What every page of the supplier asks first: who is here, and for which of their stores. Server only.
import type { HeaderData } from "../../components/store/dashboard.tsx";
import type { Text } from "../catalog.ts";
import { publicSnapshot } from "../dashboard-server.ts";
import { visibleLabels } from "../labels.ts";
import { shopVisitor } from "../visitor.ts";
import { app, type Business, type Member } from "./request.ts";

export type SupplierDoor =
  | { kind: "closed" | "failed" | "signed_out" | "denied" }
  | { kind: "choose"; stores: { id: string; name: Text }[] }
  | { kind: "open"; member: Member; business: Business };

/** `asked` is the store in the address, `right` what the page needs. The database checks the right once more. */
export async function openSupplier(headers: Headers, asked: string, right: string): Promise<SupplierDoor> {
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
    console.error("A supplier's page could not be opened:", (error as { code?: unknown } | null)?.code ?? "without a code");
    return { kind: "failed" };
  }
}

/** The shop's header needs the public list for its search and basket. Without it the page still works. */
export async function supplierHeader(headers: Headers, kind: SupplierDoor["kind"], here: string): Promise<HeaderData> {
  const visitor = kind === "closed" ? "closed" : kind === "failed" ? "out" : "in";
  const [products, { person, basket }] = await Promise.all([
    publicSnapshot(headers).then(snapshot => snapshot.query(new URLSearchParams()).items).catch(() => null),
    visitor === "in" ? shopVisitor(headers) : { person: null, basket: null },
  ]);
  return { products, categories: visibleLabels(products ?? []).categories, visitor, owner: person?.accountId ?? null, first: basket, here };
}
