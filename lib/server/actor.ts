import { createHash, randomUUID } from "node:crypto";
import { permits, type Membership, type Session } from "../membership.ts";
import { execute, type MerchantData } from "../merchant.ts";
import { limits, type SessionResolver } from "./auth.ts";

type Selection = Session & { generation: string; expiresAt: number; version: string | undefined };

// Standalone fixtures have no team lifecycle. Keep their live permits checks.
function versionOf(member: Membership & { membershipVersion?: string }) {
  return member.membershipVersion;
}

function digest(session: string) {
  return createHash("sha256").update(session).digest("hex");
}

function scoped(data: MerchantData, merchantId: string): MerchantData {
  const owns = (row: { merchantId: string }) => row.merchantId === merchantId;
  const products = data.products.filter(owns);
  // Keep published slugs visible to execute's global uniqueness check.
  // An empty ID can never be targeted by a valid command.
  for (const product of data.products) {
    if (!owns(product) && product.published) products.push({ ...product, id: "" });
  }
  return {
    memberships: data.memberships, products, orders: data.orders.filter(owns),
    requests: data.requests.filter(owns), files: data.files.filter(owns),
  };
}

/** Share one instance across requests for this local J1 authority. */
export function createActorResolver(auth: SessionResolver, read: () => MerchantData) {
  const selections = new Map<string, Selection>();

  function select(session: string, business: unknown): string | null {
    const principal = auth.resolve(session);
    if (!principal || typeof business !== "string") return null;
    const actor = { userId: principal.accountId, merchantId: business };
    const { memberships } = read();
    if (!Array.isArray(memberships)) return null;
    const member = memberships.find(row => row?.userId === actor.userId && row.merchantId === business);
    // Require a usable grant. permits validates the full set, including duplicates.
    const grant: unknown = member?.permissions?.[0];
    if (!member || typeof grant !== "string" || !permits(actor, memberships, grant, business)) return null;

    // J1 sessions have fixed lifetimes. This login's issue time is a lower bound on now.
    for (const [key, entry] of selections) {
      if (entry.expiresAt <= principal.expiresAt - limits.sessionMs) selections.delete(key);
    }
    const generation = randomUUID();
    selections.set(digest(session), { ...actor, generation, version: versionOf(member), expiresAt: principal.expiresAt });
    return generation;
  }

  function current(session: string, generation: unknown) {
    const principal = auth.resolve(session);
    if (!principal) return null;
    const selected = selections.get(digest(session));
    if (!selected || selected.generation !== generation || selected.userId !== principal.accountId
      || selected.expiresAt !== principal.expiresAt) return null;
    const data = read();
    if (!Array.isArray(data.memberships)) return null;
    const member = data.memberships.find(row => row?.userId === selected.userId
      && row.merchantId === selected.merchantId);
    if (!member || versionOf(member) !== selected.version) return null;
    return { data, selected, member };
  }

  function resolveSelection(session: string, generation: unknown) {
    const match = current(session, generation);
    if (!match) return null;
    const { data, selected, member } = match;
    const grant = member.permissions?.[0];
    if (!grant || !permits(selected, data.memberships, grant, selected.merchantId)) return null;
    return { accountId: selected.userId, merchantId: selected.merchantId, membershipVersion: selected.version };
  }

  function dispatch(session: string, generation: unknown, input: unknown) {
    const match = current(session, generation);
    if (!match) return null;
    const { data, selected } = match;
    // execute checks permits against current memberships and each trusted record owner.
    return execute(scoped(data, selected.merchantId), selected, input);
  }

  return { select, dispatch, resolveSelection };
}
